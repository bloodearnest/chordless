/** A queued write must belong to the account authenticated on this very request. */
import { z } from 'zod'
import { body, errorBody, syncHeaders } from './api-contract.ts'
import { conditionalJson, Refusal } from './http.ts'
import { personalChanges } from './personal-contract.ts'

const header = 'X-Chordless-Account'
export const setlistHeaders = { ...syncHeaders, [header]: { schema: { type: 'string' as const } } }
export const backgroundRequest = {
  ...body(personalChanges),
  headers: z.object({ [header]: z.string().min(1) }),
}
export const wrongAccount = { description: 'Missing or changed sync account', content: errorBody }

/** Bind even an unchanged response to the current account without changing the snapshot or ETag. */
export async function setlistSnapshot(request: Request, data: object, account: string) {
  const response = await conditionalJson(request, data, 'private, no-cache')
  response.headers.set(header, account)
  return response
}

/** A precondition only. The usual membership, role, song and version checks still apply. */
export function requireSetlistAccount(request: Request, account: string) {
  if (request.headers.get(header) !== account) throw new Refusal(412, 'Sync account changed')
}
