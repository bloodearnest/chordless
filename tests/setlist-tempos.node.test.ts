/** Giving the songs in setlists that have no tempo their library's (scripts/fill-setlist-tempos.ts): what is worked out, and the SQL */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { fillTempos, tempoOfChart } from '../scripts/setlist-tempos.ts'
import { d1Db } from './d1-db.ts'

const T = '2026-12-01T10:00:00.000Z'
const NOW = '2026-12-28T10:00:00.000Z'

const entry = (songUuid: string, tempo: number | null) => ({
  songUuid,
  songId: `id-${songUuid}`,
  title: "It's “quoted”",
  key: 'G',
  tempo,
  extra: { structure: { steps: ['v'], edited: false } },
})

const stored = (songs: unknown[]) => ({
  setlist_id: "s'1",
  date: '2026-06-07',
  library_id: 'l1',
  songs: JSON.stringify(songs),
  version: 4,
})

const tempoOf = (library: string, songUuid: string) =>
  library === 'l1' && songUuid === 'one' ? 72 : null

describe('the tempo of a chart', () => {
  it('is a number, whatever else is written with it, and none where there is none', () => {
    assert.equal(tempoOfChart('{title: Song}\n{tempo: 72}\n\n[G]Words'), 72)
    assert.equal(tempoOfChart('{title: Song}\n{tempo: 120 (1/8)}\n\n[G]Words'), 120)
    assert.equal(tempoOfChart('{title: Song}\n\n[G]Words'), null)
  })
})

describe('the setlists’ missing tempos', () => {
  it('are filled where the song has one, in a statement that changes nothing else, once, and not a setlist changed since', () => {
    const setlist = stored([entry('one', null), entry('one', 90), entry('none', null)])
    const { filled, left, statement } = fillTempos(setlist, tempoOf, NOW)
    assert.deepEqual([filled, left], [1, 1])
    assert.ok(statement)

    const { sql } = d1Db()
    sql.exec(`INSERT INTO accounts (account_id, created_at) VALUES ('ann', '${T}')`)
    sql
      .prepare(
        `INSERT INTO setlists (setlist_id, account_id, date, time, type, name, created_at, songs, version, modified_at)
         VALUES (?, 'ann', ?, '', '', '', '${T}', ?, ?, '${T}')`
      )
      .run(setlist.setlist_id, setlist.date, setlist.songs, setlist.version)
    const read = () => {
      const row = sql.prepare('SELECT songs, version, modified_at FROM setlists').get()
      return [JSON.parse(String(row?.songs)), row?.version, row?.modified_at]
    }
    const after = [[entry('one', 72), entry('one', 90), entry('none', null)], 5, NOW]
    sql.exec(statement)
    assert.deepEqual(read(), after)
    // (its version is another now, as it is when someone has changed it)
    sql.exec(statement)
    assert.deepEqual(read(), after)
  })

  it('are left, and nothing is written, where there is nothing to fill', () => {
    const setlist = stored([entry('one', 90), entry('none', null)])
    assert.deepEqual(fillTempos(setlist, tempoOf, NOW), { filled: 0, left: 1, statement: null })
  })
})
