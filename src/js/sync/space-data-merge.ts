/** Reapply the fields actually edited here to the current server record. */

import { type SpaceRecord, sameContent } from './space-data-records.ts'
import type { SpaceRecordKind, SpaceSetlistSong } from './space-data-types.ts'

type Fields = Record<string, unknown>

function fields(
  base: Fields,
  local: Fields,
  remote: Fields
): { record: Fields; conflict: boolean } {
  const record = { ...remote }
  let conflict = false
  for (const key of new Set([...Object.keys(base), ...Object.keys(local)])) {
    if (key === 'version' || key === 'modifiedAt') continue
    if (sameContent(base[key], local[key])) continue
    if (!sameContent(base[key], remote[key]) && !sameContent(local[key], remote[key]))
      conflict = true
    if (local[key] === undefined) delete record[key]
    else record[key] = local[key]
  }
  return { record, conflict }
}

/** Place new or restored entries after their nearest surviving predecessor. */
function insertMissing(
  order: string[],
  local: SpaceSetlistSong[],
  kept: Map<string, SpaceSetlistSong>
) {
  for (let i = 0; i < local.length; i++) {
    const id = local[i].songId
    if (!kept.has(id) || order.includes(id)) continue
    let at = -1
    for (let j = i - 1; j >= 0 && at < 0; j--) at = order.indexOf(local[j].songId)
    order.splice(at + 1, 0, id)
  }
}

/** Entry identity is the song id; a variant change edits that entry rather than adding a second song. */
function entries(base: SpaceSetlistSong[], local: SpaceSetlistSong[], remote: SpaceSetlistSong[]) {
  const before = new Map(base.map(entry => [entry.songId, entry]))
  const mine = new Map(local.map(entry => [entry.songId, entry]))
  const theirs = new Map(remote.map(entry => [entry.songId, entry]))
  let conflict = false
  const kept = new Map(theirs)
  for (const [id, old] of before) {
    const wanted = mine.get(id)
    const current = theirs.get(id)
    if (!wanted) {
      if (current && !sameContent(old, current)) conflict = true
      kept.delete(id)
    } else if (current) {
      const merged = fields(
        old as unknown as Fields,
        wanted as unknown as Fields,
        current as unknown as Fields
      )
      conflict ||= merged.conflict
      kept.set(id, merged.record as unknown as SpaceSetlistSong)
    } else if (!sameContent(old, wanted)) {
      // Both changed this entry: the later local edit keeps it.
      kept.set(id, wanted)
      conflict = true
    }
  }
  for (const [id, entry] of mine) {
    if (!before.has(id)) {
      if (theirs.has(id) && !sameContent(theirs.get(id), entry)) conflict = true
      kept.set(id, entry)
    }
  }
  const oldOrder = base
    .filter(entry => mine.has(entry.songId) && kept.has(entry.songId))
    .map(entry => entry.songId)
  const newOrder = local
    .filter(entry => before.has(entry.songId) && kept.has(entry.songId))
    .map(entry => entry.songId)
  // Preserve concurrent server ordering unless this person moved existing entries.
  const moved = !sameContent(oldOrder, newOrder)
  let order = remote.map(entry => entry.songId).filter(id => kept.has(id))
  if (moved) {
    const shared = new Set(newOrder)
    let next = 0
    order = order.map(id => (shared.has(id) ? newOrder[next++] : id))
    order.push(...newOrder.slice(next))
    const serverOrder = remote
      .filter(entry => before.has(entry.songId) && mine.has(entry.songId))
      .map(entry => entry.songId)
    conflict ||= !sameContent(serverOrder, oldOrder) && !sameContent(serverOrder, newOrder)
  }
  insertMissing(order, local, kept)
  return { songs: order.map(id => kept.get(id) as SpaceSetlistSong), conflict }
}

/** A cell of a record that the server shows as something this device sent is, for this device, as it sent it */
function sentCells(base: Fields, attempts: Fields[], fresh: Fields): Fields {
  const record = { ...base }
  const keys = new Set([
    ...Object.keys(base),
    ...Object.keys(fresh),
    ...attempts.flatMap(Object.keys),
  ])
  for (const key of keys) {
    if (key === 'version' || key === 'modifiedAt') continue
    if (!attempts.some(sent => sameContent(sent[key], fresh[key]))) continue
    if (fresh[key] === undefined) delete record[key]
    else record[key] = fresh[key]
  }
  return record
}

