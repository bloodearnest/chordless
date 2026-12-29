/**
 * The shapes of the data Chordless parses and stores. docs/DATA_MODEL.md describes them in
 * prose; these are what the code checks against. Types only: nothing here exists at runtime.
 */

import type { PartOfSheet } from './chart/section-place.ts'
import type { SetlistStructure } from './chart/setlist-structure.ts'
import type { TeamRole } from './spaces/team-roles.ts'
import type { SpaceOp, SpaceSong } from './sync/space-data-types.ts'

// ==================== A parsed chart (ChordProParser) ====================

/** The lyrics under (or after) one chord */
export interface ChartSegment {
  chord: string
  lyrics: string
  /** Set by transposeSong */
  transposed?: boolean
  valid?: boolean
}

export interface ChartLine {
  segments: ChartSegment[]
}

export interface ChartSection {
  type: 'section'
  label: string | null
  /** Text after the label's directive on the same line: `{comment: Chorus} (first time a cappella)` */
  note?: string
  /**
   * The key the section is in, where a `{keychange}` (before it, on its label's line or just after it) has moved the song
   * from its own key: its chords are in it. `transposeSong` moves it with them
   */
  key?: string
  /**
   * It has words, but the song has none in this part: a singer's own, in an instrumental of the recording a lead sheet was written
   * from (`{x_chordless_chords_only}`). Shown as its chords until a person asks for the words
   */
  chordsOnly?: true
  /**
   * The number what a person chose for it is kept under, where that is not its place in the chart: a chart made from a lead sheet
   * goes by the sheet's order (`section-place.ts`)
   */
  place?: number
  /** The part of the lead sheet it was made from, in a chart that was made from one (`{x_chordless_part}`): its bars are that part's */
  part?: PartOfSheet
  lines: ChartLine[]
}

/**
 * The {directive: value} lines of a chart, and the CCLI trailer. A tempo is the chart's text,
 * or a number once a setlist has put its own tempo there (see buildRuntimeSongs).
 */
export interface ChartMetadata {
  title?: string
  /** Who wrote it: every `{artist:}` line's, but who arranged it (credits.ts) */
  artist?: string
  /** Who arranged it: `{arranger:}`, or SongSelect's `{artist: Arranged by …}` */
  arranger?: string
  author?: string
  key?: string
  tempo?: string | number
  time?: string
  copyright?: string
  ccli?: string
  ccliSongNumber?: string
  ccliTrailer?: string
  [directive: string]: string | number | undefined
}

export interface ParsedChart {
  metadata: ChartMetadata
  sections: ChartSection[]
}

// ==================== How a section is shown ====================

/**
 * What a section hides: nothing, its chords (lyrics only) or its lyrics (chords only); or the
 * whole section is collapsed or hidden. 'melody' shows an instrumental section as a line of music in
 * place of its chords (docs/LEAD_SHEETS.md, "In the chart"); only a section with notes in the lead sheet has it.
 */
export type HideMode = 'none' | 'chords' | 'lyrics' | 'melody' | 'collapse' | 'hide'

export interface SectionState {
  hideMode: HideMode
  isCollapsed: boolean
  isHidden: boolean
  /** The person has shown a section the leader's structure does not sing, which is hidden otherwise (docs/RECONCILE.md) */
  showsNotSung?: boolean
}

// ==================== Stored records ====================

/** A tempo as an import or an older record may give it: a number of BPM, or a chart's text */
export type TempoInput = number | string | null | undefined

/** What changed in both places: the chart, the details (the key, the title and the like), or a song this device never agreed on with the library */
export type LibraryClashKind = 'chart' | 'details' | 'unsynced'

export interface LibraryClash {
  kind: LibraryClashKind
  /** The library's version of the song when the clash was found: a choice is made over a version the person was shown */
  version: number
  /** When it was first found (ISO time) */
  found: string
}

/** A song variant: the 'songs' store (metadata only; the chart is in the chordpro store) */
export interface SongRecord {
  deletedAt?: string | null
  /** A local delete or restore that has yet to be acknowledged by the library. */
  deletionChange?: string

  /** D1 revision; absent/null until the record has synced with D1 */
  version?: number | null
  /** The CCLI licence the chart was imported under, when known */
  licence?: string | null
  uuid: string
  /** The deterministic id: ccli-<number>, or title-<normalised title> */
  id: string
  variantOf: string | null
  isDefault: boolean
  variantLabel: string
  chordproFileId: string

