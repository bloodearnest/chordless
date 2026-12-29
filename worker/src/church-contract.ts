/** What the requests to a church's routes may say. Each is published by its route (church-management-api.ts, church-data-api.ts) and read by it */
import { z } from 'zod'
import { isCountryCode } from '../../src/js/spaces/countries.ts'
import { limitedJson } from './http.ts'
import { ACTIVITY_KINDS, ENTRY_ID } from './library-activity.ts'

/** The most teams one invitation names (a church has a few) */
export const MOST_TEAMS_PER_INVITE = 50
export const MAX_SONG_SEARCH = 40

const CONTROL = /\p{Cc}/u

/** A line of text that says something: up to 200 characters, none of them a control character, trimmed. `Invalid <what>` where it is not */
const line = (what: string) => {
  const error = `Invalid ${what}`
  return z
    .string({ error })
    .min(1, error)
    .max(200, error)
    .refine(value => !CONTROL.test(value), error)
    .trim()
    .refine(value => value !== '', error)
}
/** One that need not be given: null where it is not, or is empty */
const optionalLine = (what: string) => {
  const error = `Invalid ${what}`
  return z
    .string({ error })
    .max(200, error)
    .refine(value => !CONTROL.test(value) && (value === '' || value.trim() !== ''), error)
    .trim()
    .nullish()
    .transform(value => value || null)
}

const role = z.enum(['admin', 'writer', 'reader'], { error: 'Invalid role' })
const entry = z.string({ error: 'Invalid entry' }).regex(ENTRY_ID, 'Invalid entry')

export const churchSettings = z
  .object({
    name: line('name'),
    // (trimmed, as the rest is. Its length is its own: any code that there is has two letters)
    country: z
      .string({ error: 'Invalid country' })
      .refine(value => !CONTROL.test(value), 'Invalid country')
      .trim()
      .refine(isCountryCode, 'Invalid country')
      .describe('An ISO 3166-1 two-letter code, in capitals.'),
    city: line('city'),
    postcode: optionalLine('postcode'),
    ccliLicence: optionalLine('CCLI licence'),
    licences: z
      .record(z.string(), z.unknown(), { error: 'Invalid licences' })
      .nullish()
      .describe('At most 64 KiB of UTF-8 JSON.')
      // (as it is kept)
      .transform((value, context) => {
        const json = limitedJson(value ?? {}, 64 * 1024)
        if (json !== null) return json
        context.addIssue('Invalid licences')
        return z.NEVER
      }),
  })
  .meta({ id: 'ChurchSettings' })

export const licenceSearch = z.object({ licence: line('CCLI licence') })
export const memberRole = z.object({ role })
export const teamName = z.object({ name: line('name') })
export const teamColour = z.object({
  colour: z
    .string({ error: 'Invalid colour' })
    .regex(/^#[a-fA-F0-9]{6}$/, 'Invalid colour')
    .toLowerCase()
    .nullable(),
})

/** An invitation to the team that the route names, which is how it was before one could be to several */
export const teamInvitation = z.object({
  role,
  email: line('email')
    .toLowerCase()
    .refine(value => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value), 'Invalid email'),
})
export const invitation = teamInvitation.extend({
  teams: z
    .array(line('team'), { error: 'Invalid teams' })
    .min(1, 'Invalid teams')
    .max(MOST_TEAMS_PER_INVITE, 'Invalid teams'),
})
export const invitationCode = z.object({ code: line('code') })
/** (a code alone is one that was typed in) */
export const joining = z.object({ teamId: optionalLine('team'), code: line('code') })

export const activitySearch = z.object({
  limit: z
    .string()
    .describe(
      'Page size, rounded down and clamped to 1–100. Missing, zero or nonnumeric values use 30.'
    )
    .optional(),
  before: entry.optional(),
  kinds: z
    .string()
    .describe('Comma-separated activity kinds. Duplicates are ignored.')
    // (each once, so that duplicates cannot exhaust the D1 parameter limit)
    .transform(value => [...new Set(value.split(',').filter(Boolean))])
    .refine(
      kinds => kinds.every(kind => (ACTIVITY_KINDS as readonly string[]).includes(kind)),
      'Invalid kind'
    )
    .optional(),
  song: z
    .string()
    .trim()
    .max(MAX_SONG_SEARCH, 'That song search is too long')
    .describe('Literal substring of the song title. ASCII letters match regardless of case.')
    .optional(),
  person: z.string().optional(),
})
export const seenEntry = z.object({ entry })
export const digestSetting = z.object({ enabled: z.boolean({ error: 'Invalid setting' }) })
