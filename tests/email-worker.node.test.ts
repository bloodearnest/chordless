/**
 * The email Worker's answer (worker/src/email.ts): the setlist held for its sender, and a reply, with no Cloudflare.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ImportedSetlist } from '../src/js/import/email-setlist.ts'
import { readMarks } from '../src/js/import/pdf-chart.ts'
import { writeMusicXml } from '../src/js/score/score-musicxml.ts'
import { renderScoreHere } from '../src/js/score/score-render-engine.ts'
import {
  answerFor,
  handleEmail,
  type IncomingEmail,
  type Keeper,
  keeperFor,
  referencesFor,
  replyMessage,
} from '../worker/src/email.ts'
import { chartToKeep } from '../worker/src/read-pdf.ts'
import { d1Db } from './d1-db.ts'
import { email } from './make-email.ts'
import { measure as m, melodyOf } from './score-build.ts'
import { svgToPdf } from './score-svg-pdf.ts'
import { chartPdf, pdfOf } from './text-pdf.ts'

/** A Keeper that remembers what it was given */
const keeper = (account = true): Keeper & { held: ImportedSetlist[] } => ({
  sender: 'one@example.com',
  held: [],
  seen: async () => false,
  async hold(setlist) {
    this.held.push(setlist)
    return { account }
  },
})

/** Cloudflare's results, first in the message as Email Routing puts them */
const PASSED = 'Authentication-Results: mx.cloudflare.net; spf=pass; dkim=pass; dmarc=pass\r\n'

const PDF = {
  name: 'Brand New Song-chords-D.pdf',
  lines: ['Brand New Song', 'Key - D | Tempo - 90', 'CCLI Song # 1234567'],
}
const bytes = (buffer: Buffer) =>
  buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer

/** A message as Cloudflare hands it to the Worker, which records whether and what it replied */
const fakeIncoming = ({
  from = 'sender@example.com',
  raw = email('Sunday 25th October', ['1. Alpha Song in G']),
  rawSize = raw.length,
  headers = {},
}: {
  from?: string
  raw?: string | Buffer
  rawSize?: number
  headers?: Record<string, string>
} = {}) => {
  const message: IncomingEmail & { replied: boolean; sent: unknown } = {
    from,
    to: 'import@chordless.test',
    rawSize,
    raw: new Response(typeof raw === 'string' ? raw : new Uint8Array(raw))
      .body as ReadableStream<Uint8Array>,
    // (a Headers, as Cloudflare's: a name is found whatever its case)
    headers: new Headers(headers),
    replied: false,
    sent: undefined,
    reply: async reply => {
      message.replied = true
      message.sent = reply
    },
  }
  return message
}

test('an email with a list of songs is held for its sender, and answered with where it waits', async () => {
  const kept = keeper()
  const { text: body, html } = await answerFor(
    bytes(email('Sunday 25th October', ['1. Alpha Song in G', '2. Brand New Song in D'], [PDF])),
    'https://chordless.test',
    kept
  )
  assert.match(body, /^https:\/\/chordless\.test\/import-setlist$/m)
  assert.match(body, /waiting in Chordless for one@example\.com: open Chordless/)
  const [setlist] = kept.held
  assert.ok(setlist)
  assert.deepEqual(
    setlist.songs.map(song => [song.title, song.key, song.ccli]),
    [
      ['Alpha Song', 'G', null],
      ['Brand New Song', 'D', '1234567'],
    ]
  )
  assert.equal(setlist.leader.email, 'one@example.com')
  assert.ok(!body.includes('%PDF'), 'no chart in the reply')
  // The details and the songs are in both versions
  for (const version of [body, html]) {
    assert.match(version, /Subject.*\(none\)/, 'a subject that was only the date leaves none')
    assert.match(version, /2026-10-25/)
    assert.match(version, /Leader One/)
    assert.match(version, /Alpha Song \(G\)/)
    assert.match(version, /Brand New Song \(D\)/)
  }
  assert.match(html, /<a href="https:\/\/chordless\.test\/import-setlist"[^>]*>Review and create/)
  assert.match(html, />chordless\.test\/import-setlist<\/a>/)
})

