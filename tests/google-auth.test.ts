import { expect } from '@open-wc/testing'
import {
  type AuthMetadata,
  deleteBlob,
  type StoredUser,
  storeBlob,
} from '../src/js/account/auth-db.ts'
import {
  confirmSession,
  type EmailCodeError,
  getCurrentUserInfo,
  getSignInState,
  isAuthenticated,
  logout,
  peekSignInLink,
  sessionHasEnded,
  signInWithEmail,
  signInWithLink,
  startEmailSignIn,
  storeSignIn,
} from '../src/js/account/google-auth.ts'
import { setRouter } from '../src/js/app/navigation.ts'
import { t } from '../src/js/text.ts'
import { type FakeAuthWorker, installFakeAuthWorker } from './fake-auth-worker.ts'
import { must } from './must.ts'
import { clearToasts, settleSignIn, shownToast, suppressConsoleLogs } from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

/** An ID token with this payload (the signature is never checked by the page) */
const idToken = (payload: object) => {
  const encode = (value: object) =>
    btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(value))))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '')
  return `${encode({ alg: 'RS256' })}.${encode(payload)}.signature`
}

const makeUser = (over: Partial<StoredUser> = {}): StoredUser => ({
  name: 'Ann',
  email: 'ann@example.com',
  picture: null,
  given_name: null,
  family_name: null,
  sub: '1',
  ...over,
})

const MINUTE = 60 * 1000
const inFromNow = (ms: number) => new Date(Date.now() + ms).toISOString()

