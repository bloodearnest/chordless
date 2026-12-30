/** What a download from a library writes where the library does not say where the song came from */
export const FROM_LIBRARY = 'central-library'

/** Ways a song gets from one place to another, which some code records (or once did) as its source */
const WAYS_OF_ARRIVING = new Set(['drive', 'copy', 'import', FROM_LIBRARY])

/** The origin to keep for a song whose source is recorded as this: empty where it only says how it arrived */
export function songSource(recorded: string | null | undefined): string {
  return recorded && !WAYS_OF_ARRIVING.has(recorded) ? recorded : ''
}