  ccliNumber: string | null
  title: string
  titleNormalized: string
  author: string | null
  copyright: string | null
  key: string | null
  originalKey: string | null
  tempo: number | null
  originalTempo: number | null
  time: string | null

  importDate: string
  importUser: string | null
  importSource: string
  sourceUrl: string | null
  modifiedDate: string
  /**
   * When it was added to its library and by whom, as the library says: absent where it does not know. `importDate` is not that on a
   * device that downloaded the song: there it is when the library's copy last changed (see createdOf, song-source.ts)
   */
  created?: { at: string | null; by: string | null }

  /** SHA-256 of the last ChordPro + MusicXML bundle this device received from its library. */
  libraryHash?: string | null
  /** SHA-256 of the last shared metadata this device received from its library. */
  libraryMetadataHash?: string | null
  /**
   * The hashes of what this device has uploaded to its library with no answer (the last few, newest first). A write the library
   * applied whose answer was lost looks, at the next compare, like another device's edit, and a conflict that does not clear;
   * knowing what was sent lets the device see that what the library holds is its own. Dropped when an answer is known.
   */
  libraryAttempts?: { hash: string; metadata: string }[]
  /**
   * The song was changed here and in the library since they last agreed, and the sync cannot merge the two: this device's copy is
   * kept, and the person chooses which to use (docs/SONG_CLASH.md). Cleared when the song is resolved, or is found not to clash.
   */
  libraryClash?: LibraryClash
  /**
   * When something about the song other than its chart changed (its source, say), for sync to send:
   * a change since the last sync is a local change. Not kept from the server.
   */
  metadataChangedAt?: string | null
  contentHash: string
  /**
   * The version of the generator that made this chart's ChordPro from a lead sheet; absent for a chart a person made or imported
   * (docs/DERIVED_CHARTS.md). With `importSource` and `detection`, kept by the library with the song
   */
  generator?: number | null
  /** What the difference detector found between this chart and the one made from its lead sheet, as the library keeps it */
  detection?: Record<string, unknown> | null
  /**
   * The song's form, as the library keeps it with the song (docs/RECONCILE.md, "Storage and sync"): its sections, which parts of the
   * chart and the lead sheet each is, and the order sung. Absent where it has not been worked out
   */
  form?: Record<string, unknown> | null
}

/**
 * The melody of a song (docs/LEAD_SHEETS.md): the notes of its lead sheet, kept beside its chart. One a
 * song (a variant has its own), keyed by the song's uuid. It is the
 * MusicXML text, parsed when it is wanted (`readMusicXml`), as that is a few milliseconds and a stored parse
 * would go stale as the reader improves. It syncs with the chart, as one bundle (library-song-sync.ts).
 */
export interface ScoreRecord {
  /** The uuid of the song it belongs to */
  uuid: string
  /** The MusicXML score */
  xml: string
  /** The score before the edit that `xml` is: only where it was edited, so that it can be given back (as `ChordProRecord.base`) */
  base?: string
  /** The key the melody is written in, as the chart names it (the sheet has a key signature, not a name) */
  key: string | null
  createdDate: string
  modifiedDate: string
  /** Hash of `xml`: it differs from `syncedContentHash` when it changed here */
  contentHash: string
}

/** A song as it is passed to be saved: tempos may still be a chart's text */
export type SongInput = Omit<SongRecord, 'tempo' | 'originalTempo'> & {
  tempo: TempoInput
  originalTempo: TempoInput
}

/** A database a song can come from other than the space's: shared setlists, or another space */
export interface SongSource {
  dbId: string
  label: string
}

/** A song with its chart parsed (see getSongWithContent) */
export type LoadedSong = Pick<SongRecord, 'id' | 'uuid'> &
  Partial<SongRecord> & {
    parsed: ParsedChart
    artist?: string | null
  }

/** The 'chordpro' store: a chart's text */
export interface ChordProRecord {
  id: string
  content: string
  contentHash: string
  createdDate?: string
  modifiedDate?: string
  /** When it was last edited: a time in ms (from sync) or an ISO string */
  lastModified?: number | string
  /**
   * The text before the edit that `content` is, and the hash of it then: present only on an edited chart, so that it can be
   * given back (docs/DERIVED_CHARTS.md, "Editing"). Synced in the song's bundle
   */
  base?: string
  editedFrom?: string
  /**
   * What the song's bundle in the library has that this version of the app does not know: kept, and sent again as it came. Without them the
   * song would look changed here, and be sent with them gone (docs/CENTRAL_STORAGE.md)
   */
  unknown?: Record<string, unknown>
}

