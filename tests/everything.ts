/**
 * One of each thing that is synced, with every field that this version of the app writes: for the tests of what another version does with it
 * (docs/FORWARD_COMPATIBILITY.md). A field that is added to one of these types does not compile until it is given a value here, and then
 * `just released-sync` says whether the published versions of the app keep it when they send the thing back.
 */

import type { SetlistStructure } from '../src/js/chart/setlist-structure.ts'
import type { ChartCue, SectionState } from '../src/js/data-types.ts'
import type { EntryOutside } from '../src/js/field-names.ts'
import type { SongUserPrefs } from '../src/js/library/song-user-prefs.ts'
import type { StoredState } from '../src/js/setlist/local-state.ts'
import type { SongBundle } from '../src/js/sync/library-song-sync.ts'
import type { IN_BODY, IN_EXTRA } from '../src/js/sync/space-data-records.ts'
import type { SpaceSetlist, SpaceSetlistSong, SpaceSong } from '../src/js/sync/space-data-types.ts'

const T = '2026-12-01T10:00:00.000Z'

const cue = (id: string): Required<ChartCue> => ({
  id,
  anchor: {
    kind: 'text',
    label: 'Verse',
    nth: 0,
    line: 0,
    offset: 0,
    before: '',
    after: 'Amaz',
  },
  body: { kind: 'text', text: 'Slowly' },
  createdBy: 'ann',
  modified: T,
})

const structure: Required<SetlistStructure> = { steps: ['a', 'b'], from: 'sheet', edited: false }

const song = (songId: string): Required<SpaceSetlistSong> => ({
  songUuid: `uuid-${songId}`,
  songId,
  title: songId,
  ccli: '42',
  key: 'G',
  tempo: 72,
  notes: '',
  annotations: [cue(`on-${songId}`)],
  extra: { structure } satisfies Record<(typeof IN_EXTRA)[number], unknown>,
})

export const SETLIST: Required<SpaceSetlist> = {
  setlistId: 'sunday',
  date: '2026-12-06',
  time: '10:30',
  type: 'Church Service',
  name: 'Sunday',
  leaderId: null,
  leaderName: 'Ann',
  createdBy: 'ann@example.com',
  createdAt: T,
  body: { note: 'Bring capos', owner: 'Ann', ownerId: 'ann@example.com' } satisfies Record<
    (typeof IN_BODY)[number],
    unknown
  >,
  songs: [song('a'), song('b')],
  version: 3,
  modifiedAt: T,
}

const section: Required<SectionState> = {
  hideMode: 'lyrics',
  isCollapsed: false,
  isHidden: false,
  showsNotSung: true,
}
const state: Required<Omit<StoredState, 'notes'>> = {
  v: 2,
  sections: { 'uuid-a': { 0: section } },
  capos: { 'uuid-a': 2 },
  annotations: { 'uuid-a': [cue('mine')] },
  tuning: 1,
  pitch: 'bb',
  pitches: { 'uuid-a': 'f' },
}
/** (without what is only of a received share, or on this device: `deletedChart`, and what this version does not know) */
const added: Required<
  Omit<EntryOutside, 'deletedChart' | 'spaceDataExtra' | 'unknown' | 'annotations' | 'structure'>
> = {
  order: 2,
  songId: 'z',
  songUuid: 'uuid-z',
  title: 'Z',
  ccli: null,
  key: 'C',
  tempo: 80,
  notes: '',
  local: true,
}
const prefs: Required<SongUserPrefs> = { doubleClick: true, padSetId: 'SET1' }

/** What a person keeps for themselves, of that setlist and its first song */
export const OVERLAYS = {
  settings: { pitch: 'bb', tuning: '1' },
  setlists: { sunday: { state, local: [added] } },
  songs: { 'uuid-a': prefs },
}

/**
 * The fields of a song's bundle that this version keeps and does not write yet, as versions still in use lose them, or say that a song
 * with one was changed by two people. `just released-sync` says
 * when none does: a field is taken off this list in the change that first writes it, and not before
 */
export const NOT_WRITTEN_YET = ['baseMusicxml'] as const satisfies (keyof SongBundle)[]

export const BUNDLE: Required<SongBundle> = {
  format: 1,
  chordpro: '{title: Song}\n[A]Holy',
  musicxml: '<score-partwise>edited</score-partwise>',
  base: '{title: Song}\n[G]Holy',
  editedFrom: 'abc123',
  baseMusicxml: '<score-partwise/>',
}

/** What the library says of that song beside its bundle */
export const DETAILS: Required<SpaceSong> = {
  songUuid: 'song-1',
  songId: 'ccli-1',
  title: 'Song',
  ccli: '1',
  key: 'A',
  licence: '123456',
  isDefault: true,
  variantOf: 'song-0',
  variantLabel: 'Acoustic',
  importSource: 'songselect',
  hasScore: true,
  generator: 4,
  detection: { detector: 1 },
  form: { v: 3, sections: [] },
  contentHash: null,
  version: 1,
  modifiedAt: T,
  deletedAt: null,
}
