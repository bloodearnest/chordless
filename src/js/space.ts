// Space management utilities
//
// Space metadata (id, name, owner, etc.) is stored in SpaceDB (IndexedDB). There is no "current space": a page
// works on the space it was given, and what needs a space of its own choosing uses the default (default-space.ts).

import type { Space } from './data-types.ts'
import { importTargetOf } from './default-space.ts'
import { SpaceDB } from './space-db.ts'

const DEFAULT_SPACE_NAME = 'Personal'

/** What was kept of the current space, which is no more: cleared once, so that nothing stale is left */
const GONE_KEYS = [
  'current-space-id',
  'current-space-name',
  'current-space-read-only',
  'current-organisation-id',
  'current-organisation-name',
  'current-organisation-read-only',
]

/** Forget what the current space left in this browser (it is not read any more) */
export function forgetCurrentSpaceKeys(): void {
  try {
    for (const key of GONE_KEYS) localStorage.removeItem(key)
  } catch {
    // Storage is blocked: there is nothing to forget, and nothing else would work either
  }
}

forgetCurrentSpaceKeys()

let spaceDB: SpaceDB | null = null
let initPromise: Promise<SpaceDB> | null = null

/**
 * Get or initialize the space database
 */
async function getSpaceDB(): Promise<SpaceDB> {
  // If we have a DB instance, return it
  if (spaceDB) {
    return spaceDB
  }

  // If initialization is in progress, wait for it
  if (initPromise) {
    return initPromise
  }

  // Start initialization
  initPromise = (async () => {
    try {
      const db = new SpaceDB()
      await db.init()
      spaceDB = db
      return db
    } catch (error) {
      console.error('[Space] Failed to initialize SpaceDB:', error)
      throw error
    } finally {
      initPromise = null
    }
  })()

  return initPromise
}

/**
 * Make sure there is a Personal space, as there is for everyone but someone whose first contact was an invite (that
 * one makes none, so they are never shown a space they did not ask for: docs/SPACES.md, "Joining by invite"). On a
 * later start, a device that has spaces and none of the person's own (they joined a Team and nothing else) gets one,
 * with nothing in it, so there is somewhere private for their own sets. It has
 * its tab, as every Personal space does. A device with no spaces yet is left alone: first use makes one. (The spaces may
 * be given, for a test.)
 */
export async function ensurePersonalSpace(known?: Space[]): Promise<void> {
  const spaces = known ?? (await listSpaces())
  if (spaces.length === 0 || spaces.some(space => !space.team)) return
  await getOrCreateDefaultSpace()
}

/**
 * Whether the space's local changes go back to where it is kept. A user who can only read it still edits what they see
 * (a late song, a key change); those changes stay on this device, and a pull leaves them (docs/SPACES.md, "Read-only:
 * local edits are never blocked").
 */
export function syncsBack(space: Pick<Space, 'readOnly'>): boolean {
  return !space.readOnly
}

/**
 * Whether the space is kept on Chordless, not in Google Drive: a Personal space that has moved (`server`), or a church's
 * team (`team.churchId`). It syncs with the Worker, and never with Drive (docs/CENTRAL_STORAGE.md)
 */
export function onChordless(space: Pick<Space, 'server' | 'team'> | null | undefined): boolean {
  return Boolean(space?.server || space?.team?.churchId)
}

export async function getSpaceById(spaceId: string | null): Promise<Space | undefined> {
  return spaceId ? (await getSpaceDB()).getSpace(spaceId) : undefined
}

/** Change what is kept of a space (not its id) */
export async function updateSpace(
  spaceId: string,
  updates: Partial<Omit<Space, 'id'>>
): Promise<Space> {
  return (await getSpaceDB()).updateSpace(spaceId, updates)
}

