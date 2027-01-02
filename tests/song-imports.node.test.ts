/**
 * The songs waiting to be imported (worker/src/song-imports.ts, docs/IMPORT_WIZARD.md): the files of a song find each other, whichever
 * comes first and from whichever device; nobody else sees them; and they go when saved, removed or left too long.
 */
import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import { markedFromPdf, readMarks } from '../src/js/import/pdf-chart.ts'
import { writeMusicXml } from '../src/js/score/score-musicxml.ts'
import { renderScoreHere } from '../src/js/score/score-render-engine.ts'
import type { D1Db } from '../worker/src/d1.ts'
import type { Env, SongBucket } from '../worker/src/env.ts'
import { signAccessToken } from '../worker/src/session-tokens.ts'
import { MOST_WAITING, sweepSongImports, WAITS_FOR_MS } from '../worker/src/song-imports.ts'
import { contractRequest } from './contract-request.ts'
import { d1Db } from './d1-db.ts'
import { measure as m, melodyOf } from './score-build.ts'
import { svgToPdf } from './score-svg-pdf.ts'
import { chartPdf } from './text-pdf.ts'

const DAY = 24 * 60 * 60 * 1000
const FILES = '/api/v2/song-imports/files'
const PDF = 'application/pdf'
const bytesOf = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer

async function leadSheetFrom(first: string, fifths = 0): Promise<ArrayBuffer> {
  const measures = [
    m(1, [`${first}:1:Ho-`, 'D4:1:ly', 'E4:1:is', 'G4:1:He'], { section: 'VERSE 1' }),
    m(2, ['G4:2:ho-', 'E4:1:ly', 'r:1'], { barline: 'final' }),
  ].map(measure => ({ ...measure, fifths }))
  const out = await renderScoreHere(writeMusicXml(melodyOf('Holy', measures)))
  assert.ok(out, 'Verovio engraved it')
  return svgToPdf(out.pages as string[])
}

let sheetPdf: ArrayBuffer
let otherPdf: ArrayBuffer
before(async () => {
  sheetPdf = await leadSheetFrom('C4')
  otherPdf = await leadSheetFrom('A3', 2)
})

/** A bucket that lists two objects at a time, so that whoever lists has to ask for the rest */
function fakeBucket() {
  const objects = new Map<string, { value: ArrayBuffer; uploaded: Date }>()
  const bucket: SongBucket = {
    async list({ prefix, limit = 2, cursor }) {
      const keys = [...objects.keys()].filter(key => key.startsWith(prefix)).sort()
      const from = cursor ? keys.findIndex(key => key > cursor) : 0
      const page = from < 0 ? [] : keys.slice(from, from + limit)
      const truncated = from >= 0 && from + limit < keys.length
      return {
        objects: page.map(key => ({ key, size: 0, uploaded: objects.get(key)?.uploaded })),
        truncated,
        cursor: truncated ? page.at(-1) : undefined,
      }
    },
    async get(key) {
      const found = objects.get(key)
      if (!found) return null
      return {
        text: async () => new TextDecoder().decode(found.value),
        arrayBuffer: async () => found.value,
        body: new Blob([found.value]).stream() as ReadableStream<Uint8Array>,
      }
    },
    async put(key, value) {
      objects.set(key, { value: value as ArrayBuffer, uploaded: new Date() })
    },
    async delete(keys) {
      for (const key of keys) objects.delete(key)
    },
  }
  return { bucket, objects }
}

interface Waiting {
  id: string
  version: number
  title: string
  ccli: string | null
  songSelect: boolean
  pickedKey: string | null
  lacks: string[]
  chart: { key: string | null; name: string | null } | null
  sheet: { key: string | null; name: string | null } | null
}

