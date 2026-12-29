/**
 * What a record has that this version of the app does not know (docs/FORWARD_COMPATIBILITY.md). A record that is made again from the fields
 * known here, and sent, would take the others from everyone who has it. So they are kept beside it as they came (`unknownIn`) and put back
 * when it is sent (`withUnknown`).
 *
 * The fields known are listed as an object with one for each field of the type (`satisfies Record<keyof T, true>`), so that one added to the
 * type does not compile until it is listed.
 */
export type Unknown = Record<string, unknown>

/** What `record` has beside the fields known; undefined where that is nothing */
export function unknownIn(record: object, known: Record<string, true>): Unknown | undefined {
  const fields = Object.entries(record).filter(([field]) => !Object.hasOwn(known, field))
  return fields.length ? Object.fromEntries(fields) : undefined
}

/**
 * A record as it is sent: what is known of it, and then the rest, as it came. A field that was kept while it was not known, and is known since
 * an update, is not empty because nothing was read into it yet: it is sent as it was kept, until the record is read again
 */
export function withUnknown<T extends object>(record: T, unknown: Unknown | undefined): T {
  const fields = Object.entries(unknown ?? {}).filter(
    ([field]) => ((record as Unknown)[field] ?? null) === null
  )
  return fields.length ? { ...record, ...Object.fromEntries(fields) } : record
}
