/**
 * What a newer app says of a record that the Worker has no column for (docs/FORWARD_COMPATIBILITY.md): the `unknown` column of `setlists` and
 * `library_songs`, a JSON object of the fields by name. Given back beside the rest, as they came.
 */
import { type Unknown, withUnknown } from '../../src/js/sync/unknown-fields.ts'
import { limitedJson } from './http.ts'

/** The most JSON that is kept of it, for a record */
export const MAX_KEPT_BYTES = 32 * 1024

const read = (column: string | null): Unknown => (column === null ? {} : JSON.parse(column))

/** A record with what is kept of it. One that the Worker has a column for since is the column's, unless there is nothing in that yet */
export const withKept = <T extends object>(record: T, column: string | null): T =>
  withUnknown(record, read(column))

/**
 * What was sent beside the fields known, as the column holds it, over what is `there`: null where nothing was, and undefined where it is too
 * large. A field that is taken away is sent as `null`
 */
export function toKeep(sent: Unknown | undefined, there: string | null = null) {
  if (!sent) return null
  return limitedJson({ ...read(there), ...sent }, MAX_KEPT_BYTES) ?? undefined
}