function setUp() {
  const { db, sql } = d1Db()
  const { bucket, objects } = fakeBucket()
  const env = {
    DB: db as D1Db,
    SONG_BUCKET: bucket as SongBucket | undefined,
    SESSION_SIGNING_KEY: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64'),
    GOOGLE_CLIENT_ID: 'test',
    GOOGLE_CLIENT_SECRET: 'test',
    ASSETS: { fetch: async () => new Response('asset') },
  } satisfies Env
  const at = new Date().toISOString()
  for (const id of ['me', 'you'])
    sql.prepare('INSERT INTO accounts (account_id, created_at) VALUES (?, ?)').run(id, at)
  const send = async (
    who: string | null,
    method: string,
    path: string,
    body?: ArrayBuffer,
    type = 'text/plain;charset=UTF-8'
  ) =>
    contractRequest(
      new Request(`https://example.test${path}`, {
        method,
        headers: {
          ...(who && {
            Authorization: `Bearer ${await signAccessToken({ accountId: who, sessionId: 's', email: `${who}@example.com` }, env)}`,
          }),
          ...(body && { 'Content-Type': type }),
        },
        body,
      }),
      env
    )
  const add = async (query: string, body: string | ArrayBuffer, who = 'me') => {
    const isText = typeof body === 'string'
    const response = await send(
      who,
      'POST',
      `${FILES}?${query}`,
      isText ? bytesOf(body) : body,
      isText ? undefined : PDF
    )
    assert.equal(response.status, 200, await response.clone().text())
    return (await response.json()) as { import: Waiting; joined: boolean }
  }
  const list = async (who = 'me') => {
    const response = await send(who, 'GET', '/api/v2/song-imports')
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('Cache-Control'), 'private, no-store')
    return ((await response.json()) as { imports: Waiting[] }).imports
  }
  return { db, sql, env, bucket, objects, send, add, list }
}

const chart = (title: string, more = '', words = '[G]Hello') =>
  `{title: ${title}}\n{key: G}\n${more}\n${words}\n`

test('the ChordPro and the lead sheet of a song find each other by CCLI number, whichever comes first', async () => {
  for (const first of ['chart', 'sheet']) {
    const { add, list, send } = setUp()
    const text = chart('Holy', '{ccli: 123}')
    const parts: [string, string | ArrayBuffer][] = [
      ['source=songselect&name=holy.cho&pickedKey=A', text],
      ['source=songselect&ccli=123&title=Holy&name=holy.pdf', sheetPdf],
    ]
    if (first === 'sheet') parts.reverse()
    const one = await add(...(parts[0] as [string, string]))
    assert.equal(one.joined, false)
    const two = await add(...(parts[1] as [string, string]))
    assert.equal(two.joined, true)
    const [song, ...others] = await list()
    assert.deepEqual(others, [])
    assert.ok(song)
    assert.equal(song.id, one.import.id)
    assert.equal(song.version, 2)
    assert.equal(song.title, 'Holy')
    assert.equal(song.ccli, '123')
    assert.equal(song.songSelect, true)
    assert.equal(song.pickedKey, 'A')
    assert.deepEqual(song.chart, { key: 'G', name: 'holy.cho' })
    assert.deepEqual(song.sheet, { key: 'C', name: 'holy.pdf' })

    const whole = (await (await send('me', 'GET', `/api/v2/song-imports/${song.id}`)).json()) as {
      chordpro: string
      musicxml: string
    }
    assert.equal(whole.chordpro, text)
    assert.match(whole.musicxml, /<score-partwise/)
  }
})

test('with no CCLI number on one of them they go by title, in any alphabet, and by nothing for a title with no letters', async () => {
  const { add, list } = setUp()
  await add('', chart('Holy, Holy!', '{ccli: 5}'))
  assert.equal((await add('title=holy%20holy', sheetPdf)).joined, true)
  await add('', chart('Святий Боже'))
  assert.equal((await add(`title=${encodeURIComponent('Інша пісня')}`, sheetPdf)).joined, false)
  assert.equal((await add(`title=${encodeURIComponent('Святий боже')}`, sheetPdf)).joined, true)
  await add('', chart('???'))
  assert.equal((await add('title=!!!', sheetPdf)).joined, false)
  // (two numbers that differ are two songs, though they have one title)
  assert.equal((await add('ccli=6&title=Holy%20Holy', sheetPdf)).joined, false)
  assert.equal((await list()).length, 6)
})

