/**
 * The setlists read from forwarded emails that wait for the signed-in account (worker/src/email-imports.ts): what the
 * Import a Setlist page lists, opens and removes once the setlist is made.
 */

import { callWorker, type WorkerCall } from '../account/worker-call.ts'
import { workerConnection } from '../account/worker-connection.ts'
import { checkImport } from './check-import.ts'
import type { ImportedSetlist } from './email-setlist.ts'

/** Where a leader's email is forwarded to (see worker/src/email.ts, docs/EMAIL_IMPORT.md) */
export const IMPORT_ADDRESS = 'import@chordless.app'

/** One waiting, as listed */
export interface WaitingImport {
  id: string
  /** When the email came: an ISO time */
  receivedAt: string
  name: string
  /** YYYY-MM-DD, or '' */
  date: string
  songs: number
}

async function call(path: string, method: WorkerCall['method'] = 'GET'): Promise<unknown> {
  const response = await callWorker({ path, method }, workerConnection())
  return response.json()
}

const path = (id: string) => `/api/email-imports/${encodeURIComponent(id)}`

export const emailImports = {
  async list(): Promise<WaitingImport[]> {
    const { imports } = (await call('/api/email-imports')) as { imports: WaitingImport[] }
    return imports
  },
  /** One of them, checked as untrusted: the Worker keeps what an email said, and anyone can write an email */
  async get(id: string): Promise<ImportedSetlist> {
    const { setlist } = (await call(path(id))) as { setlist: unknown }
    return checkImport(setlist)
  },
  /**
   * Which of a church team's worship leaders the email's leader is, found by their address on the Worker (a device is not
   * given other people's addresses): their id, or null for none of them
   */
  async leader(id: string, team: string): Promise<string | null> {
    const { leaderId } = (await call(`${path(id)}/leader?team=${encodeURIComponent(team)}`)) as {
      leaderId: unknown
    }
    return typeof leaderId === 'string' && leaderId ? leaderId : null
  },
  async remove(id: string): Promise<void> {
    await call(path(id), 'DELETE')
  },
}
