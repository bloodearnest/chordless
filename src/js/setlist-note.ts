import type { Setlist } from './data-types.ts'

/** The most a setlist's note can be: a few paragraphs, not a document */
export const LONGEST_SETLIST_NOTE = 2000

/**
 * The leader's note on a whole setlist, for everyone who has it; '' for none. A copy that an older version of the app kept has
 * the note only among the metadata it did not know (`spaceDataBody`), until it is next read from the server.
 */
export function setlistNote(setlist: Pick<Setlist, 'note' | 'spaceDataBody'>): string {
  const note = setlist.note ?? setlist.spaceDataBody?.note
  return typeof note === 'string' ? note.trim() : ''
}