test('a chart of a song that has one is another song, unless it is the same file or SongSelect’s own again', async () => {
  const { add, list, objects } = setUp()
  const mine = chart('Our Song')
  await add('name=a.cho', mine)
  assert.equal((await add('name=b.cho', mine)).joined, true, 'the same file')
  assert.equal((await add('name=c.cho', chart('Our Song', '', '[C]Another way'))).joined, false)
  assert.equal((await list()).length, 2)
  assert.equal(objects.size, 2)

  // SongSelect's own again replaces the one that waits, and its file goes
  await add('source=songselect', chart('Theirs', '{ccli: 9}'))
  const again = await add('source=songselect', chart('Theirs', '{ccli: 9}', '[D]Hello'))
  assert.equal(again.joined, true)
  assert.equal((await list()).length, 3)
  assert.equal(objects.size, 3)
  // (one with CCLI's wording in it is SongSelect's, however it came; one that only names the number is somebody's)
  assert.equal(
    (await add('', chart('Theirs', '{ccli: 9}\n{ccli_license: 7}', '[E]Hello'))).joined,
    true
  )
  assert.equal((await add('', chart('Theirs', '{ccli: 9}', '[A]Mine'))).joined, false)
})

test('a file can be put in the song it is for, whatever it says of itself, and replaces the one there', async () => {
  const { add, objects, send, list } = setUp()
  const { import: song } = await add('', chart('Holy', '{ccli: 1}'))
  await add(`import=${song.id}&ccli=999&title=Wholly`, sheetPdf)
  const { import: after } = await add(`import=${song.id}`, otherPdf)
  assert.equal(after.title, 'Holy', 'the ChordPro says the title')
  assert.equal(after.version, 3)
  assert.equal(after.sheet?.key, 'D', 'read from its key signature')
  assert.equal(objects.size, 2)
  assert.equal((await list()).length, 1)
  const gone = await send('me', 'POST', `${FILES}?import=${'0'.repeat(26)}`, bytesOf(chart('X')))
  assert.equal(gone.status, 404)
})

test('an arrangement of somebody’s own is not SongSelect’s, whatever comes for it after', async () => {
  const { add, send, list } = setUp()
  const wording = '{ccli: 4}\n{ccli_license: 7}'
  const { import: song } = await add('', chart('Ours', wording))
  assert.equal(song.songSelect, true)
  const mark = (who: string, own: unknown, id = song.id) =>
    send(
      who,
      'PATCH',
      `/api/v2/song-imports/${id}`,
      bytesOf(JSON.stringify({ own })),
      'application/json'
    )
  assert.equal((await mark('you', true)).status, 404)
  assert.equal((await mark('me', 'yes')).status, 400)
  const marked = ((await (await mark('me', true)).json()) as { import: Waiting }).import
  assert.equal(marked.songSelect, false)
  assert.equal(marked.version, 2)
  // SongSelect's own chart of it is another song, and does not replace it; a lead sheet joins it, and it is still theirs
  assert.equal((await add('source=songselect', chart('Ours', wording, '[D]Hello'))).joined, false)
  const { import: after } = await add(`import=${song.id}`, sheetPdf)
  assert.equal(after.songSelect, false)
  assert.equal((await list()).length, 2)
  const back = ((await (await mark('me', false)).json()) as { import: Waiting }).import
  assert.equal(back.songSelect, true)
})

test('what SongSelect does not have is kept, until it comes', async () => {
  const { add } = setUp()
  const first = await add('source=songselect&lacks=sheet&lacks=chart', chart('Rare', '{ccli: 3}'))
  assert.deepEqual(first.import.lacks, ['sheet'])
  const second = await add('source=songselect&ccli=3&lacks=chart', sheetPdf)
  assert.deepEqual(second.import.lacks, [])
})

test('a title comes from the chart, else what was said with it, else its file’s name', async () => {
  const { add, send } = setUp()
  assert.equal((await add('title=Said&name=file.cho', '[G]no title')).import.title, 'Said')
  assert.equal((await add('name=My%20Song.cho', '[G]no title at all')).import.title, 'My Song')
  assert.equal((await add('', '[G]nothing')).import.title, 'Untitled')
  const { import: sheet } = await add('name=My%20Hymn.pdf', sheetPdf)
  assert.equal(sheet.title, 'My Hymn')
  assert.equal((await add('', sheetPdf)).import.title, 'Untitled')
  const read = await send('me', 'GET', `/api/v2/song-imports/${sheet.id}`)
  assert.equal(((await read.json()) as { chordpro: string | null }).chordpro, null)
  // (and what a chart says of itself is cut short, and a CCLI number that is none is not one)
  const long = await add('', chart('x'.repeat(5000), '{ccli: none}'))
  assert.equal(long.import.title.length, 200)
  assert.equal(long.import.ccli, null)
})

