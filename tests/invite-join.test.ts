/**
 * The page an invite's link opens, and where its code is typed (invite-join.ts): it says what the code is for before
 * anyone has signed in, signs them in if need be, and joins them. On an iPhone or iPad's browser it asks whether to join
 * there or in the installed app, which has storage of its own, and for the app it shows the code to type.
 */
import { expect } from '@open-wc/testing'
import '../src/components/invite-join.ts'
import type { InviteJoin } from '../src/components/invite-join.ts'
import { TeamError } from '../src/js/account/worker-call.ts'
import type { ChurchInviteLookup } from '../src/js/spaces/church-client.ts'
import type { JoinOs } from '../src/js/spaces/join-device.ts'
import { must } from './must.ts'
import { waitUntil } from './test-helpers.ts'

const { describe, it, afterEach } = window

const INVITE: ChurchInviteLookup = {
  teamId: 'team-1',
  teamName: 'Worship Team',
  churchName: 'St Mary',
  role: 'reader',
  email: 'sam@example.com',
}

describe('invite-join', () => {
  const made: InviteJoin[] = []
  afterEach(() => {
    for (const page of made.splice(0)) page.remove()
  })

  async function open(
    code: string,
    {
      os = 'other',
      mac = false,
      standalone = false,
      signedIn = true,
      info = INVITE as ChurchInviteLookup | null,
      lookup,
      joinWith,
    }: {
      os?: JoinOs
      mac?: boolean
      standalone?: boolean
      signedIn?: boolean
      info?: ChurchInviteLookup | null
      lookup?: InviteJoin['lookup']
      joinWith?: InviteJoin['joinWith']
    } = {}
  ) {
    const looked: string[] = []
    const joined: string[] = []
    const went: string[] = []
    const copied: string[] = []
    const page = document.createElement('invite-join') as InviteJoin
    page.code = code
    page.device = { os, inAppBrowser: null, separateApp: os === 'ios' || mac }
    page.standalone = standalone
    page.authenticated = async () => signedIn
    page.lookup =
      lookup ??
      (async typed => {
        looked.push(typed)
        return info
      })
    page.joinWith =
      joinWith ??
      (async typed => {
        joined.push(typed)
      })
    page.go = url => void went.push(url)
    page.copyText = async text => void copied.push(text)
    made.push(page)
    document.body.append(page)
    await page.updateComplete
    const text = () => page.shadowRoot?.textContent ?? ''
    const button = (label: string) =>
      must(
        [...(page.shadowRoot?.querySelectorAll('button') ?? [])].find(each =>
          each.textContent?.includes(label)
        )
      )
    return { page, looked, joined, went, copied, text, button }
  }

  it('says what the invite is for, and joins a person who is signed in, then goes to the church', async () => {
    const { looked, joined, went, text, button } = await open('KXR7M2QD')
    await waitUntil(() => text().includes('You are invited'), 'the welcome')
    expect(looked).to.deep.equal(['KXR7M2QD'])
    expect(text()).to.contain('join Worship Team at St Mary as a team member')
    button('Join Worship Team').click()
    await waitUntil(() => went.length === 1, 'to go on')
    expect(joined).to.deep.equal(['KXR7M2QD'])
    expect(went).to.deep.equal(['/account/churches'])
  })

  it('names every team an invite is onto, in a list', async () => {
    const teams = [
      { id: 'a', name: 'Sunday Worship' },
      { id: 'b', name: 'Youth' },
      { id: 'c', name: 'Kids' },
    ]
    const { text, button } = await open('KXR7M2QD', {
      info: { ...INVITE, teamId: 'a', teamName: 'Sunday Worship', teams },
    })
    await waitUntil(() => text().includes('You are invited'), 'the welcome')
    expect(text()).to.contain('join Sunday Worship, Youth and Kids at St Mary')
    expect(button('Join Sunday Worship, Youth and Kids')).to.exist
    // (a Worker from before several said only the first team)
    const old = await open('KXR7M2QD', { info: { ...INVITE, teams: undefined } })
    await waitUntil(() => old.text().includes('You are invited'), 'the welcome')
    expect(old.text()).to.contain('join Worship Team at St Mary')
  })

  it('asks someone who is not signed in to sign in first, with the address it was sent to', async () => {
    const { page, joined, text, button } = await open('KXR7M2QD', { signedIn: false })
    await waitUntil(() => page.shadowRoot?.querySelector('sign-in-form'), 'the form')
    expect(text()).to.contain('Sign in to join')
    expect(must(page.shadowRoot?.querySelector('sign-in-form')).address).to.equal('sam@example.com')
    expect(joined).to.deep.equal([])
    page.shadowRoot
      ?.querySelector('sign-in-form')
      ?.dispatchEvent(new Event('email-code:signed-in', { bubbles: true, composed: true }))
    await waitUntil(() => text().includes('Join Worship Team'), 'the button')
    expect(page.shadowRoot?.querySelector('sign-in-form')).to.equal(null)
    button('Join Worship Team')
  })

  it('says an admin invite is for one address, and when joining is refused for that', async () => {
    const { text, button } = await open('KXR7M2QD', {
      info: { ...INVITE, role: 'admin' },
      joinWith: async () => {
        throw new TeamError('This admin invitation is for another address', 403)
      },
    })
    await waitUntil(() => text().includes('as an admin'), 'the welcome')
    expect(text()).to.contain('This invite is for sam@example.com')
    button('Join Worship Team').click()
    await waitUntil(() => text().includes('not the address you are signed in with'), 'the refusal')
    // (the button is still there to try again after signing in with the right one)
    expect(button('Join Worship Team').disabled).to.equal(false)
  })

  it('says so when the invite was used up between looking it up and joining', async () => {
    const { text, button } = await open('KXR7M2QD', {
      joinWith: async () => {
        throw new TeamError('Invalid or expired invitation', 404)
      },
    })
    await waitUntil(() => text().includes('You are invited'), 'the welcome')
    button('Join Worship Team').click()
    await waitUntil(() => text().includes('has been used, has run out'), 'the message')
  })

  it('shows another failure of joining, and offers the button again', async () => {
    const { text, button } = await open('KXR7M2QD', {
      joinWith: async () => {
        throw new Error('The network went away')
      },
    })
    await waitUntil(() => text().includes('You are invited'), 'the welcome')
    button('Join Worship Team').click()
    await waitUntil(() => text().includes('The network went away'), 'the error')
    expect(button('Join Worship Team').disabled).to.equal(false)
  })

  it('says a code that nothing was made for is not good, and offers to type another', async () => {
    const { page, text } = await open('KXR7M2QD', { info: null })
    await waitUntil(() => text().includes('has been used, has run out'), 'the message')
    expect(page.shadowRoot?.querySelector('input[name="code"]')).to.exist
  })

  it('says a link whose code is not one is not good, and looks nothing up', async () => {
    const { looked, text } = await open('not-a-code')
    await waitUntil(() => text().includes('has been used, has run out'), 'the message')
    expect(looked).to.deep.equal([])
  })

  it('says why a lookup could not be made, such as too many tries', async () => {
    const { text } = await open('KXR7M2QD', {
      lookup: async () => {
        throw new TeamError('Too many tries: wait a minute', 429)
      },
    })
    await waitUntil(() => text().includes('Too many tries'), 'the reason')
  })

  describe('where a code is typed', () => {
    it('asks for it, and refuses what is not one', async () => {
      const { page, looked, text } = await open('')
      expect(text()).to.contain('Enter the invite code')
      const form = must(page.shadowRoot?.querySelector('form'))
      must(form.querySelector('input')).value = 'KXR7'
      form.dispatchEvent(new Event('submit', { cancelable: true }))
      await page.updateComplete
      expect(text()).to.contain('That is not an invite code')
      expect(looked).to.deep.equal([])
    })

    it('looks up a code however it is typed, and goes on as a link would', async () => {
      const { page, looked, text } = await open('')
      const form = must(page.shadowRoot?.querySelector('form'))
      must(form.querySelector('input')).value = ' kxr7-m2qd '
      form.dispatchEvent(new Event('submit', { cancelable: true }))
      await waitUntil(() => text().includes('You are invited'), 'the welcome')
      expect(looked).to.deep.equal(['KXR7M2QD'])
    })

    it('clears the refusal once a good code is typed', async () => {
      const { page, text } = await open('')
      const form = must(page.shadowRoot?.querySelector('form'))
      const input = must(form.querySelector('input'))
      input.value = 'x'
      form.dispatchEvent(new Event('submit', { cancelable: true }))
      await page.updateComplete
      input.value = 'KXR7M2QD'
      form.dispatchEvent(new Event('submit', { cancelable: true }))
      await waitUntil(() => text().includes('You are invited'), 'the welcome')
      expect(text()).not.to.contain('That is not an invite code')
    })
  })

  describe('on an iPhone or iPad', () => {
    it('asks whether to join in this browser or in the installed app, and joins nothing yet', async () => {
      const { joined, text } = await open('KXR7M2QD', { os: 'ios' })
      await waitUntil(() => text().includes('Where do you want to join'), 'the question')
      expect(text()).to.contain('installed app')
      expect(joined).to.deep.equal([])
    })

    it('joins in this browser when told to', async () => {
      const { text, button } = await open('KXR7M2QD', { os: 'ios' })
      await waitUntil(() => text().includes('Where do you want to join'), 'the question')
      button('Join in this browser').click()
      await waitUntil(() => text().includes('Join Worship Team'), 'the button')
    })

    it('shows the code to type in the app, copies it, and can still join here', async () => {
      const { copied, text, button } = await open('KXR7M2QD', { os: 'ios' })
      await waitUntil(() => text().includes('Where do you want to join'), 'the question')
      button('I use the installed app').click()
      await waitUntil(() => text().includes('KXR7-M2QD'), 'the code')
      expect(copied).to.deep.equal(['KXR7-M2QD'])
      expect(text()).to.contain('The code is copied')
      expect(text()).to.contain('Join church with invite code')
      button('Join in this browser instead').click()
      await waitUntil(() => text().includes('Join Worship Team'), 'the button')
    })

    it('says to copy it by hand when it cannot be copied', async () => {
      const { page, text, button } = await open('KXR7M2QD', { os: 'ios' })
      page.copyText = async () => {
        throw new Error('not allowed')
      }
      await waitUntil(() => text().includes('Where do you want to join'), 'the question')
      button('I use the installed app').click()
      await waitUntil(() => text().includes('Copy the code by hand'), 'the message')
    })

    it('has a button to copy the code again, which says so once it works after being refused', async () => {
      const { page, copied, text, button } = await open('KXR7M2QD', { os: 'ios' })
      let allowed = false
      page.copyText = async value => {
        if (!allowed) throw new Error('not allowed')
        copied.push(value)
      }
      await waitUntil(() => text().includes('Where do you want to join'), 'the question')
      button('I use the installed app').click()
      await waitUntil(() => text().includes('Copy the code by hand'), 'the refusal')
      allowed = true
      button('Copy the code').click()
      await waitUntil(() => text().includes('The code is copied'), 'the copy')
      expect(copied).to.deep.equal(['KXR7-M2QD'])
    })

    it('does not ask in the installed app itself, which is where it is to be joined', async () => {
      const { text } = await open('KXR7M2QD', { os: 'ios', standalone: true })
      await waitUntil(() => text().includes('Join Worship Team'), 'the button')
      expect(text()).not.to.contain('Where do you want to join')
    })

    it('asks in Safari on a Mac too, where an app in the Dock keeps its own data, and not in that app', async () => {
      const { text, joined } = await open('KXR7M2QD', { mac: true })
      await waitUntil(() => text().includes('Where do you want to join'), 'the question')
      expect(text()).to.contain('Home Screen or Dock')
      expect(joined).to.deep.equal([])
      const inApp = await open('KXR7M2QD', { mac: true, standalone: true })
      await waitUntil(() => inApp.text().includes('Join Worship Team'), 'the button')
      expect(inApp.text()).not.to.contain('Where do you want to join')
    })

    it('does not ask anywhere else', async () => {
      for (const os of ['android', 'other'] as const) {
        const { text } = await open('KXR7M2QD', { os })
        await waitUntil(() => text().includes('Join Worship Team'), 'the button')
        expect(text()).not.to.contain('Where do you want to join')
      }
    })
  })
})
