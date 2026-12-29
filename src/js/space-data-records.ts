/**
 * The shared metadata sent to D1. Projections are explicit: chart text and device state never travel. What a setlist came with that this
 * version of the app does not know is kept with it, and sent back as it came (docs/FORWARD_COMPATIBILITY.md).
 */
import type { Person, Setlist, SetlistEntry, SongIndexRecord } from './data-types.ts'
import { setlistNote } from './setlist-note.ts'
import { readStructure } from './setlist-structure.ts'
import {
  ENTRY_FIELDS,
  SETLIST_FIELDS,
  type SpacePadSet,
  type SpacePerson,
  type SpaceRecordKind,
  type SpaceSetlist,
  type SpaceSetlistSong,
  type SpaceSong,
} from './space-data-types.ts'
import { withLocalSongs } from './sync/setlist-hash.ts'
import { unknownIn, withUnknown } from './unknown-fields.ts'

/** What is read out of a setlist's `body` and an entry's `extra`, where it is of the kind this app reads */
export const IN_BODY = ['owner', 'ownerId', 'note'] as const
export const IN_EXTRA = ['structure'] as const

/**
 * What this version of the app reads of a setlist. A device that read its setlists with another version reads them whole again, once
 * (`SpaceDataStore.state`): what it did not know then is kept beside them, and is not where this version looks for it
 */
export const SETLISTS_READ_AS = [
  ...Object.keys(SETLIST_FIELDS),
  ...Object.keys(ENTRY_FIELDS).map(field => `songs.${field}`),
  ...IN_BODY.map(field => `body.${field}`),
  ...IN_EXTRA.map(field => `extra.${field}`),
].join(' ')

/** What a setlist's body says of a field that is read out of it as text; undefined where it is not text, which stays in the body */
const textIn = (body: Record<string, unknown>, field: (typeof IN_BODY)[number]) =>
  typeof body[field] === 'string' ? body[field] : undefined

/** A setlist's body without what was read out of it, and without the share link of the Drive days */
function restOfBody(body: Record<string, unknown> = {}): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(body).filter(
      ([field, value]) =>
        field !== 'share' &&
        !((IN_BODY as readonly string[]).includes(field) && typeof value === 'string')
    )
  )
}

export type SpaceRecord = SpaceSong | SpaceSetlist | SpacePerson | SpacePadSet
export const SPACE_STORES = {
  song: 'song_index',
  setlist: 'setlists',
  person: 'people',
  'pad-set': 'pad_sets',
} as const
export const recordId = (kind: SpaceRecordKind, record: SpaceRecord): string =>
  (record as unknown as Record<string, unknown>)[
    { song: 'songUuid', setlist: 'setlistId', person: 'personId', 'pad-set': 'padSetId' }[kind]
  ] as string

export function sharedRecord(kind: SpaceRecordKind, value: unknown): SpaceRecord | null {
  if (!value) return null
  if (kind === 'song') {
    const song = value as SongIndexRecord
    return {
      songUuid: song.songUuid,
      songId: song.songId,
      title: song.title,
      ccli: song.ccli,
      key: song.key,
      licence: song.licence,
      isDefault: song.isDefault,
      variantOf: song.variantOf,
      variantLabel: song.variantLabel,
      contentHash: song.contentHash,
      version: song.version ?? 0,
      modifiedAt: song.modifiedAt,
    }
  }
  if (kind === 'setlist') {
    const setlist = value as Setlist
    if (setlist.deletedAt) return null
    const note = setlistNote(setlist)
    const known: SpaceSetlist = {
      setlistId: setlist.id,
      date: setlist.date,
      time: setlist.time,
      type: setlist.type,
      name: setlist.name,
      leaderId: setlist.leaderId || null,
      leaderName: setlist.leaderName ?? null,
      createdBy: setlist.createdBy ?? null,
      createdAt: setlist.createdDate,
      body: {
        ...restOfBody(setlist.spaceDataBody),
        ...(setlist.owner !== undefined ? { owner: setlist.owner } : {}),
        ...(setlist.ownerId !== undefined ? { ownerId: setlist.ownerId } : {}),
        ...(note ? { note } : {}),
      },
      songs: setlist.songs
        .filter(entry => !entry.local)
        .map(entry => {
          const song: SpaceSetlistSong = {
            songUuid: entry.songUuid || entry.songId,
            songId: entry.songId,
            title: entry.title ?? entry.songId,
            ccli: entry.ccli ?? null,
            key: entry.key,
            tempo: entry.tempo,
            notes: entry.notes,
            annotations: entry.annotations ?? [],
            extra: {
              ...entry.spaceDataExtra,
              ...(entry.structure ? { structure: entry.structure } : {}),
            },
          }
          return withUnknown(song, entry.unknown)
        }),
      version: setlist.version ?? 0,
      modifiedAt: setlist.modifiedDate,
    }
    return withUnknown(known, setlist.unknown)
  }
  if (kind === 'person') {
    const person = value as Person
    if (person.deleted) return null
    return {
      personId: person.id,
      name: person.name,
      leaderEligible: person.leaderEligible,
      emails: person.emails,
      teamMember: person.teamMember ?? null,
      mergedInto: person.mergedInto ?? null,
      version: person.version ?? 0,
      modifiedAt: person.modifiedDate,
    }
  }
  const pad = value as SpacePadSet
  return {
    padSetId: pad.padSetId,
    name: pad.name,
    version: pad.version,
    modifiedAt: pad.modifiedAt,
  }
}