test('nobody else sees them, or can add to them, take them or remove them', async () => {
  const { add, list, send, sql } = setUp()
  const { import: song } = await add('', chart('Mine', '{ccli: 1}'))
  await add('ccli=1', sheetPdf)
  assert.deepEqual(await list('you'), [])
  const path = `/api/v2/song-imports/${song.id}`
  assert.equal((await send('you', 'GET', path)).status, 404)
  assert.equal(
    (await send('you', 'POST', `${FILES}?import=${song.id}`, bytesOf(chart('X')))).status,
    404
  )
  await send('you', 'DELETE', path)
  assert.equal((await list()).length, 1)
  assert.equal(
    (await add('ccli=1', sheetPdf, 'you')).joined,
    false,
    'their own, not one of another’s'
  )

  // Its PDF is kept with the song it is saved as, by the account it waits for
  const at = new Date().toISOString()
  for (const who of ['me', 'you']) {
    sql
      .prepare('INSERT INTO libraries (library_id, account_id, created_at) VALUES (?, ?, ?)')
      .run(`lib-${who}`, who, at)
    sql
      .prepare(`INSERT INTO library_songs (library_id, song_uuid, song_id, title, is_default, modified_at)
        VALUES (?, 'song', 'ccli-1', 'Mine', 1, ?)`)
      .run(`lib-${who}`, at)
  }
  const pdf = (who: string) => `/api/v2/libraries/lib-${who}/songs/song/pdf`
  assert.equal((await send('you', 'PUT', `${pdf('you')}?import=${song.id}`)).status, 404)
  assert.equal((await send('me', 'PUT', `${pdf('me')}?import=${song.id}`)).status, 200)
  const kept = await (await send('me', 'GET', pdf('me'))).arrayBuffer()
  assert.deepEqual(new Uint8Array(kept), new Uint8Array(sheetPdf))
  assert.equal((await list()).length, 1, 'it waits until it is taken off the list')
  const { import: bare } = await add('', chart('No sheet'))
  assert.equal((await send('me', 'PUT', `${pdf('me')}?import=${bare.id}`)).status, 404)
})

test('one that is saved or removed goes, with its files', async () => {
  const { add, list, send, objects } = setUp()
  const { import: song } = await add('', chart('Holy'))
  await add('title=Holy', sheetPdf)
  await add('', chart('Stays'))
  assert.equal(objects.size, 3)
  assert.equal((await send('me', 'DELETE', `/api/v2/song-imports/${song.id}`)).status, 200)
  assert.deepEqual(
    (await list()).map(each => each.title),
    ['Stays']
  )
  assert.equal(objects.size, 1)
  // (again, from another tab, is no failure)
  assert.equal((await send('me', 'DELETE', `/api/v2/song-imports/${song.id}`)).status, 200)
})

const PRINTED = ['Verse 1', 'G         D', 'The river runs away', 'G C hold D', 'and on']
const AT_THE_FOOT = [
  'CCLI Song # 7777',
  'For use solely with the SongSelect Terms of Use',
  'CCLI License # 5',
]

test('a PDF of a chart is kept as the ChordPro that is read from it, and not as a PDF', async () => {
  const { send, add, objects } = setUp()
  const { import: song } = await add('name=Runs%20Away.pdf', chartPdf(PRINTED))
  assert.equal(song.title, 'Runs Away')
  assert.equal(song.songSelect, false)
  assert.equal(song.sheet, null)
  assert.deepEqual(song.chart, { key: null, name: 'Runs Away.pdf' })
  assert.deepEqual(
    [...objects.keys()].map(key => key.split('.').at(-1)),
    ['cho']
  )
  const { chordpro } = (await (
    await send('me', 'GET', `/api/v2/song-imports/${song.id}`)
  ).json()) as {
    chordpro: string
  }
  const { chordpro: read, fromPdf, unsure } = readMarks(chordpro)
  assert.match(read, /\{comment: Verse 1\}\n\[G\]The river/)
  assert.ok(fromPdf)
  assert.deepEqual(unsure, ['G C hold D'])
})