/** What an edited chart keeps of the text before the edit: both, or neither */
export type ChartEdit = Required<Pick<ChordProRecord, 'base' | 'editedFrom'>>

// ==================== Annotations on a chart (docs/ANNOTATIONS.md) ====================

/**
 * Where on a song an annotation sits: its structure, never a pixel and never a chord, so it survives
 * transposing, hidden chords, other screen sizes, and (found again by the text around it, see
 * annotations/anchor.ts) a chart that is edited
 */
export type AnnotationAnchor =
  | { kind: 'song' }
  /**
   * A section's title: `nth` counts the sections with the same label, from 0. `sectionHead` is the
   * section's first line of lyrics, to find it again if it is renamed or moved
   */
  | { kind: 'section'; label: string | null; nth: number; sectionHead?: string }
  /**
   * A line of a section. (`offset` is how far into its lyrics the word is that it was made on, before 2026-12-28, when an annotation could be on a
   * word: 0 since then, and it is drawn on its line whatever it is.) `before` and `after` are the text either side of that. So that the place can be found again after the chart is edited (it is fixed in place
   * and the fix arrives by sync, on devices that never saw the old text), it also keeps a snapshot:
   * the whole line (`lineText`), the lines just above and below it, which of several identical lines
   * it is (`occ`, from 0) and the section's first line. All of those are cut short, and optional
   * (an anchor made before they were kept has none, and gets them when it is found)
   */
  | {
      kind: 'text'
      label: string | null
      nth: number
      line: number
      offset: number
      before: string
      after: string
      lineText?: string
      prevLine?: string
      nextLine?: string
      occ?: number
      sectionHead?: string
    }
  /**
   * A bar of a section, in the grid of bars: `bar` counts the bars of the lead sheet from the first of the section's part of it (a pickup, before
   * it, is -1), so that chords that are changed, or bars written out before it, do not move it
   */
  | { kind: 'bar'; label: string | null; nth: number; bar: number; sectionHead?: string }

/** Typed text, or (not built yet) a drawing, which is private to one musician and never synced or shared */
export type AnnotationBody =
  { kind: 'text'; text: string } | { kind: 'ink'; strokes: number[][]; w: number; h: number }

export interface ChartAnnotation {
  id: string
  anchor: AnnotationAnchor
  body: AnnotationBody
  /** The person (an id in `people`) who made a shared annotation */
  createdBy?: string
  /** ISO time of the last change */
  modified: string
}

/** An annotation as it is drawn: its text, and whether it is shared with the team (else private, drawn in pencil) */
export interface ShownAnnotation {
  id: string
  text: string
  shared: boolean
}

/** An annotation that can travel with a setlist: text only */
export type SharedChartAnnotation = ChartAnnotation & { body: { kind: 'text'; text: string } }

/** A song in a setlist: a reference, with this setlist's key and tempo for it */
export interface SetlistEntry {
  /** On a received share, where the library record is not on the device. */
  deletedChart?: boolean
  /** Unrecognised D1 metadata retained for newer clients. Never populated from a chart. */
  spaceDataExtra?: Record<string, unknown>
  /** Fields of the entry itself that this version of the app does not know: sent back as they came (docs/FORWARD_COMPATIBILITY.md) */
  unknown?: Record<string, unknown>
  /** Kept even when this device has no chart */
  title?: string
  ccli?: string | null
  order: number
  songId: string
  songUuid: string
  /**
   * The key it is played in here. The library's is copied when the song is added (`appendSong`), so a change to that changes no setlist
   * there is. Null in an entry from before that was so everywhere, and for a song that had no key: the library's is shown
   */
  key: string | null
  /** The tempo it is played at here, copied and null as the key is */
  tempo: number | null
  notes: string
  /** Annotations on the chart that everyone with the setlist sees (docs/ANNOTATIONS.md) */
  annotations?: SharedChartAnnotation[]
  /**
   * The order the song is sung in, in this setlist: a copy of one of the song's structures in the library, which the setlist's
   * author may edit (docs/RECONCILE.md, "Structures"). None in a setlist from before them: the library's default is used
   */
  structure?: SetlistStructure
  /**
   * Added for this device by someone who does not control the setlist (docs/PERSONAL_LAYER.md): in the
   * local copy only, never on the server, in a share, or in an export
   */
  local?: true
}

