/**
 * What was called something else until January 2027, in what was stored by then: a song's version was its "variant", and a cue an "annotation"
 * (docs/DATA_MODEL.md, "Names"). Nothing is written by those names. They are read here and nowhere else, out of a file someone kept, what the
 * Cloudflare D1 database still has of before, and this device's storage, which is given today's names once (`storage-names.ts`).
 * (The local IndexedDB database has its own step: `db-schema.ts`.)
 *
 * Each keeps its place among the fields: the order of them is in the hashes a device remembers (`overlay-sync.ts`).
 */

type Names = Readonly<Record<string, string>>
type Fields = Record<string, unknown>

const SONG: Names = { variantOf: 'versionOf', variantLabel: 'versionLabel' }
const ENTRY: Names = { annotations: 'cues' }
/** (`notes` is what `annotations` was called until 2026-11-06) */
const STATE: readonly Names[] = [{ annotations: 'cues' }, { notes: 'cues' }]
const COLOURS: Names = {
  annotation_private: 'cue_private',
  annotation_shared: 'cue_shared',
  annotation_tint: 'cue_tint',
}
const COLOUR_SETTINGS = ['chart_colours_light', 'chart_colours_dark']

const isFields = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The record with its fields renamed; the record itself where there is none to rename. A name it has already is not written over */
function renamed<T>(record: T, names: Names): T {
  if (!isFields(record)) return record
  const old = Object.keys(names).filter(
    name => Object.hasOwn(record, name) && !Object.hasOwn(record, names[name] as string)
  )
  if (!old.length) return record
  return Object.fromEntries(
    Object.entries(record).map(([field, value]) => [
      old.includes(field) ? names[field] : field,
      value,
    ])
  ) as T
}

const turned = (names: Names): Names =>
  Object.fromEntries(Object.entries(names).map(([was, is]) => [is, was]))

/** The same for what is kept as JSON text, as it was where it is not that */
function renamedText(text: string, names: Names): string {
  try {
    const value = JSON.parse(text)
    const now = renamed(value, names)
    return now === value ? text : JSON.stringify(now)
  } catch {
    return text
  }
}

/** A song's record in a backup */
export const songNow = <T>(song: T): T => renamed(song, SONG)
/** A setlist's entry */
export const entryNow = <T>(entry: T): T => renamed(entry, ENTRY)
/** A person's own state of a setlist (`StoredState`), which has its private cues */
export const stateNow = <T>(state: T): T => STATE.reduce(renamed, state)
/** A setting of a person's, by its key, as stored */
export const settingNow = <T>(key: string, value: T): T =>
  typeof value === 'string' && COLOUR_SETTINGS.includes(key)
    ? (renamedText(value, COLOURS) as T)
    : value

/** What a person keeps of a setlist: its state, and the songs they added for themselves */
export function setlistOverlayNow<T extends Fields>(overlay: T): T {
  return {
    ...overlay,
    ...(isFields(overlay.state) ? { state: stateNow(overlay.state) } : {}),
    ...(Array.isArray(overlay.local) ? { local: overlay.local.map(entryNow) } : {}),
  }
}

/** All that a person keeps (`account_overlays` in the Cloudflare D1 database) */
export function overlaysNow<T extends { settings: Fields; setlists: Record<string, Fields> }>(
  overlays: T
): T {
  const each = <V>(of: Record<string, V>, now: (key: string, value: V) => V) =>
    Object.fromEntries(Object.entries(of).map(([key, value]) => [key, now(key, value)]))
  return {
    ...overlays,
    settings: each(overlays.settings, settingNow),
    setlists: each(overlays.setlists, (_id, overlay) => setlistOverlayNow(overlay)),
  }
}

/**
 * What an item of a person's (`overlay-sync.ts`) was before, in every way it can have been written: a device remembers what it last sent or took
 * by its hash, and has to know that one for the item it has now
 */
export function itemBefore(key: string, body: Fields): Fields[] {
  const setting = key.startsWith('setting:') && key.slice('setting:'.length)
  if (setting) {
    if (typeof body.value !== 'string' || !COLOUR_SETTINGS.includes(setting)) return []
    const value = renamedText(body.value, turned(COLOURS))
    return value === body.value ? [] : [{ ...body, value }]
  }
  if (!key.startsWith('setlist:')) return []
  const local = Array.isArray(body.local)
    ? { local: body.local.map(entry => renamed(entry, turned(ENTRY))) }
    : {}
  const now = JSON.stringify(body)
  return STATE.map(names => ({
    ...body,
    ...(isFields(body.state) ? { state: renamed(body.state, turned(names)) } : {}),
    ...local,
  })).filter(before => JSON.stringify(before) !== now)
}

/** What kind of change an entry of a library's history says it was, and the fields that it says changed */
export const activityWordNow = (word: string): string => (word === 'variant' ? 'version' : word)
/** The same, as the Cloudflare D1 database may have it: to be looked for by */
export const activityWords = (word: string): string[] =>
  word === 'version' ? ['version', 'variant'] : [word]
export function activitySummaryNow<T extends { fields?: unknown }>(summary: T): T {
  return Array.isArray(summary.fields)
    ? { ...summary, fields: summary.fields.map(activityWordNow) }
    : summary
}