const CHART = ['Verse 1', 'D         G', 'The river runs away']

test('the charts of the songs are held as the ChordPro read from them, and not their PDFs', async () => {
  const { db, sql } = d1Db()
  const raw = email(
    'Sunday 25th October',
    ['1. Alpha Song in G', '2. Brand New Song in D'],
    [
      { name: 'Alpha Song-chords-G.pdf', lines: ['Alpha Song', 'Key of G'] },
      { name: 'Brand New Song-chords-D.pdf', pdf: chartPdf(CHART) },
    ]
  )
  const kept = keeperFor(db, bytes(Buffer.from(`${PASSED}${raw.toString('latin1')}`, 'latin1')))
  assert.ok(kept)
  const { text } = await answerFor(bytes(raw), 'https://chordless.test', kept)
  assert.match(text, /words and chords it read from the charts/)
  assert.ok(!text.includes('river'), 'no chart in the reply')
  const { body } = sql.prepare('SELECT body FROM email_imports').get() as { body: string }
  assert.ok(!body.includes('%PDF'))
  // (one with no chords in it is known by its name alone)
  const { charts } = JSON.parse(body) as { charts: { filename: string; chordpro: string }[] }
  assert.deepEqual(
    charts.map(({ filename }) => filename),
    ['Brand New Song-chords-D.pdf']
  )
  const { chordpro, fromPdf, songSelect } = readMarks(charts[0]?.chordpro ?? '')
  assert.ok(fromPdf)
  assert.equal(songSelect, false)
  // (it prints neither its title nor its key: they are in its file's name)
  assert.match(
    chordpro,
    /^\{title: Brand New Song\}\n\{key: D\}\n\{comment: Verse 1\}\n\[D\]The river/
  )
})

test('a lead sheet, and a file too large to be a chart, are not kept as charts', async () => {
  const measures = [
    m(1, ['C4:1:Ho-', 'D4:1:ly', 'E4:2:one'], { section: 'VERSE 1', chords: [[0, 'C']] }),
    m(2, ['G4:2:ho-', 'E4:2:ly'], { barline: 'final' }),
  ]
  const out = await renderScoreHere(writeMusicXml(melodyOf('Holy', measures)))
  assert.ok(out)
  assert.equal(await chartToKeep(await svgToPdf(out.pages as string[]), 'a.pdf'), null)
  assert.equal(await chartToKeep(new ArrayBuffer(1024 * 1024 + 1), 'a.pdf'), null)
  assert.equal(readMarks((await chartToKeep(chartPdf(CHART), 'a.pdf')) ?? '').fromPdf, true)
})

test('a chart keeps the title and key it prints, and is given by its file’s name only what it lacks', async () => {
  const song: [string, number, number][] = [
    ['G', 40, 660],
    ['The river runs', 40, 646],
  ]
  const headOf = async (texts: Parameters<typeof pdfOf>[0]) =>
    readMarks((await chartToKeep(pdfOf([...texts, ...song]), 'By Name-chords-D.pdf')) ?? '')
      .chordpro.split('\n')
      .slice(0, 2)
  const title: [string, number, number, number] = ['Printed', 40, 740, 20]
  assert.deepEqual(await headOf([title, ['Key of G', 400, 744]]), ['{title: Printed}', '{key: G}'])
  assert.deepEqual(await headOf([title]), ['{key: D}', '{title: Printed}'])
  assert.deepEqual(await headOf([['Key of G', 400, 744]]), ['{title: By Name}', '{key: G}'])
})

test('an address with no account yet is told to sign in with it', async () => {
  const { text, html } = await answerFor(
    bytes(email('Sunday 25th October', ['1. Alpha Song in G'])),
    'https://chordless.test',
    keeper(false)
  )
  for (const version of [text, html])
    assert.match(version, /Sign in to Chordless with that address/)
})

