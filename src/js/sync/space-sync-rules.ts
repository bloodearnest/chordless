/** What a space's sync goes by, apart from the account, the database and the network (space-data-runtime.ts) */
import type { Space } from '../data-types.ts'
import type { SpaceRecordKind } from './space-data-types.ts'

/** What of a space syncs, and as what */
export interface SpaceSyncs {
  as: 'personal' | 'church' | 'team'
  /** What the server knows it by: the team, or this space where it is a person's own */
  teamId: string
  /** What is read and written there; none given: every kind */
  kinds: { readKinds?: SpaceRecordKind[]; writeKinds?: SpaceRecordKind[] }
}

/** What a Personal space on the server holds there: its setlists (its songs are the library's) */
export const PERSONAL: { readKinds: SpaceRecordKind[]; writeKinds: SpaceRecordKind[] } = {
  readKinds: ['setlist'],
  writeKinds: ['setlist'],
}

/** A Team's syncs, and a Personal space's that has moved to the server (`space.server`). Null for one that is on this device alone */
export function whatSyncs(space: Pick<Space, 'id' | 'team' | 'server'>): SpaceSyncs | null {
  if (!space.team)
    return space.server ? { as: 'personal', teamId: space.id, kinds: PERSONAL } : null
  const { id: teamId, churchId } = space.team
  // (a church's people are the server's: read here, and never written)
  return churchId
    ? {
        as: 'church',
        teamId,
        kinds: { readKinds: ['setlist', 'person'], writeKinds: ['setlist'] },
      }
    : { as: 'team', teamId, kinds: {} }
}

/** The spaces with edits that are queued and not sent yet, as far as this tab knows */
export class UnsentEdits {
  readonly #latest = new Map<string, number>()
  #count = 0

  get any(): boolean {
    return this.#latest.size > 0
  }

  has(spaceId: string): boolean {
    return this.#latest.has(spaceId)
  }

  spaces(): string[] {
    return [...this.#latest.keys()]
  }

  /** An edit was made */
  queued(spaceId: string): void {
    this.#latest.set(spaceId, ++this.#count)
  }

  /** Which edit is the space's latest: a sync asks as it starts, and says so when it is done */
  latest(spaceId: string): number | undefined {
    return this.#latest.get(spaceId)
  }

  /** A sync is done, and some are `waiting` still, or none. An edit made since it started may not have been seen by it, and is kept */
  synced(spaceId: string, latestAtStart: number | undefined, waiting: boolean): void {
    if (waiting) {
      if (!this.has(spaceId)) this.queued(spaceId)
    } else if (this.latest(spaceId) === latestAtStart) this.#latest.delete(spaceId)
  }
}
