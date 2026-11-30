/**
 * The setlists read from forwarded emails that wait for the signed-in account (worker/src/email-imports.ts): what the
 * Import a Setlist page lists, opens and removes once the setlist is made.
 */
import { checkImport } from './email-link.ts'
import type { ImportedSetlist } from './email-setlist.ts'
import { getIdentityToken } from './google-auth.ts'
import { callWorker, type WorkerCall } from './worker-call.ts'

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
  const response = await callWorker(
    { path, method },
    {
      token: getIdentityToken,
      origin: location.origin,
      fetch: (input, init) => window.fetch(input, init),
    }
  )
  return response.json()
}

const path = (id: string) => `/api/email-imports/${encodeURIComponent(id)}`

export const emailImports = {
  async list(): Promise<WaitingImport[]> {
    const { imports } = (await call('/api/email-imports')) as { imports: WaitingImport[] }
    return imports
  },
  /** One of them, checked as a link is: the Worker keeps what an email said, and anyone can write an email */
  async get(id: string): Promise<ImportedSetlist> {
    const { setlist } = (await call(path(id))) as { setlist: unknown }
    return checkImport(setlist)
  },
  async remove(id: string): Promise<void> {
    await call(path(id), 'DELETE')
  },
}