/** What a device keeps about a share link it opened, with the setlist it received */
export interface ReceivedShare {
  fileId: string
  /** From the link's #: kept so the link works again without it */
  key: string
  /** The worker's ETag for the file last downloaded, to ask whether it changed */
  etag: string
  /** YYYY-MM-DD */
  expires: string
  /** When a link on Chordless (`sh_…`, no key) stops working, to the second: known offline, so the copy goes when it passes */
  expiresAt?: string
  /** The sharer's setlist id: this setlist, if the user later joins its space */
  setlistId?: string
  /** The leader's name as the sharer sent it: the receiver has no people list to find them in */
  leaderName?: string
}

export interface Setlist {
  /** In a church's library, the team the setlist belongs to (docs/DEVICE_LIBRARIES.md); none in a Personal one */
  teamId?: string
  /** Unrecognised shared metadata retained across a round trip. */
  spaceDataBody?: Record<string, unknown>
  /** Fields of the setlist itself that this version of the app does not know: sent back as they came (docs/FORWARD_COMPATIBILITY.md) */
  unknown?: Record<string, unknown>
  version?: number | null
  id: string
  /** YYYY-MM-DD */
  date: string
  /** HH:MM */
  time: string
  type: string
  name: string
  /** The leader: a person of the space (docs/IDENTITIES.md); none if empty */
  leaderId?: string | null
  /** A Personal space on the server names its leader in words (the person of the space it was, when it moved); never beside `leaderId` */
  leaderName?: string | null
  /** Before leaders were people: the leader's name and Google account email. Read once, by the upgrade */
  owner?: string
  ownerId?: string
  /**
   * Who made the setlist in Chordless (their Google account email), where known. It is not the
   * leader: an imported setlist's leader is the one named in the email, and this is whoever
   * imported it. Kept so that a setlist can be traced to its maker; nothing decides by it yet.
   */
  createdBy?: string
  /** The leader's note on the whole setlist, for everyone who has it: read with `setlistNote`. '' once taken off */
  note?: string
  songs: SetlistEntry[]
  /** Only on the copy of a setlist received by link (see share-receiver.ts) */
  received?: ReceivedShare
  createdDate: string
  modifiedDate: string

  deletedAt?: string | null
}

/** The 'setlist_local' store: this device's state for a setlist (never synced) */
export interface SetlistLocalState {
  setlistId: string
  padsEnabled: boolean
  padSound: string | null
  clickEnabled: boolean
  sectionVisibility: Record<string, unknown>
  lastUsedDate: string
}

// ==================== Spaces ====================

/** A person the space is shared with (cached at each sync) */
export interface SpaceMember {
  email: string
  /** Every address the team knows this person by, `email` first: where they are one person, not a login */
  emails?: string[]
  name?: string
  role?: string
}

/**
 * A space that is shared as a team space, as this device knows it. The id is the one the Worker
 * issued. Its `rootRef` is this id.
 */
export interface TeamLink {
  id: string
  role: TeamRole
  /** The church it is a team of. None on a device that has one from before teams were churches': it is kept there, and does not sync */
  churchId?: string
  /** The church's name, as the Worker last said it: the library names a church's songs for it */
  churchName?: string
  followed?: boolean
}

/** The 'spaces' store: a space's identity */
export interface Space {
  id: string
  name: string
  createdDate: string
  modifiedDate: string
  members?: SpaceMember[]
  /** When `members` was last read from storage (ISO time): an incremental sync reads it again when it is old */
  membersRefreshedAt?: string
  /** The user can only read the space: sync doesn't push, and nothing syncable is edited */
  readOnly?: boolean
  /** Set once the space is shared with a team */
  team?: TeamLink
  /**
   * Set once a Personal space has moved to Chordless's server (docs/CENTRAL_STORAGE.md): its personal library, and
   * when. It syncs there from then on and never with Drive again
   */
  server?: { libraryId: string; movedAt: string }
  /**
   * The church's CCLI licence number, for records (docs/CCLI.md). Optional and
   * never checked: nothing is blocked for lack of it. Kept on this device only for now.
   */
  ccliLicence?: string
  /**
   * The colour (`#rrggbb`) the space's setlists are tagged with on the home page; none takes the next of the palette. A church
   * team's is the one an admin chose, as the Worker last said it (`teams.colour`); it is read-only here.
   */
  colour?: string
}

/**
 * A person of a space, who can lead setlists (docs/IDENTITIES.md). Each space has its own list;
 * the same human in two spaces is two records.
 */