test('a chart with a CCLI licence number at its foot is not SongSelect’s for that', async () => {
  const { add } = setUp()
  const { import: song } = await add('', chartPdf([...PRINTED, 'CCLI License # 5']))
  assert.equal(song.songSelect, false)
})

test('SongSelect’s chord sheet PDF is its ChordPro until that comes, and never takes its place', async () => {
  const { send, add } = setUp()
  const pdf = chartPdf([...PRINTED, ...AT_THE_FOOT])
  const { import: song } = await add('name=Runs.pdf', pdf)
  assert.equal(song.songSelect, true)
  assert.equal(song.ccli, '7777')
  const textOf = async () =>
    (
      (await (await send('me', 'GET', `/api/v2/song-imports/${song.id}`)).json()) as {
        chordpro: string
      }
    ).chordpro
  const own = await add('source=songselect', chart('Runs', '{ccli: 7777}'))
  assert.equal(own.import.id, song.id)
  assert.equal(readMarks(await textOf()).fromPdf, false)
  const again = await add('name=Runs.pdf', pdf)
  assert.ok(again.joined)
  assert.equal(again.import.version, own.import.version)
  assert.equal(readMarks(await textOf()).fromPdf, false)
})

test('a chart that was read from a PDF in an email is as if its PDF had come', async () => {
  const { add } = setUp()
  const text = markedFromPdf('{title: Runs}\n{ccli: 7777}\n[G]The river', [], { songSelect: true })
  const { import: song } = await add('name=Runs.pdf', text)
  assert.equal(song.songSelect, true)
  const own = await add('source=songselect', chart('Runs', '{ccli: 7777}'))
  assert.equal(own.import.id, song.id)
  assert.equal((await add('name=Runs.pdf', text)).import.version, own.import.version)
})

test('a chord sheet is not taken for the lead sheet a song needs', async () => {
  const { send, add } = setUp()
  const { import: song } = await add('source=songselect', chart('Runs', '{ccli: 7777}'))
  const put = () => send('me', 'POST', `${FILES}?import=${song.id}`, chartPdf(PRINTED), PDF)
  const refused = await put()
  assert.equal(refused.status, 422)
  assert.match(await refused.text(), /chord sheet/)
  // (with its lead sheet, it is a chart chosen in place of the one it has)
  await add(`import=${song.id}`, sheetPdf)
  assert.equal((await put()).status, 200)
})

test('what is not a song is refused, and nothing is kept of it', async () => {
  const { send, list, objects, env } = setUp()
  const post = async (query: string, body: ArrayBuffer, type?: string) =>
    (await send('me', 'POST', `${FILES}?${query}`, body, type)).status
  const good = bytesOf(chart('Good'))
  assert.equal(await post('', good, 'application/json'), 415)
  assert.equal(await post('', bytesOf('  \n')), 400)
  assert.equal(await post('', bytesOf('a\0b')), 400)
  assert.equal(await post('name=1-Rare.cho', bytesOf('no chordPro for this song')), 422)
  assert.equal(await post('', bytesOf('{title: Nothing}\n{comment: Verse 1}\n')), 422)
  assert.equal(await post('', new Uint8Array([0xff, 0xfe, 0x41]).buffer), 400)
  assert.equal(await post('', bytesOf('hello'), PDF), 400)
  assert.equal(await post('', bytesOf('%PDF-1.4 and nothing in it'), PDF), 422)
  assert.equal(await post('', new ArrayBuffer(256 * 1024 + 1)), 413)
  assert.equal(await post('', new ArrayBuffer(1024 * 1024 + 1), PDF), 413)
  assert.equal(await post(`name=${'x'.repeat(201)}`, good), 400)
  assert.equal(await post('ccli=12a', good), 400)
  assert.equal(await post('lacks=melody', good), 400)
  assert.deepEqual(await list(), [])
  assert.equal(objects.size, 0)

  assert.equal((await send(null, 'GET', '/api/v2/song-imports')).status, 401)
  assert.equal((await send('me', 'HEAD', '/api/v2/song-imports')).status, 404)
  assert.equal((await send('me', 'PUT', '/api/v2/song-imports')).status, 404)
  env.SONG_BUCKET = undefined
  assert.equal((await send('me', 'GET', '/api/v2/song-imports')).status, 503)
})