test('an email whose sender could not be vouched for is not held, and the reply says why', async () => {
  const { text, html } = await answerFor(
    bytes(email('Sunday 25th October', ['1. Alpha Song in G'])),
    'https://chordless.test',
    null
  )
  assert.match(text, /could not confirm that this email came from your address/)
  assert.match(html, /Could not confirm who sent this/)
  assert.ok(!text.includes('import-setlist'))
})

test('an email with no songs, or no email at all, is answered with why', async () => {
  const kept = keeper()
  const none = await answerFor(bytes(email('Hello', [])), 'https://chordless.test', kept)
  assert.match(none.text, /could not find a list of songs/)
  assert.ok(!none.text.includes('import-setlist') && !none.html.includes('import-setlist'))
  const broken = await answerFor(
    new TextEncoder().encode('\u0000\u0001').buffer,
    'https://x.test',
    kept
  )
  assert.match(broken.text, /could not (find a list of songs|read that email)/)
  assert.ok(!broken.text.includes('import-setlist'))
  assert.equal(kept.held.length, 0)
})

test('the reply goes to the sender, in reply to their email', async () => {
  const message = fakeIncoming({
    headers: {
      Subject: 'Fwd: Fwd: Sunday 25th October',
      'Message-ID': '<abc@example.com>',
      References: '<one@example.com> <two@example.com>',
    },
  })
  let made: { from: string; to: string; raw: string } | null = null
  await handleEmail(
    message,
    (from, to, raw) => {
      made = { from, to, raw }
      return { from, to }
    },
    'https://chordless.test'
  )
  assert.deepEqual(message.sent, { from: 'import@chordless.test', to: 'sender@example.com' })
  assert.ok(made)
  const text = (made as { raw: string }).raw
  assert.match(text, /^To: sender@example\.com/m)
  assert.match(
    text,
    /^Subject: Re: Sunday 25th October\r?$/m,
    'the conversation it was forwarded from'
  )
  assert.match(text, /^In-Reply-To: <abc@example\.com>/m)
  // Cloudflare's rule: the email's own References, then its Message-ID
  assert.match(text, /^References: <one@example\.com> <two@example\.com> <abc@example\.com>\r?$/m)
  assert.match(text, /^From: Chordless <import@chordless\.test>/m)
})

test('an email that is too big is not read', async () => {
  const message = fakeIncoming({ raw: 'x', rawSize: 100 * 1024 * 1024 })
  await handleEmail(message, () => ({}), 'https://x.test')
  assert.equal(message.replied, false)
})

test('a subject cannot add headers to the reply', () => {
  const text = replyMessage({
    from: 'a@x.test',
    to: 'b@x.test',
    subject: 'Hi\r\nBcc: evil@x.test',
    inReplyTo: null,
    references: null,
    answer: { text: 'é', html: '<p>é</p>' },
  })
  assert.ok(!/^Bcc:/m.test(text))
})

test('an email over a rate limit is dropped with no reply, and a broken limit does not stop one', async () => {
  const make = () => fakeIncoming({ from: 'Sender@Example.com' })
  const keys: string[] = []
  const limit = (success: boolean) => ({
    limit: async ({ key }: { key: string }) => {
      keys.push(key)
      return { success }
    },
  })

  const limited = make()
  await handleEmail(limited, () => ({}), 'https://x.test', { perSender: limit(false) })
  assert.equal(limited.replied, false)
  assert.deepEqual(keys, ['sender@example.com'], 'a sender is one key, whatever its case')

  const overall = make()
  await handleEmail(overall, () => ({}), 'https://x.test', { overall: limit(false) })
  assert.equal(overall.replied, false)

  const fine = make()
  await handleEmail(fine, () => ({}), 'https://x.test', {
    perSender: limit(true),
    overall: limit(true),
  })
  assert.equal(fine.replied, true)

  const broken = make()
  const throws = {
    limit: async () => {
      throw new Error('down')
    },
  }
  await handleEmail(broken, () => ({}), 'https://x.test', { perSender: throws })
  assert.equal(broken.replied, true)
})