/** The same for the entries of a setlist: each by its id, and their order */
function sentEntries(
  base: SpaceSetlistSong[],
  attempts: SpaceSetlistSong[][],
  fresh: SpaceSetlistSong[]
): SpaceSetlistSong[] {
  const byId = (list: SpaceSetlistSong[]) => new Map(list.map(entry => [entry.songId, entry]))
  const [before, now] = [byId(base), byId(fresh)]
  const sent = attempts.map(byId)
  const kept = new Map<string, SpaceSetlistSong>()
  for (const id of new Set([
    ...before.keys(),
    ...now.keys(),
    ...sent.flatMap(m => [...m.keys()]),
  ])) {
    const shown = sent.some(m => sameContent(m.get(id), now.get(id)))
    const entry = shown ? now.get(id) : before.get(id)
    if (entry) kept.set(id, entry)
  }
  const ids = (list: SpaceSetlistSong[]) => list.map(entry => entry.songId)
  const among = (list: string[], others: string[]) => list.filter(id => others.includes(id))
  // A shorter attempt cannot establish where a later addition was placed.
  const added = [...kept.keys()].filter(id => !before.has(id))
  const freshIds = ids(fresh)
  const matchesSentOrder = attempts.some(sentList => {
    const order = ids(sentList)
    return (
      added.every(id => order.includes(id)) &&
      sameContent(among(order, freshIds), among(freshIds, order))
    )
  })
  const original = ids(base)
  const order = matchesSentOrder
    ? [...new Set([...freshIds, ...original])].filter(id => kept.has(id))
    : original.filter(id => kept.has(id))
  if (!matchesSentOrder && added.length) {
    // Attempts are newest first. Place additions as first sent, so a later local move
    // remains an edit and a move made only by the other device survives.
    for (let i = attempts.length - 1; i >= 0; i--) insertMissing(order, attempts[i], kept)
  }
  return order.map(id => kept.get(id) as SpaceSetlistSong)
}

/**
 * What to merge from when a write conflicts: the version this edit began from, except for what the server shows as something
 * this device sent before. A write the server applied whose answer was lost is on the server as this device wrote it, so an edit
 * made since (one that puts a field back, say) is a change from that, not from the version before the lost write. Each field, body
 * key and entry is looked at on its own: another device may have edited others meanwhile.
 */
export function baseAfterAttempts(
  kind: SpaceRecordKind,
  base: SpaceRecord | null,
  attempts: unknown[] | undefined,
  fresh: SpaceRecord
): SpaceRecord | null {
  if (!attempts?.length) return base
  const [old, sent, current] = [
    (base ?? {}) as unknown as Fields,
    attempts as Fields[],
    fresh as unknown as Fields,
  ]
  if (kind !== 'setlist') return sentCells(old, sent, current) as unknown as SpaceRecord
  const list = (record: Fields) => (record.songs ?? []) as SpaceSetlistSong[]
  const body = (record: Fields) => (record.body ?? {}) as Fields
  return {
    ...sentCells({ ...old, songs: undefined, body: undefined }, sent.map(r => ({ ...r, songs: undefined, body: undefined })), { ...current, songs: undefined, body: undefined }), // biome-ignore format: one line
    body: sentCells(body(old), sent.map(body), body(current)),
    songs: sentEntries(list(old), sent.map(list), list(current)),
  } as unknown as SpaceRecord
}

export function mergeSpaceRecord(
  kind: SpaceRecordKind,
  base: SpaceRecord | null,
  local: SpaceRecord,
  remote: SpaceRecord
) {
  const old = (base ?? {}) as unknown as Fields
  const mine = { ...local } as unknown as Fields
  const current = remote as unknown as Fields
  if (kind !== 'setlist') {
    const result = fields(old, mine, current)
    return { record: result.record as unknown as SpaceRecord, conflict: result.conflict }
  }
  const mergedEntries = entries(
    (old.songs ?? []) as SpaceSetlistSong[],
    mine.songs as SpaceSetlistSong[],
    current.songs as SpaceSetlistSong[]
  )
  delete mine.songs
  delete mine.body
  const result = fields({ ...old, songs: undefined, body: undefined }, mine, {
    ...current,
    songs: undefined,
    body: undefined,
  })
  // The body's metadata also merges by field, not as one opaque object.
  const body = fields(
    (old.body ?? {}) as Fields,
    (local as unknown as Fields).body as Fields,
    current.body as Fields
  )
  return {
    record: {
      ...result.record,
      body: body.record,
      songs: mergedEntries.songs,
    } as unknown as SpaceRecord,
    conflict: result.conflict || body.conflict || mergedEntries.conflict,
  }
}