test('an account has so many waiting and no more, and can still add to one of them', async () => {
  const { add, send, sql } = setUp()
  const { import: song } = await add('', chart('First'))
  const { body, expires_at } = sql.prepare('SELECT * FROM account_song_imports').get() as {
    body: string
    expires_at: string
  }
  const insert = sql.prepare(
    `INSERT INTO account_song_imports (account_id, import_id, body, created_at, expires_at) VALUES ('me', ?, ?, 'x', ?)`
  )
  for (let i = 1; i < MOST_WAITING; i++)
    insert.run(String(i).padStart(26, '0'), body.replace('First', `Song ${i}`), expires_at)
  assert.equal((await send('me', 'POST', FILES, bytesOf(chart('One more')))).status, 409)
  assert.equal((await add(`import=${song.id}`, sheetPdf)).joined, true)
})

test('files that come for one song at once, from two devices, are both kept', async () => {
  const { add, list, env, db, send } = setUp()
  const { import: song } = await add('', chart('Holy', '{ccli: 1}'))
  await Promise.all([
    add('ccli=1', sheetPdf),
    add(`import=${song.id}`, chart('Holy', '{ccli: 1}', '[C]New')),
  ])
  const [after, ...others] = await list()
  assert.deepEqual(others, [])
  assert.equal(after?.version, 3)
  assert.ok(after?.sheet)
  const read = await send('me', 'GET', `/api/v2/song-imports/${song.id}`)
  assert.match(((await read.json()) as { chordpro: string }).chordpro, /\[C\]New/)

  // One that is changed every time it is looked at is given up on, and says so
  env.DB = {
    ...db,
    prepare: text =>
      db.prepare(text.startsWith('UPDATE account_song') ? `${text} AND 0 = 1` : text),
    batch: statements => db.batch(statements),
  }
  assert.equal(
    (await send('me', 'POST', `${FILES}?import=${song.id}`, bytesOf(chart('X')))).status,
    409
  )
  const own = bytesOf('{"own":true}')
  const path = `/api/v2/song-imports/${song.id}`
  assert.equal((await send('me', 'PATCH', path, own, 'application/json')).status, 409)
})

test('a song whose file is not in storage is an error, not a song without one', async () => {
  const { add, send, objects } = setUp()
  const { import: song } = await add('', chart('Holy'))
  objects.clear()
  assert.equal((await send('me', 'GET', `/api/v2/song-imports/${song.id}`)).status, 500)
})

test('the daily sweep takes the songs that waited too long, and files with no song', async () => {
  const { add, list, sql, db, bucket, objects } = setUp()
  const { import: old } = await add('', chart('Old'))
  await add('title=Old', sheetPdf)
  await add('', chart('New'))
  await bucket.put('account/gone/imports/01ABC/x.cho', bytesOf('x'))
  await bucket.put('account/me/other.txt', bytesOf('not an import'))
  const past = new Date(Date.now() - 1).toISOString()
  sql
    .prepare(
      'UPDATE account_song_imports SET expires_at = ?, version = version + 1 WHERE import_id = ?'
    )
    .run(past, old.id)
  assert.deepEqual(
    (await list()).map(each => each.title),
    ['New'],
    'it is not shown from then'
  )

  // (files are left for a day: a song's row is written just after its file)
  assert.deepEqual(await sweepSongImports(db, bucket), { expired: 1, orphans: 0 })
  assert.equal(objects.size, 5)
  const later = new Date(Date.now() + 2 * DAY)
  assert.deepEqual(await sweepSongImports(db, bucket, later), { expired: 0, orphans: 3 })
  assert.deepEqual((await list()).length, 1)
  assert.equal(objects.size, 2)
  assert.ok(objects.has('account/me/other.txt'))

  assert.deepEqual(await sweepSongImports(db, bucket, new Date(Date.now() + WAITS_FOR_MS + DAY)), {
    expired: 1,
    orphans: 1,
  })
})
