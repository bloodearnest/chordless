/**
 * What a variant of a song is called (docs/SONG_VERSIONS.md, "What people see"). Most have no name: where one is from, and whether it is a lead
 * sheet or a ChordPro, is said beside it and is not its name. Pure: `namesOf` (song-versions.ts) reads what it needs.
 */
import type { SongRecord } from './data-types.ts'
import { LEAD_SHEET_SOURCE, songSource } from './song-source.ts'
import { t } from './text.ts'

/** What is stored for a variant that nobody has named */
export const UNNAMED = 'Original'

/** Stored too for one made from a lead sheet, until 2026-12-26: nobody gave it */
const NO_NAMES = ['', UNNAMED, 'SongSelect Leadsheet']

/** The name a person gave a variant: empty for one that has none */
export function givenName(song: { variantLabel?: string | null }): string {
  const label = song.variantLabel?.trim() ?? ''
  return NO_NAMES.includes(label) ? '' : label
}

/** Whether a variant was made from a lead sheet, or is a ChordPro alone */
export const kindOf = ({ importSource }: { importSource?: string | null }): string =>
  songSource(importSource) === LEAD_SHEET_SOURCE
    ? t('variant-kind-lead-sheet')
    : t('variant-kind-chordpro')

export type Named = Pick<
  SongRecord,
  'isDefault' | 'variantLabel' | 'importSource' | 'ccliNumber' | 'deletedAt'
> & { arranger?: string | null }

const isTheDefault = (song: Named): boolean => song.isDefault && !song.deletedAt

/** What tells a variant from the song's default, where nobody has named it: who arranged it, its CCLI number, or what kind it is */
function toldBy(song: Named, all: Named[]): string {
  const given = givenName(song)
  if (given) return given
  if (isTheDefault(song)) return t('versions-default')
  const main = all.find(isTheDefault)
  if (song.arranger && song.arranger !== main?.arranger)
    return t('variant-arranged-by', { name: song.arranger })
  if (song.ccliNumber && song.ccliNumber !== main?.ccliNumber)
    return t('variant-ccli', { number: song.ccliNumber })
  return kindOf(song)
}

/** What to call a variant where there is only a word or two for it (a button, a list to choose from): never empty. Two that would be called the same say their kind */
export function nameOf(song: Named, all: Named[]): string {
  const name = toldBy(song, all)
  const isShared = all.filter(each => toldBy(each, all) === name).length > 1
  return isShared && name !== kindOf(song)
    ? t('variant-with-kind', { name, kind: kindOf(song) })
    : name
}

/** The same in a sentence: “Arr. Chris Tomlin”, or the default */
export const saidOf = (song: Named, all: Named[]): string =>
  isTheDefault(song) && !givenName(song)
    ? t('variant-said-default')
    : t('variant-said', { name: nameOf(song, all) })