export interface Person {
  version?: number | null
  /** A uuid, never changed */
  id: string
  name: string
  /** Church members without a leader role may remain visible in old setlists. */
  leaderEligible?: boolean
  /** Lower-cased Google accounts and other addresses the person writes from */
  emails: string[]
  /** In a team space, who they are there (`provider:sub`) */
  teamMember?: string
  /** Set when merged into another person: the record stays so an id not yet replaced still resolves */
  mergedInto?: string
  /** Set when the person was deleted: the record stays, or another device's copy would bring them back */
  deleted?: boolean
  modifiedDate: string
}

/** Where a version comes from, as the list says it (version-views.ts) */
export type Badge = 'songselect' | 'matches' | 'based-on'

/**
 * A song as getSongWithContent gives it: the stored record's identity and import details,
 * what its chart says, and the chart's text and parsed form.
 */
export interface SongWithContent {
  deletedAt?: string | null
  /** Changed here and in the library, and waiting for a choice (docs/SONG_CLASH.md) */
  libraryClash?: LibraryClash
  /** The index is known, but this device has no chart yet. */
  missing?: boolean
  /** The song's form, as the library keeps it with the song (docs/RECONCILE.md): its sections and structures. Absent where it has none */
  form?: Record<string, unknown> | null
  uuid: string
  id: string
  variantOf: string | null
  isDefault: boolean
  variantLabel: string
  ccliNumber: string | null
  titleNormalized: string
  importDate: string
  importUser: string | null
  importSource: string
  /** Who added it and when, and whether it has been in step with a library: see createdOf (song-source.ts) */
  created?: SongRecord['created']
  libraryHash?: string | null
  modifiedDate: string
  title: string
  artist: string | null | undefined
  /** Who arranged it, as its chart says (credits.ts) */
  arranger?: string | null
  author: string | null
  /** The record's key and tempo: what the library saved, and what the song was imported with */
  key: string | null
  originalKey: string | null
  tempo: number | null
  originalTempo: number | null
  /** For the UI: what the chart says, else what the record says */
  metadata: {
    key: string | null | undefined
    tempo: string | number | null
    timeSignature: string | null
    /** The chart's {copyright}, else the record's */
    copyright?: string
    /** From the chart's CCLI lines: the {ccli} directive, and the CCLI Song # trailer */
    ccli?: string
    ccliSongNumber?: string
    ccliTrailer?: string
  }
  chordpro: string
  chordproFileId: string
  parsed: ParsedChart
  /** What the difference detector found between this chart and its lead sheet, where it has been checked (docs/DERIVED_CHARTS.md) */
  detection?: Record<string, unknown> | null
  /** Set when the song is from another database than the space's (see other-songs.ts) */
  source?: SongSource
  /** The space a song of the library is in (not set on a song of "Shared with me") */
  spaceId?: string
  /** That space's name, set where the device has more than one */
  spaceName?: string
  /**
   * For an entry that stands for a song and not for one version of it (song-choice.ts): the versions it lists, those behind them (a chart
   * whose lead sheet says the same), and the uuids of those a search found, where it did not find them all
   */
  versions?: { listed: SongWithContent[]; behind: SongWithContent[]; found: string[] }
  /** For such an entry: where the version it shows is from, if that is SongSelect, or something made from what is */
  badge?: Badge | null
  /** For such an entry, found by a search: the version that matched best */
  foundIn?: SongWithContent
  /** Set by getLibrarySongs when asked: the last setlist the song was played in */
  lastUsageInfo?: { date: string; leader: string; key: string | null }
  /**
   * Set by getLibrarySongs when asked: the date of the last setlist this version was used in, up to today, or else of the next one it
   * is in; null where it is in none
   */
  lastUsed?: string | null
}

/** The space's song index, independent of whether this device has the chart. */
export type SongIndexRecord = Omit<SpaceSong, 'version'> & { version: number | null }

/** A queued D1 edit. The base is retained for the three-way merge on a conflict. */
export interface SpaceOutboxRecord {
  /** Monotonic ULID, so replay follows the order edits were made */
  id: string
  change: SpaceOp
  base: unknown
  /** A setlist's team, when the edit was moved into a church's library (a deleted setlist has no record to say) */
  teamId?: string
  /** A permanent refusal stays local and protects the record from snapshot replacement. */
  refusal?: { status: string; reason: string }
  /**
   * The records sent for this edit, and for the edits it replaced, with no answer known (the last few, newest first). A write the
   * server applied whose answer was lost looks, on the next conflict, like another device's edit, and an edit made since that
   * undoes it would be lost; knowing what was sent lets the device see that the server's record is its own.
   */
  attempts?: unknown[]
}