test('the reply lists attached charts that are not in the list, songs with no key, and a date to check', async () => {
  const { text, html } = await answerFor(
    bytes(email('Sunday 7th Nov', ['1. Alpha & Co <b> in G', '2. Plain Song'], [PDF])),
    'https://chordless.test',
    keeper()
  )
  assert.match(text, /Date: 2026-11-08 \("Sunday 7th Nov" is a Saturday/)
  assert.match(text, /^1\. Alpha & Co <b> \(G\)$/m)
  assert.match(text, /^2\. Plain Song$/m)
  assert.match(text, /Attached, but not in the list:\n- Brand New Song \(D\)/)
  assert.match(html, /Alpha &#38; Co &#60;b&#62; \(G\)/, 'escaped in the HTML version')
  assert.match(html, /Attached, but not in the list/)
})

test('the reply says so when the email has no subject, date or sender', async () => {
  const raw = ['MIME-Version: 1.0', 'Content-Type: text/plain', '', '1. Plain Song'].join('\r\n')
  const { text } = await answerFor(
    new TextEncoder().encode(raw).buffer,
    'https://chordless.test',
    keeper()
  )
  assert.match(text, /Subject: \(none\)/)
  assert.match(text, /Date: none found: you will be asked/)
  assert.match(text, /Led by: not found/)
})

test('an email that cannot be read at all is answered with how to import it another way', async () => {
  const log = console.error
  console.error = () => {}
  try {
    // (a buffer that has been handed over cannot be read)
    const gone = new ArrayBuffer(8)
    structuredClone(gone, { transfer: [gone] })
    const { text, html } = await answerFor(gone, 'https://x.test', keeper())
    assert.match(text, /could not read that email/)
    assert.match(html, /Could not read that email/)
  } finally {
    console.error = log
  }
})

test('a reply without a conversation to join, or from an address with no domain, is still a message', () => {
  const text = replyMessage({
    from: 'import',
    to: 'b@x.test',
    subject: 'Hi',
    inReplyTo: '<abc@x.test>',
    references: null,
    answer: { text: 'words', html: '<p>words</p>' },
  })
  assert.match(text, /^Message-ID: <[\w-]+@chordless\.app>/m)
  assert.match(text, /^References: <abc@x\.test>\r?$/m)
})

test('an email Cloudflare vouches for is held in D1 for the address in its From:', async () => {
  const { db, sql } = d1Db()
  const raw = Buffer.concat([
    Buffer.from(PASSED),
    email('Sunday 25th October', ['1. Alpha Song in G']),
  ])
  const message = fakeIncoming({ raw })
  let sent = ''
  await handleEmail(
    message,
    (_from, _to, text) => {
      sent = text
      return {}
    },
    'https://chordless.test',
    {},
    db
  )
  const rows = sql.prepare('SELECT sender_email, body FROM email_imports').all() as {
    sender_email: string
    body: string
  }[]
  assert.equal(rows.length, 1)
  assert.equal(rows[0]?.sender_email, 'one@example.com', 'the From: of the email, in lower case')
  assert.equal((JSON.parse(rows[0]?.body ?? '{}') as ImportedSetlist).songs[0]?.title, 'Alpha Song')
  assert.ok(sent.length > 0)

  // Without Cloudflare's pass first, nothing is kept
  const unvouched = fakeIncoming({
    raw: Buffer.concat([
      Buffer.from('Authentication-Results: evil.test; dmarc=pass\r\n'),
      email('Sunday 25th October', ['1. Alpha Song in G']),
    ]),
  })
  await handleEmail(unvouched, () => ({}), 'https://chordless.test', {}, db)
  assert.equal((sql.prepare('SELECT count(*) AS n FROM email_imports').get() as { n: number }).n, 1)
  assert.equal(unvouched.replied, true, 'the sender is still told why')
})

/** A vouched-for email, as it comes from Email Routing, held in D1 */
const vouched = (headers: Record<string, string>, reply?: IncomingEmail['reply']) => {
  const message = fakeIncoming({
    raw: Buffer.concat([Buffer.from(PASSED), email('Sunday 25th October', ['1. Alpha Song in G'])]),
    headers,
  })
  if (reply) message.reply = reply
  return message
}
const heldCount = (sql: ReturnType<typeof d1Db>['sql']) =>
  (sql.prepare('SELECT count(*) AS n FROM email_imports').get() as { n: number }).n

test('an email whose reply Cloudflare refuses is still taken, its setlist waiting: the handler does not throw', async () => {
  const { db, sql } = d1Db()
  const message = vouched({ 'Message-ID': '<abc@example.com>' }, async () => {
    throw Object.assign(new Error('original email is not repliable or exceeds reply limit'), {
      code: 'E_REPLY_REFUSED',
    })
  })
  // (a handler that throws has the sending server try again, for days: each time the setlist was held again)
  await handleEmail(message, () => ({}), 'https://chordless.test', {}, db)
  assert.equal(heldCount(sql), 1)
  // (and one refused with no code to say why)
  const plain = vouched({ 'Message-ID': '<def@example.com>' }, async () => {
    throw new Error('refused')
  })
  await handleEmail(plain, () => ({}), 'https://chordless.test', {}, db)
  assert.equal(heldCount(sql), 2)
})

test('the same email delivered again is not held again, nor answered again', async () => {
  const { db, sql } = d1Db()
  const first = vouched({ 'Message-ID': '<abc@example.com>' })
  await handleEmail(first, () => ({}), 'https://chordless.test', {}, db)
  const again = vouched({ 'Message-ID': ' <abc@example.com>' })
  await handleEmail(again, () => ({}), 'https://chordless.test', {}, db)
  assert.equal(heldCount(sql), 1)
  assert.equal(first.replied, true)
  assert.equal(again.replied, false)
  // The Message-ID is not kept, only a hash of it; and the page is not given it as part of the setlist
  const body = (sql.prepare('SELECT body FROM email_imports').get() as { body: string }).body
  assert.ok(!body.includes('abc@example.com'))
  assert.match((JSON.parse(body) as { messageKey: string }).messageKey, /^[0-9a-f]{64}$/)

  // Another email (another Message-ID), or one with none, is held
  await handleEmail(
    vouched({ 'Message-ID': '<def@example.com>' }),
    () => ({}),
    'https://chordless.test',
    {},
    db
  )
  await handleEmail(vouched({}), () => ({}), 'https://chordless.test', {}, db)
  await handleEmail(vouched({}), () => ({}), 'https://chordless.test', {}, db)
  assert.equal(heldCount(sql), 4)
})

test("a reply's References are the email's own, or its one In-Reply-To, then its Message-ID, however they were folded", () => {
  const headers = (fields: Record<string, string>) => ({
    get: (name: string) => fields[name] ?? null,
  })
  assert.equal(
    referencesFor(
      headers({ 'Message-ID': '<c@x>', References: '<a@x>\r\n <b@x>', 'In-Reply-To': '<b@x>' })
    ),
    '<a@x> <b@x> <c@x>'
  )
  assert.equal(
    referencesFor(headers({ 'Message-ID': '<c@x>', 'In-Reply-To': '<b@x>' })),
    '<b@x> <c@x>'
  )
  // (an In-Reply-To of more than one says nothing of which came before)
  assert.equal(
    referencesFor(headers({ 'Message-ID': '<c@x>', 'In-Reply-To': '<a@x> <b@x>' })),
    '<c@x>'
  )
  assert.equal(referencesFor(headers({})), '')
})

/**
 * The threading headers of emails as leaders' mail programs really write them (from leaders' emails of 2025 and 2026, the ids made
 * up but of the same form), in a `Headers` as Cloudflare hands them over: a name is found whatever its case.
 */
const REAL = {
  // iPhone Mail, sent through Gmail: `Message-Id`, and nothing else
  apple: { 'Message-Id': '<5C1E2A90-7D3B-4F6E-9A21-0B8C4D6E2F13@gmail.com>' },
  // Gmail, a new email
  gmail: { 'Message-ID': '<CABx-uQr7Kp=2YdNw9Lm_Tz4Vq8Hs1Gf+Jc6Xe3Ra5Ub0Wn7Ik@mail.gmail.com>' },
  // Gmail, a reply: one id in each
  gmailReply: {
    References: '<CABx-uQpE4m=Hk2Rz8Wq_Lc5Vn1Ty7Gd+Js3Xa9Ob6Uf0Ni4Mh@mail.gmail.com>',
    'In-Reply-To': '<CABx-uQpE4m=Hk2Rz8Wq_Lc5Vn1Ty7Gd+Js3Xa9Ob6Uf0Ni4Mh@mail.gmail.com>',
    'Message-ID': '<CABx-uQs9Zt=Wd4Ka1Pq_Mx7Ce2Ln5Hb+Rv8Gy3Jf6Su0Oi1Ex@mail.gmail.com>',
  },
  // Gmail, forwarding an iPhone's email to the import address: as the one whose reply Cloudflare accepted (30 November)
  gmailForward: {
    References: '<5C1E2A90-7D3B-4F6E-9A21-0B8C4D6E2F13@gmail.com>',
    'Message-ID': '<CAHq=Wn4Rt8Lx2Pb6Kz_Vc1Ys9Md3Gf+Ja7Xe5Ub0Oh2Ti6Nk@mail.gmail.com>',
  },
}

test('a reply’s References, for emails as leaders’ mail programs write them', () => {
  const of = (fields: Record<string, string>) => referencesFor(new Headers(fields))
  assert.equal(of(REAL.apple), '<5C1E2A90-7D3B-4F6E-9A21-0B8C4D6E2F13@gmail.com>')
  assert.equal(of(REAL.gmail), REAL.gmail['Message-ID'])
  assert.equal(
    of(REAL.gmailReply),
    `${REAL.gmailReply.References} ${REAL.gmailReply['Message-ID']}`
  )
  // (what Cloudflare took: the forward's References, then its Message-ID)
  assert.equal(
    of(REAL.gmailForward),
    `${REAL.gmailForward.References} ${REAL.gmailForward['Message-ID']}`
  )
})

test('an iPhone’s email (its `Message-Id` not in the usual case) is answered in reply to it, and held once', async () => {
  const { db, sql } = d1Db()
  const sent: string[] = []
  const deliver = () =>
    handleEmail(
      fakeIncoming({
        raw: Buffer.concat([
          Buffer.from(PASSED),
          email('Sunday 25th October', ['1. Alpha Song in G']),
        ]),
        headers: { ...REAL.apple, Subject: 'Sunday 25th October' },
      }),
      (_from, _to, raw) => {
        sent.push(raw)
        return {}
      },
      'https://chordless.test',
      {},
      db
    )
  await deliver()
  assert.equal(sent.length, 1)
  const id = REAL.apple['Message-Id']
  assert.match(sent[0] ?? '', new RegExp(`^In-Reply-To: ${id}\r$`, 'm'))
  assert.match(sent[0] ?? '', new RegExp(`^References: ${id}\r$`, 'm'))
  // Delivered again: the same email, known by its `Message-Id`
  await deliver()
  assert.equal(sent.length, 1)
  assert.equal((sql.prepare('SELECT count(*) AS n FROM email_imports').get() as { n: number }).n, 1)
})
