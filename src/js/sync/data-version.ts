/**
 * What of the data that is synced this version of the app knows (docs/FORWARD_COMPATIBILITY.md, "The data version"): one number for setlists,
 * songs and what a person keeps for themselves, raised by each field that is added to any of them.
 *
 * It says what an app knows, and never what is allowed: nothing is refused, hidden or dropped for it. It is the app's, not a record's: a record
 * that a new app wrote may since have been changed by an old one.
 *
 * - A device reads its setlists again, whole, when the app that reads them has another than the one that did (`SpaceDataStore.state`).
 * - Each call to the Worker says it (`DATA_VERSION_HEADER`), so that a field which is missing from what is sent can be told from one that was
 *   taken out: the sender has to have known of it.
 * - Each span says it (`chordless.data.version`), which is how it is seen when all devices know a field.
 */
export const DATA_VERSION = 1

/**
 * The version that each field came with, by where it is (`setlist.body.colour`, `setlist.songs.*.extra.capo`), but for those from before
 * there were versions: a field that is added raises `DATA_VERSION`, and is listed here with it. `tests/data-version.node.test.ts` fails for one
 * that is not. The Worker puts back those that a sender is too old to know (worker/src/put-back.ts)
 */
export const ADDED_IN: Readonly<Record<string, number>> = {
  // (the apps from before 2026.12.29.2 leave it out)
  'song.baseMusicxml': 1,
}

export const DATA_VERSION_HEADER = 'X-Chordless-Data-Version'

/** The data version of the app that sent a request: 0 for one from before there was one, or that says nothing that can be read */
export function dataVersionOf(headers: Headers): number {
  const version = Number(headers.get(DATA_VERSION_HEADER))
  return Number.isSafeInteger(version) && version > 0 ? version : 0
}
