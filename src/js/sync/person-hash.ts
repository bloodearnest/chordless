import type { Person } from '../data-types.ts'

/**
 * What a person keeps of its file in storage, and whether it has changes that are not there.
 * Pure functions, with no other imports, so the database can use them too (as setlist-hash.ts).
 */

/** What a person keeps of its file: the link, and what was last synced with it */
export const PERSON_SYNC_FIELDS = [
  'fileRef',
  'fileModified',
  'fileRev',
  'lastSyncedAt',
  'syncedContentHash',
] as const

type SyncField = (typeof PERSON_SYNC_FIELDS)[number]

/** A person without this device's sync state: what is stored in the space's file */
export function personContent(person: Person): Omit<Person, SyncField> {
  const content: Partial<Person> = { ...person }
  for (const field of PERSON_SYNC_FIELDS) delete (content as Record<string, unknown>)[field]
  return content as Omit<Person, SyncField>
}