/**
 * An entry's `extra` as the device keeps it: its structure (docs/RECONCILE.md, "Structures") read out, and the rest kept as it came.
 * One this app cannot read stays in the rest, so it goes back as it came
 */
function entryExtra(
  extra: Record<string, unknown>
): Pick<SetlistEntry, 'spaceDataExtra' | 'structure'> {
  const structure = readStructure(extra.structure)
  if (!structure) return { spaceDataExtra: extra }
  const { structure: _structure, ...rest } = extra
  return { spaceDataExtra: rest, structure }
}

/** Put server fields on a local record, retaining songs added only for this person. */
export function localRecord(
  kind: SpaceRecordKind,
  record: SpaceRecord,
  previous?: unknown
): unknown {
  if (kind === 'setlist') {
    const setlist = record as SpaceSetlist
    const old = previous as Setlist | undefined
    const songs = setlist.songs.map(
      (song, order): SetlistEntry => ({
        songUuid: song.songUuid,
        songId: song.songId,
        title: song.title,
        ccli: song.ccli,
        key: song.key,
        tempo: song.tempo,
        notes: song.notes,
        ...entryExtra(song.extra),
        annotations:
          song.annotations.length > 0 ||
          old?.songs.find(entry => !entry.local && entry.songId === song.songId)?.annotations !==
            undefined
            ? (song.annotations as SetlistEntry['annotations'])
            : undefined,
        unknown: unknownIn(song, ENTRY_FIELDS),
        order,
      })
    )
    return {
      ...old,
      spaceDataBody: setlist.body,
      id: setlist.setlistId,
      date: setlist.date,
      time: setlist.time,
      type: setlist.type,
      name: setlist.name,
      leaderId: setlist.leaderId,
      leaderName: setlist.leaderName ?? null,
      createdBy: setlist.createdBy ?? undefined,
      createdDate: setlist.createdAt,
      modifiedDate: setlist.modifiedAt,
      version: setlist.version,
      songs: withLocalSongs(songs, old?.songs),
      deletedAt: null,
      owner: textIn(setlist.body, 'owner'),
      ownerId: textIn(setlist.body, 'ownerId'),
      note: textIn(setlist.body, 'note'),
      unknown: unknownIn(setlist, SETLIST_FIELDS),
    }
  }
  if (kind === 'person') {
    const person = record as SpacePerson
    return {
      ...(previous as Person),
      id: person.personId,
      name: person.name,
      leaderEligible: person.leaderEligible,
      emails: person.emails,
      teamMember: person.teamMember ?? undefined,
      mergedInto: person.mergedInto ?? undefined,
      modifiedDate: person.modifiedAt,
      version: person.version,
      deleted: false,
    }
  }
  return { ...record }
}

/** Ignore transport bookkeeping when deciding whether an edit changed shared content. */
export function sameContent(a: unknown, b: unknown): boolean {
  const clean = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(clean)
    if (value && typeof value === 'object')
      return Object.fromEntries(
        Object.entries(value)
          .filter(
            ([key, value]) => key !== 'version' && key !== 'modifiedAt' && value !== undefined
          )
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([key, value]) => [key, clean(value)])
      )
    return value
  }
  return JSON.stringify(clean(a)) === JSON.stringify(clean(b))
}