/** Record that the user can (or can only read) a space's Drive folder */
export async function setSpaceReadOnly(spaceId: string, readOnly: boolean): Promise<void> {
  const db = await getSpaceDB()
  const space = await db.getSpace(spaceId)
  if (space && Boolean(space.readOnly) !== readOnly) {
    await db.updateSpace(spaceId, { readOnly })
  }
}

let defaultSpacePromise: Promise<Space> | null = null

/**
 * The default space, created if there isn't one. Callers at the same
 * time share one attempt, so it's only created once; and if another page (or
 * tab) creates it first, it's read back rather than failing on the name.
 */
export function getOrCreateDefaultSpace(): Promise<Space> {
  defaultSpacePromise ??= (async () => {
    const db = await getSpaceDB()
    const existing = await db.getSpaceByName(DEFAULT_SPACE_NAME)
    if (existing) return existing
    try {
      const created = await db.createSpace(DEFAULT_SPACE_NAME)
      return created
    } catch (error) {
      if (!(error instanceof Error) || error.name !== 'ConstraintError') throw error
      const found = await db.getSpaceByName(DEFAULT_SPACE_NAME)
      if (!found) throw error
      return found
    }
  })().finally(() => {
    defaultSpacePromise = null
  })
  return defaultSpacePromise
}

/**
 * The default space (default-space.ts), made if the device has no space: a first visit makes its Personal one. Where a
 * thing goes that no space was asked for.
 */
export async function ensureDefaultSpace(): Promise<Space> {
  const spaces = (await listSpaces()).filter(isOneOfMine)
  return importTargetOf(spaces) ?? (await getOrCreateDefaultSpace())
}

/**
 * Get all spaces
 */
export async function listSpaces(): Promise<Space[]> {
  const db = await getSpaceDB()
  return await db.getAllSpaces()
}

/**
 * Create a new space
 * @param name - Name of the space
 * @returns Created space object
 */
export async function createSpace(name: string): Promise<Space> {
  const db = await getSpaceDB()
  return await db.createSpace(name)
}

/**
 * Rename a space
 * Updates the name in the database (ID stays the same, so no data migration needed!)
 * @param spaceId - ID of space to rename
 * @param newName - New name for the space
 * @returns Updated space object
 */
export async function renameSpace(spaceId: string, newName: string): Promise<Space> {
  const db = await getSpaceDB()

  // Get current space
  const space = await db.getSpace(spaceId)
  if (!space) {
    throw new Error(`Space ${spaceId} not found`)
  }

  // Check if new name already exists
  const existing = await db.getSpaceByName(newName)
  if (existing && existing.id !== spaceId) {
    throw new Error(`Space "${newName}" already exists`)
  }

  // Update the name (updateSpace expects (id, updates))
  const updated = await db.updateSpace(spaceId, { name: newName })

  return updated
}

/**
 * Get space by name
 * @param name - Space name
 * @returns Space object, if there is one
 */
export async function getSpaceByName(name: string): Promise<Space | undefined> {
  const db = await getSpaceDB()
  return await db.getSpaceByName(name)
}

/**
 * Delete a space and its data database
 * WARNING: This is destructive and cannot be undone
 * @param spaceId - ID of space to delete
 */
export async function deleteSpace(spaceId: string): Promise<void> {
  const db = await getSpaceDB()
  const space = await db.getSpace(spaceId)

  if (!space) {
    throw new Error(`Space ${spaceId} not found`)
  }

  // Delete the space's data database
  // Database name is just the space ID
  await indexedDB.deleteDatabase(spaceId)

  // Delete from space metadata
  await db.deleteSpace(spaceId)
}

/**
 * Whether a space is one of the person's: a Personal space, or a team they are on. A church's team that is on this device but
 * that they are not on (from before an admin put people on teams, or one an admin can reach) is not theirs: it is not shown, not
 * synced by itself, and not somewhere to put a new setlist.
 */
export const isOneOfMine = (space: Pick<Space, 'team'>): boolean =>
  !space.team?.churchId || space.team.followed !== false
