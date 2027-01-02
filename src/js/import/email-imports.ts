/**
 * The setlists read from forwarded emails that wait for the signed-in account (worker/src/email-imports.ts): what the
 * Import a Setlist page lists, opens and removes once the setlist is made.
 */

import type { Route } from '../account/api-answer.ts'
import { callApi } from '../account/call-api.ts'
import { workerConnection } from '../account/worker-connection.ts'
import { checkCharts, checkImport } from './check-import.ts'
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

const call = <R extends Route>(route: R, given: Parameters<typeof callApi<R>>[1]) =>
  callApi(route, given, workerConnection())

export const emailImports = {
  async list(): Promise<WaitingImport[]> {
    return (await call('GET /api/v2/email-imports', {})).imports
  },
  /** One of them, checked as untrusted: the Worker keeps what an email said, and anyone can write an email */
  async get(importId: string): Promise<ImportedSetlist> {
    const { setlist } = await call('GET /api/v2/email-imports/{importId}', { params: { importId } })
    return checkImport(setlist)
  },
  /** The charts of its songs, by the name of the file each came as */
  async charts(importId: string): Promise<Map<string, string>> {
    const route = 'GET /api/v2/email-imports/{importId}/charts'
    return checkCharts((await call(route, { params: { importId } })).charts)
  },
  /**
   * Which of a church team's worship leaders the email's leader is, found by their address on the Worker (a device is not
   * given other people's addresses): their id, or null for none of them
   */
  async leader(importId: string, team: string): Promise<string | null> {
    const { leaderId } = await call('GET /api/v2/email-imports/{importId}/leader', {
      params: { importId },
      query: { team },
    })
    return typeof leaderId === 'string' && leaderId ? leaderId : null
  },
  async remove(importId: string): Promise<void> {
    await call('DELETE /api/v2/email-imports/{importId}', { params: { importId } })
  },
}
