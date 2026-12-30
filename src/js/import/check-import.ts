/**
 * A setlist read from an email (worker/src/email-imports.ts), checked as untrusted input: the Worker keeps what the
 * email said (titles, keys, CCLI numbers, the leader's name and email, and what they wrote beside the songs), and anyone can write an email.
 */

import { LONGEST_SETLIST_NOTE, LONGEST_SONG_NOTE } from '../setlist/setlist-note.ts'
import type { EmailPerson, ImportedSetlist, ImportedSong } from './email-setlist.ts'
import { readMarks } from './pdf-chart.ts'

const MAX_SONGS = 100
const MAX_TEXT = 500
/** The longest chart of 454 real ones was 5 KB */
const MAX_CHART = 64 * 1024

const text = (value: unknown): string =>
  typeof value === 'string' ? value.slice(0, MAX_TEXT).replace(/\p{Cc}/gu, ' ') : ''
const maybe = (value: unknown): string | null => text(value) || null
/** The note keeps its lines, and nothing else that is not text */
const note = (value: unknown, longest = LONGEST_SETLIST_NOTE): string =>
  typeof value === 'string'
    ? value
        .slice(0, longest)
        .replace(/(?!\n)\p{Cc}/gu, ' ')
        .trim()
    : ''
const date = (value: unknown): string =>
  /^\d{4}-\d{2}-\d{2}$/.test(String(value)) ? String(value) : ''

function person(value: unknown): EmailPerson {
  const have = (value ?? {}) as Record<string, unknown>
  // (lower case before the cut: a letter can be longer in lower case, İ is i and a dot)
  const email = typeof have.email === 'string' ? have.email.toLowerCase() : have.email
  return { name: text(have.name), email: text(email) }
}

function song(value: unknown): ImportedSong {
  const have = (value ?? {}) as Record<string, unknown>
  const title = text(have.title)
  const tempo = Number(have.tempo)
  const titles = Array.isArray(have.titles)
    ? have.titles.slice(0, 10).map(text).filter(Boolean)
    : []
  return {
    title,
    titles: titles.length ? titles : [title],
    author: maybe(have.author),
    key: maybe(have.key),
    tempo: Number.isInteger(tempo) && tempo > 0 && tempo < 400 ? tempo : null,
    time: maybe(have.time),
    ccli: /^\d{4,9}$/.test(String(have.ccli)) ? String(have.ccli) : null,
    chartFilename: maybe(have.chartFilename),
    listed: maybe(have.listed),
    notes: note(have.notes, LONGEST_SONG_NOTE),
    ...(have.pairedBy === 'elimination' ? { pairedBy: 'elimination' as const } : {}),
  }
}

/**
 * The charts that came with an emailed setlist, by the name of the file each was: what the Worker read from a PDF says so, and anything
 * else is left out. The chart itself is text that anyone wrote, and is only ever read as ChordPro
 */
export function checkCharts(value: unknown): Map<string, string> {
  const charts = Array.isArray(value) ? value.slice(0, MAX_SONGS) : []
  return new Map(
    charts.flatMap((each): [string, string][] => {
      const { filename, chordpro } = (each ?? {}) as Record<string, unknown>
      const name = text(filename)
      if (!name || typeof chordpro !== 'string' || chordpro.length > MAX_CHART) return []
      return readMarks(chordpro).fromPdf ? [[name, chordpro]] : []
    })
  )
}

/**
 * A setlist read from an email, made safe: every field is checked and cut down. Throws if it isn't one.
 */
export function checkImport(value: unknown): ImportedSetlist {
  const have = value as Record<string, unknown> | null
  if (!have || typeof have !== 'object' || !Array.isArray(have.songs)) {
    throw new Error('That email does not hold a setlist.')
  }
  const songs = have.songs
    .slice(0, MAX_SONGS)
    .map(song)
    .filter(each => each.title)
  const unlisted = (Array.isArray(have.unlisted) ? have.unlisted : [])
    .slice(0, MAX_SONGS)
    .map(song)
    .filter(each => each.title)
  if (!songs.length && !unlisted.length) throw new Error('That email holds no songs.')
  return {
    name: text(have.name),
    date: date(have.date),
    dateWarning: maybe(have.dateWarning),
    sentDate: date(have.sentDate),
    orderFromList: have.orderFromList !== false,
    leader: person(have.leader),
    ...(note(have.note) ? { note: note(have.note) } : {}),
    songs,
    unlisted,
  }
}