describe('google-auth', () => {
  let worker: FakeAuthWorker
  let uninstallWorker: () => void
  let setController: (controller: unknown) => void
  let realFetch: typeof fetch
  let fetches: { url: string; body: unknown }[]
  let respondTo: (url: string) => Response | Promise<Response>
  /**
   * A stored sign-in: by default one as it is now (no Google blob, which the Worker holds for the account, and a session
   * that is good); a blob makes it a device from before, which has its own.
   */
  const signIn = (metadata: AuthMetadata, blob = '') => {
    const session = blob
      ? undefined
      : {
          access_token: 'session-access',
          refresh_token: 'id.r',
          expires_at: inFromNow(30 * MINUTE),
        }
    worker.stored = {
      blob,
      metadata: { ...(session ? { session } : {}), ...metadata },
      updated_at: new Date().toISOString(),
    }
  }

  beforeEach(() => {
    ;({ worker, uninstall: uninstallWorker, setController } = installFakeAuthWorker())
    fetches = []
    respondTo = () => new Response('not found', { status: 404 })
    realFetch = window.fetch
    window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      fetches.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined })
      return respondTo(url)
    }) as typeof fetch
  })

  afterEach(async () => {
    // (before the stubs go: what a sign-in began in the background ends here, not in the next test)
    await settleSignIn()
    window.fetch = realFetch
    uninstallWorker()
  })

  const json = (body: object, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

  describe('getSignInState', () => {
    it('is signed out with no sign-in, and signed in with one', async () => {
      expect(await getSignInState()).to.equal('signed-out')
      signIn({ access_token: 'old', expires_at: inFromNow(-MINUTE) })
      respondTo = () => json({ error: 'invalid_grant' }, 401)
      expect(await getSignInState()).to.equal('signed-in')
      expect(fetches, 'nothing is asked of Google').to.have.length(0)
    })
  })

  describe('confirmSession', () => {
    it('asks for the cookie again, sending the refresh token of a device from before it, which it then forgets', async () => {
      signIn({})
      respondTo = () => json({ signed_in: true })
      expect(await confirmSession()).to.equal('signed-in')
      expect(fetches).to.deep.equal([{ url: '/session/cookie', body: { refresh_token: 'id.r' } }])
      expect(worker.stored?.metadata.session).to.equal(undefined)
    })

    it('sends nothing but the cookie for a device that keeps no token', async () => {
      signIn({}, 'a-blob')
      respondTo = () => json({ signed_in: true })
      expect(await confirmSession()).to.equal('signed-in')
      expect(fetches).to.deep.equal([{ url: '/session/cookie', body: {} }])
    })

    it('is signed out, and says so, on a device that holds only the Google token of a sign-in from before sessions', async () => {
      signIn({ scope: 'openid email' }, 'old-blob')
      respondTo = () => json({ error: 'signed_out' }, 401)
      expect(await confirmSession()).to.equal('signed-out')
      expect(fetches, 'the token is sent nowhere').to.deep.equal([
        { url: '/session/cookie', body: {} },
      ])
      expect(worker.stored).to.equal(undefined)
      clearToasts()
    })

    it('forgets an old Google token once the session is confirmed, and keeps who is signed in', async () => {
      signIn({ scope: 'openid email', user: makeUser() }, 'old-blob')
      const { user } = worker.stored?.metadata ?? {}
      respondTo = () => json({ signed_in: true })
      expect(await confirmSession()).to.equal('signed-in')
      expect(worker.stored?.blob).to.equal('')
      expect(worker.stored?.metadata.user).to.deep.equal(user)
    })

    it('finishes a previous session check before keeping a new sign-in', async () => {
      signIn({})
      let started!: () => void
      const checking = new Promise<void>(resolve => {
        started = resolve
      })
      let finish!: (response: Response) => void
      respondTo = url => {
        if (url === '/session/cookie') {
          started()
          return new Promise<Response>(resolve => {
            finish = resolve
          })
        }
        return json({ email: 'next@example.com' })
      }
      const previous = confirmSession()
      await checking
      const next = signInWithEmail('next@example.com', '123456')
      finish(json({ error: 'signed_out' }, 401))
      expect(await previous).to.equal('signed-out')
      await next
      expect(worker.stored?.metadata.user?.email).to.equal('next@example.com')
      clearToasts()
    })

    it('is signed out, asking nothing, when no one is signed in here', async () => {
      expect(await confirmSession()).to.equal('signed-out')
      expect(fetches).to.deep.equal([])
    })

    it('changes nothing when it is offline, or the Worker fails', async () => {
      signIn({})
      respondTo = () => {
        throw new TypeError('Failed to fetch')
      }
      expect(await confirmSession()).to.equal('unknown')
      respondTo = () => json({ error: 'Sessions are not set up' }, 503)
      expect(await confirmSession()).to.equal('unknown')
      expect(worker.stored?.metadata.session?.refresh_token).to.equal('id.r')
    })

    it('signs this device out when the Worker says the session has ended, and offers to sign in again', async () => {
      signIn({}, 'a-blob')
      respondTo = () => json({ error: 'signed_out' }, 401)
      const went: string[] = []
      setRouter({
        navigate: async url => {
          went.push(url)
          return true
        },
      })
      try {
        expect(await sessionHasEnded()).to.equal(true)
        expect(worker.stored).to.equal(undefined)
        expect(await isAuthenticated()).to.equal(false)
        const shown = must(shownToast())
        expect(shown.message).to.equal(t('session-ended'))
        must(shown.action).run()
        expect(went).to.deep.equal(['/sign-in'])
      } finally {
        setRouter(null)
        clearToasts()
      }
    })
  })

  describe('signing in with an emailed code', () => {
    it('asks the Worker to mail the code, and says why when it cannot', async () => {
      respondTo = () => json({ ok: true })
      await startEmailSignIn('ann@example.com')
      expect(fetches).to.deep.equal([
        { url: '/session/email/start', body: { address: 'ann@example.com' } },
      ])
      const why = async (response: Response) => {
        respondTo = () => response
        return startEmailSignIn('ann@example.com').catch(e => (e as EmailCodeError).reason)
      }
      expect(await why(json({ error: 'invalid_address' }, 400))).to.equal('invalid_address')
      expect(await why(json({ error: 'too_many' }, 429))).to.equal('too_often')
      expect(await why(json({ error: 'send_failed' }, 502))).to.equal('failed')
      expect(await why(new Response('oops', { status: 500 }))).to.equal('failed')
    })

    it('is signed in by the cookie alone, with no Google blob, and without Drive', async () => {
      respondTo = () =>
        json({
          access_token: 'a1',
          refresh_token: 'id.secret',
          expires_in: 900,
          email: 'ann@example.com',
        })
      await signInWithEmail('ann@example.com', '123456')
      const stored = must(worker.stored)
      expect(stored.blob).to.equal('')
      // (the session is the cookie the answer set: the device keeps no token of its own)
      expect(stored.metadata.session).to.equal(undefined)
      expect(stored.metadata.user?.email).to.equal('ann@example.com')
      expect(await getSignInState()).to.equal('signed-in')
    })

    it('is signed in by the cookie though the rest of the answer cannot be read', async () => {
      respondTo = () => new Response('{"access_tok')
      await signInWithEmail('ann@example.com', '123456')
      expect(must(worker.stored).metadata.user?.email).to.equal('ann@example.com')
    })

    it('signs in with the link, with no Google blob, and says where to go on to', async () => {
      respondTo = () =>
        json({
          access_token: 'a1',
          refresh_token: 'id.secret',
          expires_in: 900,
          email: 'ann@example.com',
          next: '/join/x/y',
        })
      expect(await signInWithLink('abcdefghijklmnopqrstuv')).to.equal('/join/x/y')
      // (the sign-in's own request: it also starts, in the background, looking for the person's teams and
      // for a name, which ask the Worker for their own things)
      await settleSignIn()
      expect(fetches.filter(each => each.url.startsWith('/session/'))).to.deep.equal([
        { url: '/session/email/link', body: { id: 'abcdefghijklmnopqrstuv' } },
      ])
      expect(must(worker.stored).blob).to.equal('')
      expect(must(worker.stored).metadata.user?.email).to.equal('ann@example.com')
      respondTo = () =>
        json({ access_token: 'a', refresh_token: 'r', expires_in: 9, email: 'a@b.co' })
      expect(await signInWithLink('abcdefghijklmnopqrstuv')).to.equal('/')
    })

    it('says so when the link is not good, and shows what it is for without using it', async () => {
      respondTo = () => json({ error: 'invalid_link' }, 401)
      const reason = await signInWithLink('x').catch(e => (e as EmailCodeError).reason)
      expect(reason).to.equal('expired')
      // (a refusal that is not the Worker's own says nothing of why)
      respondTo = () => new Response('oops', { status: 502 })
      for (const refused of [signInWithLink('x'), peekSignInLink('x')])
        expect(await refused.catch(e => (e as Error).message)).to.equal('The link was not accepted')
      respondTo = () => json({ error: 'invalid_link' }, 401)
      expect(await peekSignInLink('x').catch(e => (e as EmailCodeError).reason)).to.equal('expired')
      respondTo = () => json({ address: 'ann@example.com', code: '123456', next: '/songs' })
      expect(await peekSignInLink('abcdefghijklmnopqrstuv')).to.deep.equal({
        address: 'ann@example.com',
        code: '123456',
        next: '/songs',
      })
      expect(fetches.at(-1)?.url).to.equal('/session/email/link/peek')
      respondTo = () => json({ address: 'ann@example.com', code: '123456' })
      expect((await peekSignInLink('x')).next).to.equal('/')
      expect(worker.stored).to.equal(undefined)
    })

    it('says so when the sign-in cannot be kept', async () => {
      respondTo = () => json({ access_token: 'a1', refresh_token: 'id.secret', expires_in: 900 })
      worker.failing.add('STORE_BLOB')
      let error: Error | null = null
      await signInWithEmail('ann@example.com', '123456').catch(e => {
        error = e
      })
      expect((error as Error | null)?.message).to.equal('worker failed')
    })

    it('says why a code was refused', async () => {
      const why = async (body: object) => {
        respondTo = () => json(body, 401)
        return signInWithEmail('ann@example.com', '1').catch(e => (e as EmailCodeError).reason)
      }
      expect(await why({ error: 'invalid_code', reason: 'wrong' })).to.equal('wrong')
      expect(await why({ error: 'invalid_code', reason: 'expired' })).to.equal('expired')
      expect(await why({ error: 'invalid_code', reason: 'too_many' })).to.equal('too_many')
      expect(await why({ error: 'x', reason: 'odd' })).to.equal('failed')
      respondTo = () => json({}, 401)
      const bare = await signInWithEmail('ann@example.com', '1').catch(e => e as Error)
      expect((bare as Error).message).to.equal('The code was not accepted')
      expect(worker.stored).to.equal(undefined)
    })

    it('ends the session at the Worker at sign-out, with or without Google', async () => {
      worker.stored = {
        blob: '',
        metadata: {
          session: { access_token: 'a', refresh_token: 'r', expires_at: inFromNow(MINUTE) },
        },
        updated_at: new Date().toISOString(),
      }
      respondTo = () => json({ success: true })
      await logout()
      expect(fetches.map(each => each.url)).to.include('/session/logout')
      expect(fetches.at(-1)?.body).to.deep.equal({ refresh_token: 'r' })
      expect(worker.stored).to.equal(undefined)
      // (a device that keeps no token ends it by its cookie)
      signIn({}, 'a-blob')
      await logout()
      expect(fetches.at(-1)).to.deep.equal({ url: '/session/logout', body: {} })
    })
  })

  describe('being signed in', () => {
    it('is signed in when the worker holds a blob', async () => {
      expect(await isAuthenticated()).to.equal(false)
      signIn({ access_token: 'a', expires_at: inFromNow(MINUTE) })
      expect(await isAuthenticated()).to.equal(true)
    })

    it('reads the sign-in itself when the service worker does not control the page (a first visit, a hard reload)', async () => {
      setController(null)
      expect(await isAuthenticated()).to.equal(false)
      await storeBlob('stored-here', {
        access_token: 'a',
        expires_at: inFromNow(MINUTE),
        id_token: 'i',
      })
      try {
        expect(await isAuthenticated()).to.equal(true)
      } finally {
        await deleteBlob()
      }
    })

    it('is signed out, and says nothing more, when the page has no service worker and the stored sign-in cannot be read', async () => {
      setController(null)
      const real = indexedDB.open.bind(indexedDB)
      indexedDB.open = (() => {
        throw new Error('storage is blocked')
      }) as typeof indexedDB.open
      try {
        expect(await isAuthenticated()).to.equal(false)
      } finally {
        indexedDB.open = real
      }
    })

    it('logs out by having the worker forget the blob, and asks Google for nothing', async () => {
      signIn({ access_token: 'a', expires_at: inFromNow(MINUTE) }, 'the-blob')

      await logout()

      expect(worker.stored).to.equal(undefined)
      expect(await isAuthenticated()).to.equal(false)
      // (only this device's session ends, by its cookie: other devices keep their sign-in)
      expect(fetches).to.deep.equal([{ url: '/session/logout', body: {} }])
    })
  })

  describe('the service worker not answering well', () => {
    it('says why the worker could not keep a sign-in, or that it could not', async () => {
      const post = worker.postMessage.bind(worker)
      let reply: object = { success: false }
      worker.postMessage = ((message: { messageId: string }, [port]: MessagePort[]) =>
        port.postMessage({ messageId: message.messageId, ...reply })) as never
      const failure = async () => {
        try {
          await storeSignIn('b', {})
        } catch (error) {
          return (error as Error).message
        }
        return ''
      }
      expect(await failure()).to.equal('Failed to store the sign-in')
      reply = { success: false, error: 'No way' }
      expect(await failure()).to.equal('No way')
      worker.postMessage = post
    })

    it('still gives the user when what it worked out cannot be sent to the worker', async () => {
      signIn({ access_token: 'a', id_token: idToken({ email: 'lee@example.com' }) })
      const post = worker.postMessage.bind(worker)
      worker.postMessage = ((message: { type: string }, ports: MessagePort[]) => {
        if (message.type === 'STORE_BLOB') throw new Error('port closed')
        return post(message as never, ports)
      }) as never
      expect(must(await getCurrentUserInfo()).email).to.equal('lee@example.com')
    })

    it('is nobody when the worker cannot be asked at all', async () => {
      worker.postMessage = () => {
        throw new Error('port closed')
      }
      const realError = console.error
      console.error = () => {}
      try {
        expect(await getCurrentUserInfo()).to.equal(null)
      } finally {
        console.error = realError
      }
    })

    it('logs what went wrong when it cannot be asked', async () => {
      const logged: unknown[][] = []
      const realError = console.error
      console.error = (...args: unknown[]) => {
        logged.push(args)
      }
      worker.postMessage = () => {
        throw new Error('port closed')
      }
      try {
        expect(await isAuthenticated()).to.equal(false)
      } finally {
        console.error = realError
      }
      expect(logged).to.have.length(1)
    })

    it('gives up waiting for an answer', async () => {
      worker.postMessage = () => {}
      const realSetTimeout = window.setTimeout
      window.setTimeout = ((fn: () => void, ms?: number) =>
        realSetTimeout(fn, ms === 10000 ? 0 : ms)) as typeof setTimeout
      let message = ''
      try {
        await logout()
      } catch (error) {
        message = (error as Error).message
      } finally {
        window.setTimeout = realSetTimeout
      }
      expect(message).to.equal('Service Worker timeout')
    })
  })

  describe('getCurrentUserInfo', () => {
    it('is nothing when nobody is signed in', async () => {
      expect(await getCurrentUserInfo()).to.equal(null)
    })

    it('shows the stored user as the UI wants them', async () => {
      signIn({
        access_token: 'a',
        user: makeUser({ name: 'Ann Smith', given_name: 'Ann', family_name: 'Smith' }),
      })
      expect(await getCurrentUserInfo()).to.deep.equal({
        name: 'Ann Smith',
        email: 'ann@example.com',
        picture: null,
        avatarDataUrl: null,
        givenName: 'Ann',
        familyName: 'Smith',
      })
    })

    it('works the user out from the ID token when none was stored, accents and all, and keeps them', async () => {
      signIn({
        access_token: 'a',
        id_token: idToken({ name: 'José Müller', email: 'jose@example.com', given_name: 'José' }),
      })
      const info = must(await getCurrentUserInfo())
      expect(info.name).to.equal('José Müller')
      expect(info.givenName).to.equal('José')
      expect(must(worker.stored).metadata.user?.email).to.equal('jose@example.com')
    })

    it('has a user of nothing known from an ID token that says nothing', async () => {
      signIn({ access_token: 'a', id_token: idToken({}) })
      expect(await getCurrentUserInfo()).to.deep.equal({
        name: null,
        email: null,
        picture: null,
        avatarDataUrl: null,
        givenName: null,
        familyName: null,
      })
    })

    it('still gives the user when the worker cannot keep what it worked out', async () => {
      signIn({ access_token: 'a', id_token: idToken({ email: 'kay@example.com' }) })
      worker.failing.add('STORE_BLOB')
      expect(must(await getCurrentUserInfo()).email).to.equal('kay@example.com')
    })

    it('still gives the user when the picture fails in a way that is no Error', async () => {
      signIn({ access_token: 'a', user: makeUser({ picture: 'https://pics.example/ann.png' }) })
      respondTo = () => {
        throw 'offline'
      }
      expect(must(await getCurrentUserInfo()).avatarDataUrl).to.equal(null)
    })

    it('is nothing for an ID token it cannot read', async () => {
      signIn({ access_token: 'a', id_token: 'not.a-token' })
      const error = console.error
      console.error = () => {}
      try {
        expect(await getCurrentUserInfo()).to.equal(null)
      } finally {
        console.error = error
      }
    })

    it('keeps the profile picture, to show it offline', async () => {
      signIn({
        access_token: 'a',
        user: makeUser({ picture: 'https://pics.example/ann.png' }),
      })
      respondTo = () => new Response(new Blob(['png-bytes'], { type: 'image/png' }))

      const info = must(await getCurrentUserInfo())

      expect(info.avatarDataUrl).to.match(/^data:image\/png;base64,/)
      expect(must(worker.stored).metadata.user?.avatarDataUrl).to.equal(info.avatarDataUrl)
    })

    it('still shows the user when the picture cannot be fetched', async () => {
      signIn({
        access_token: 'a',
        user: makeUser({ picture: 'https://pics.example/ann.png' }),
      })
      respondTo = () => new Response('gone', { status: 404 })
      const info = must(await getCurrentUserInfo())
      expect(info.name).to.equal('Ann')
      expect(info.avatarDataUrl).to.equal(null)
    })

    it('does not fetch the picture again once it has it', async () => {
      signIn({
        access_token: 'a',
        user: makeUser({
          picture: 'https://pics.example/ann.png',
          avatarDataUrl: 'data:image/png;base64,AAAA',
        }),
      })
      await getCurrentUserInfo()
      expect(fetches).to.have.length(0)
    })

    it('still shows the user when the worker will not store the enriched profile', async () => {
      signIn({
        access_token: 'a',
        user: makeUser({ picture: 'https://pics.example/ann.png' }),
      })
      respondTo = () => new Response(new Blob(['x'], { type: 'image/png' }))
      worker.failing.add('STORE_BLOB')
      // (the page logs why, and carries on)
      expect(must(await getCurrentUserInfo()).name).to.equal('Ann')
    })
  })
})
