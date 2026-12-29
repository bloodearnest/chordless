import { z } from 'zod'
import { answer, body, conditionalRead, invalid, json } from './api-contract.ts'
import { churchActivity, MAX_SONG_SEARCH } from './church-activity.ts'
import type { ChurchOperation } from './church-api.ts'
import { ENTRY_ID } from './library-activity.ts'
import { personalChanges, personalList, personalResults } from './personal-contract.ts'
import {
  backgroundRequest,
  requireSetlistAccount,
  setlistHeaders,
  wrongAccount,
} from './setlist-account.ts'
import { teamSetlists } from './team-setlists.ts'

const text = z.string()
const nullable = text.nullable()
const feed = '/api/churches/{churchId}/activity'
const person = z.strictObject({ name: nullable, me: z.boolean() }).nullable()
const song = z.strictObject({ uuid: text, songId: nullable, title: nullable })
const item = z.strictObject({
  id: text,
  kind: text,
  at: text,
  summary: z.record(text, z.unknown()),
  batch: nullable,
  count: z.int(),
  song: song.extend({ deleted: z.boolean() }).nullable(),
  actor: person,
  subject: person,
})
const digest = answer(
  'Daily digest preference',
  z.strictObject({ enabled: z.boolean(), mayEnable: z.boolean() })
)
const entry = text.regex(ENTRY_ID)
export const activityOperations: ChurchOperation[] = [
  {
    method: 'get',
    path: feed,
    operationId: 'listChurchActivity',
    handler: input => churchActivity(input, 'feed'),
    request: {
      query: z.object({
        limit: text
          .describe(
            'Page size, rounded down and clamped to 1–100. Missing, zero or nonnumeric values use 30.'
          )
          .optional(),
        before: entry.optional(),
        kinds: text.describe('Comma-separated activity kinds. Duplicates are ignored.').optional(),
        song: text
          .max(MAX_SONG_SEARCH)
          .describe('Literal substring of the song title. ASCII letters match regardless of case.')
          .optional(),
        person: text.optional(),
      }),
    },
    responses: {
      200: answer(
        'Recent changes',
        z.strictObject({ items: z.array(item), more: z.boolean(), seen: nullable })
      ),
      400: invalid,
    },
  },
  {
    method: 'get',
    path: `${feed}/new`,
    operationId: 'countNewChurchActivity',
    handler: input => churchActivity(input, 'new'),
    responses: { 200: answer('New changes by others', z.strictObject({ count: z.int() })) },
  },
  {
    method: 'get',
    path: `${feed}/batch/{batchId}`,
    operationId: 'readChurchActivityBatch',
    handler: input => churchActivity(input, 'batch'),
    responses: { 200: answer('Songs in the import', z.strictObject({ songs: z.array(song) })) },
  },
  {
    method: 'post',
    path: `${feed}/seen`,
    operationId: 'markChurchActivitySeen',
    handler: input => churchActivity(input, 'seen'),
    request: body(z.object({ entry })),
    responses: { 200: answer('Latest entry seen', z.strictObject({ seen: text })), 400: invalid },
  },
  {
    method: 'get',
    path: `${feed}/digest`,
    operationId: 'readChurchDigest',
    handler: input => churchActivity(input, 'digest'),
    responses: { 200: digest },
  },
  {
    method: 'put',
    path: `${feed}/digest`,
    operationId: 'setChurchDigest',
    handler: input => churchActivity(input, 'digest'),
    request: body(z.object({ enabled: z.boolean() })),
    responses: { 200: digest, 400: invalid },
  },
]

const team = '/api/teams/{teamId}'
const teamPerson = z.strictObject({
  personId: text,
  name: text,
  emails: z.array(text),
  teamMember: text,
  mergedInto: z.null(),
  version: z.literal(1),
  modifiedAt: text,
  leaderEligible: z.boolean(),
})
const data = personalList.extend({
  songs: z.array(text).max(0),
  people: z.array(teamPerson),
  padSets: z.array(text).max(0),
  from: z.null(),
})
// A team member may have read-only access, or the team may be archived.
const result = z.union([
  personalResults.shape.results.element,
  z.strictObject({ status: z.literal('forbidden'), error: text }),
])
const teamWriteResponses = {
  200: answer('One result per change', z.strictObject({ results: z.array(result) })),
  400: invalid,
}
export const teamSyncOperations: ChurchOperation[] = [
  {
    method: 'get',
    path: `${team}/data`,
    operationId: 'readTeamData',
    handler: input => teamSetlists(input, 'data'),
    fallback: teamSetlists,
    request: {
      ...conditionalRead,
      query: z.object({
        all: z
          .enum(['1'])
          .optional()
          .describe(
            'Everything, and not only the setlists from a day on. Every answer is everything today: a device asks for it so that this can change.'
          ),
      }),
    },
    responses: {
      200: {
        description: 'Team setlists and people',
        content: json(data),
        headers: setlistHeaders,
      },
      304: { description: 'Team data unchanged', headers: setlistHeaders },
    },
  },
  {
    method: 'post',
    path: `${team}/batch`,
    operationId: 'writeTeamSetlists',
    handler: input => teamSetlists(input, 'batch'),
    fallback: teamSetlists,
    request: body(personalChanges),
    responses: teamWriteResponses,
  },
  {
    method: 'post',
    path: `${team}/background-batch`,
    operationId: 'writeBackgroundTeamSetlists',
    handler: input => {
      requireSetlistAccount(input.request, input.identity.sub)
      return teamSetlists(input, 'batch')
    },
    request: backgroundRequest,
    responses: { ...teamWriteResponses, 412: wrongAccount },
  },
]
