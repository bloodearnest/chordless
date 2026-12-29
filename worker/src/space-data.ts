/**
 * The rules a setlist record is checked by before it is written (the church routes' team-setlists.ts and the Personal
 * space's personal-setlists.ts): a record that is not one is refused with what is wrong. Nothing here is song content:
 * no chart, lyrics or chords (CLAUDE.md, "Churches, spaces and copyright").
 */
import { isAnnotation } from '../../src/js/annotations/validate.ts'
import {
  ENTRY_FIELDS,
  SETLIST_FIELDS,
  type SpaceSetlist,
  type SpaceSetlistSong,
} from '../../src/js/sync/space-data-types.ts'
import { unknownIn, withUnknown } from '../../src/js/sync/unknown-fields.ts'
import { isRecord, limitedJson } from './http.ts'
import { MAX_KEPT_BYTES, toKeep } from './kept-fields.ts'

/** The most songs one setlist holds, and the most annotations one song of it */
const MAX_SONGS = 300
const MAX_ANNOTATIONS = 100
/** The most JSON a record may carry in a free-form field */
const MAX_JSON_BYTES = 64 * 1024

const ID = /^[A-Za-z0-9_-]{1,64}$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

// ---------------------------------------------------------------------------------------------------------
// Validation: a record that is not one is refused, with what is wrong

export class Invalid extends Error {}

function text(
  value: unknown,
  what: string,
  max: number,
  options: { empty?: boolean; multiline?: boolean } = {}
): string {
  // (a line break and a tab are text where it is free text; nothing else that does not print is)
  const control = options.multiline ? /[^\P{Cc}\n\r\t]/u : /\p{Cc}/u
  if (typeof value !== 'string' || value.length > max || control.test(value)) {
    throw new Invalid(
      `${what} must be text of up to ${max} characters${options.multiline ? '' : ', on one line'}`
    )
  }
  if (!options.empty && value.trim() === '') throw new Invalid(`${what} cannot be empty`)
  return value
}

function textOrNull(value: unknown, what: string, max: number): string | null {
  return value === null || value === undefined ? null : text(value, what, max, { empty: true })
}

/** A leader named in words: trimmed, and null for none */
function leaderName(value: unknown): string | null {
  const name = textOrNull(value, 'leaderName', 200)?.trim()
  return name ? name : null
}

function id(value: unknown, what: string): string {
  if (typeof value !== 'string' || !ID.test(value)) throw new Invalid(`${what} is not an id`)
  return value
}

function idOrNull(value: unknown, what: string): string | null {
  return value === null || value === undefined ? null : id(value, what)
}

function object(value: unknown, what: string): Record<string, unknown> {
  if (!isRecord(value) || limitedJson(value, MAX_JSON_BYTES) === null) {
    throw new Invalid(`${what} must be an object of at most ${MAX_JSON_BYTES} bytes of UTF-8 JSON`)
  }
  return value
}

function list(value: unknown, what: string, max: number): unknown[] {
  if (!Array.isArray(value) || value.length > max || limitedJson(value, MAX_JSON_BYTES) === null) {
    throw new Invalid(
      `${what} must be a list of at most ${max} items and ${MAX_JSON_BYTES} bytes of UTF-8 JSON`
    )
  }
  return value
}

/**
 * The annotations on a song that everyone sees, by the app's own rule of what one is. One of a kind that is not known here is kept as it is: a newer
 * version made it, and refusing it would stop every other change to the setlist (decided 2026-12-27, docs/ANNOTATIONS.md). A broken one is refused,
 * with the way out in words, as the app that sent it cannot show it to be taken away. A drawing is only ever the person's own
 */
function sharedAnnotations(value: unknown, title: string): unknown[] {
  const annotations = list(value, 'annotations', MAX_ANNOTATIONS)
  for (const each of annotations) {
    if (!isAnnotation(each))
      throw new Invalid(
        `An annotation on “${title}” is broken: take the song out of the setlist and add it again`
      )
    if (each.body.kind === 'ink')
      throw new Invalid(`A drawing on “${title}” cannot be shared: only typed annotations can`)
  }
  return annotations
}

/** (a field that this Worker does not know, of a newer app's, is kept with the rest: the songs are one JSON document) */
function parseSetlistSong(value: unknown): SpaceSetlistSong {
  if (!isRecord(value)) throw new Invalid('A song of a setlist must be an object')
  const { tempo } = value
  if (
    tempo !== null &&
    tempo !== undefined &&
    (!Number.isInteger(tempo) || (tempo as number) < 0 || (tempo as number) > 1000)
  ) {
    throw new Invalid('tempo must be a whole number of beats a minute, or none')
  }
  const title = text(value.title, 'title', 300)
  const song: SpaceSetlistSong = {
    songUuid: id(value.songUuid, 'songUuid'),
    songId: text(value.songId, 'songId', 300),
    title,
    ccli: textOrNull(value.ccli, 'ccli', 40),
    key: textOrNull(value.key, 'key', 20),
    tempo: (tempo ?? null) as number | null,
    notes:
      value.notes === undefined
        ? ''
        : text(value.notes, 'notes', 4000, { empty: true, multiline: true }),
    annotations: value.annotations === undefined ? [] : sharedAnnotations(value.annotations, title),
    extra: value.extra === undefined ? {} : object(value.extra, 'extra'),
  }
  return withUnknown(song, unknownIn(value, ENTRY_FIELDS))
}

/** @param record What was sent. What is beside the fields known here is `keptOf`'s */
export function parseSetlist(
  record: unknown,
  setlistId: string
): Omit<SpaceSetlist, 'version' | 'modifiedAt'> {
  if (!isRecord(record) || id(record.setlistId, 'setlistId') !== setlistId) {
    throw new Invalid('The record is not this setlist')
  }
  if (typeof record.date !== 'string' || !DATE.test(record.date))
    throw new Invalid('date must be YYYY-MM-DD')
  return {
    setlistId,
    date: record.date,
    time: text(record.time, 'time', 8, { empty: true }),
    type: text(record.type, 'type', 200, { empty: true }),
    name: text(record.name, 'name', 200, { empty: true }),
    leaderId: idOrNull(record.leaderId, 'leaderId'),
    leaderName: leaderName(record.leaderName),
    createdBy: textOrNull(record.createdBy, 'createdBy', 254)?.toLowerCase() ?? null,
    createdAt: text(record.createdAt, 'createdAt', 40),
    body: record.body === undefined ? {} : object(record.body, 'body'),
    songs: list(record.songs, 'songs', MAX_SONGS).map(parseSetlistSong),
  }
}

/**
 * What was sent of a setlist beside the fields known here, for its `unknown` column (kept-fields.ts). Null where nothing was, which leaves the
 * column as it is: an app that keeps what it does not know sends all of it, and one that does not sends none
 */
export function keptOf(record: unknown): string | null {
  const kept = toKeep(unknownIn(record as object, SETLIST_FIELDS))
  if (kept === undefined)
    throw new Invalid(`What a newer app says of a setlist must be at most ${MAX_KEPT_BYTES} bytes`)
  return kept
}
