/** What the requests to sign in, and to stay signed in, may say. Each is published by its route (session-api.ts) and read by it */
import { z } from 'zod'

const ADDRESS = 'invalid_address'
/** An address as it is compared: trimmed, lower case */
const address = z
  .string({ error: ADDRESS })
  .describe('Email address, trimmed and lowercased before use.')
  .trim()
  .toLowerCase()
  .refine(value => value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value), ADDRESS)

/** A page of the app to come back to, as a path: not another site, and not an address with a scheme */
export function cleanNext(value: string): string | undefined {
  return value.length <= 300 && /^\/(?![/\\])\S*$/.test(value) ? value : undefined
}

export const googleCode = z.object({
  code: z.string({ error: 'Missing code' }).min(1, 'Missing code'),
  redirect_uri: z
    .string({ error: 'Missing redirect_uri' })
    .min(1, 'Missing redirect_uri')
    .optional()
    .describe('Defaults to the configured redirect URI.'),
})

const MISSING = 'Missing refresh_token'
export const refresh = z.object({ refresh_token: z.string({ error: MISSING }).min(1, MISSING) })
/** (the session is the cookie: only a page from before it sends the token) */
export const optionalRefresh = refresh.partial()

export const codeRequest = z.object({
  address,
  next: z
    .string({ error: 'invalid_next' })
    .optional()
    .describe('Return path in the app. Invalid paths default to /.')
    .transform(value => (value === undefined ? undefined : cleanNext(value))),
})
export const emailCode = z.object({
  address,
  code: z
    .string()
    .regex(/^\s*(?:\d\s*){6}$/)
    .transform(value => value.replace(/\s/g, '')),
})
export const emailLink = z.object({
  id: z.string({ error: 'invalid_link' }).regex(/^[A-Za-z0-9_-]{16,64}$/, 'invalid_link'),
})
