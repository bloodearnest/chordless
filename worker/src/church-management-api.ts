import { z } from 'zod'
import { answer, body, errorBody, invalid } from './api-contract.ts'
import {
  cancelInvite,
  createInvite,
  joinChurch,
  listChurches,
  listInvites,
  MOST_TEAMS_PER_INVITE,
  manageMembers,
  manageTeams,
  matches,
  readChurch,
  renameTeam,
  saveChurch,
  setTeamColour,
  teamPerson,
} from './church.ts'
import type { ChurchOperation, ChurchRequest } from './church-api.ts'

const churches = '/api/churches'
const church = `${churches}/{churchId}`
const members = `${church}/members`
const member = `${members}/{memberId}`
const teams = `${church}/teams`
const team = `${teams}/{teamId}`
const person = `${team}/people/{personId}`
const invites = `${church}/invites`
const invite = `${invites}/{inviteId}`

const text = z.string()
const field = text.min(1).max(200)
const optional = field.nullish()
const role = z.enum(['admin', 'writer', 'reader'])
const licences = z.record(text, z.unknown())
const settings = z
  .object({
    name: field,
    country: text.regex(/^[A-Z]{2}$/),
    city: field,
    postcode: optional,
    ccliLicence: optional,
    licences: licences.nullish().describe('At most 64 KiB of UTF-8 JSON.'),
  })
  .meta({ id: 'ChurchSettings' })
const churchInfo = z
  .strictObject({
    id: text,
    name: text,
    country: text,
    city: text,
    postcode: text.nullable(),
    ccliLicence: text.nullable(),
    licences,
    role,
  })
  .meta({ id: 'Church' })
const flag = z.union([z.literal(0), z.literal(1)])
const memberInfo = z.strictObject({
  id: text,
  name: text.nullable(),
  email: text.nullable(),
  role,
  joinedAt: text,
  me: flag,
})
const teamInfo = z.strictObject({
  id: text,
  name: text,
  colour: text.nullable(),
  archivedAt: text.nullable(),
  followed: flag,
  people: z.array(text).optional(),
})
const id = z.strictObject({ id: text })
const changed = { description: 'Change applied' }
const conflict = { description: 'The last admin must remain', content: errorBody }
const inviteBody = z.object({ role, email: field })
const invitation = answer(
  'One-use invitation',
  z
    .strictObject({ code: text, expiresAt: text, emailed: z.boolean() })
    .meta({ id: 'CreatedInvite' })
)
const namedTeam = z.strictObject({ id: text, name: text })
export const inviteDetails = z.strictObject({
  teamId: text,
  teamName: text,
  teams: z.array(namedTeam),
  role,
  email: text,
  churchName: text,
})
export const limited = { description: 'Too many attempts', content: errorBody }
const pending = z.strictObject({
  id: text,
  email: text,
  role,
  teams: z.array(namedTeam),
  createdAt: text,
  expiresAt: text,
  emailed: z.boolean(),
})

const save = ({ request, db, params, identity }: ChurchRequest) =>
  saveChurch(request, db, params.churchId, identity)
const membership = ({ request, db, params, identity }: ChurchRequest) =>
  manageMembers(request, db, params.churchId, params.memberId, identity.sub)
const teamChange = ({ request, db, params, identity }: ChurchRequest) =>
  manageTeams(request, db, params.churchId, params.teamId, identity)
const people = ({ request, db, params, identity }: ChurchRequest) =>
  teamPerson(request, db, params.churchId, params.teamId, params.personId, identity.sub)
const sendInvite = ({ request, env, db, params, identity }: ChurchRequest) =>
  createInvite(request, env, db, params.churchId, params.teamId, identity)
export const churchOperations: ChurchOperation[] = [
  {
    method: 'get',
    path: churches,
    operationId: 'listChurches',
    handler: ({ db, identity }) => listChurches(db, identity),
    responses: { 200: answer('Active churches', z.array(churchInfo)) },
  },
  {
    method: 'post',
    path: churches,
    operationId: 'createChurch',
    handler: save,
    request: body(settings),
    responses: { 201: answer('Created church', id), 400: invalid },
  },
  // Register the literal path ahead of the churchId parameter.
  {
    method: 'get',
    path: `${churches}/matches`,
    operationId: 'matchChurches',
    handler: ({ request, db }) => matches(request, db),
    request: { query: z.object({ licence: field }) },
    responses: {
      200: answer(
        'Up to ten matches',
        z.array(z.strictObject({ name: text, city: text, country: text }))
      ),
      400: invalid,
    },
  },
  {
    method: 'get',
    path: church,
    operationId: 'readChurch',
    handler: ({ db, params, identity }) => readChurch(db, params.churchId, identity),
    responses: { 200: answer('Church and membership', churchInfo) },
  },
  {
    method: 'put',
    path: church,
    operationId: 'updateChurch',
    handler: save,
    request: body(settings),
    responses: { 200: answer('Updated church', id), 400: invalid },
  },
  {
    method: 'get',
    path: members,
    operationId: 'listChurchMembers',
    handler: membership,
    fallback: membership,
    responses: { 200: answer('Members visible to the caller', z.array(memberInfo)) },
  },
  {
    method: 'put',
    path: member,
    operationId: 'setChurchRole',
    handler: membership,
    fallback: membership,
    request: body(z.object({ role })),
    responses: { 204: changed, 400: invalid, 409: conflict },
  },
  {
    method: 'delete',
    path: member,
    operationId: 'removeChurchMember',
    handler: membership,
    fallback: membership,
    responses: { 204: changed, 409: conflict },
  },
  {
    method: 'get',
    path: teams,
    operationId: 'listChurchTeams',
    handler: teamChange,
    fallback: teamChange,
    responses: { 200: answer('Teams including archived teams', z.array(teamInfo)) },
  },
  {
    method: 'post',
    path: teams,
    operationId: 'createChurchTeam',
    handler: teamChange,
    fallback: teamChange,
    request: body(z.object({ name: field })),
    responses: { 201: answer('Created team', id), 400: invalid },
  },
  {
    method: 'put',
    path: team,
    operationId: 'restoreChurchTeam',
    handler: teamChange,
    fallback: teamChange,
    responses: { 204: changed },
  },
  {
    method: 'delete',
    path: team,
    operationId: 'archiveChurchTeam',
    handler: teamChange,
    fallback: teamChange,
    request: {
      query: z.object({
        permanent: text
          .optional()
          .describe('Presence deletes an already archived team permanently.'),
      }),
    },
    responses: { 204: changed },
  },
  {
    method: 'put',
    path: `${team}/colour`,
    operationId: 'setTeamColour',
    handler: ({ request, db, params, identity }) =>
      setTeamColour(request, db, params.churchId, params.teamId, identity.sub),
    request: body(z.object({ colour: text.regex(/^#[a-fA-F0-9]{6}$/).nullable() })),
    responses: { 204: changed, 400: invalid },
  },
  {
    method: 'put',
    path: `${team}/name`,
    operationId: 'renameTeam',
    handler: ({ request, db, params, identity }) =>
      renameTeam(request, db, params.churchId, params.teamId, identity.sub),
    request: body(z.object({ name: field })),
    responses: { 204: changed, 400: invalid },
  },
  {
    method: 'put',
    path: person,
    operationId: 'addTeamPerson',
    handler: people,
    responses: { 204: changed },
  },
  {
    method: 'delete',
    path: person,
    operationId: 'removeTeamPerson',
    handler: people,
    responses: { 204: changed },
  },
  {
    method: 'get',
    path: invites,
    aliases: [invite],
    operationId: 'listChurchInvites',
    handler: ({ db, params, identity }) => listInvites(db, params.churchId, identity.sub),
    responses: { 200: answer('Pending invitations', z.array(pending)) },
  },
  {
    method: 'post',
    path: invites,
    aliases: [invite],
    operationId: 'createChurchInvite',
    handler: sendInvite,
    request: body(inviteBody.extend({ teams: z.array(field).min(1).max(MOST_TEAMS_PER_INVITE) })),
    responses: { 201: invitation, 400: invalid },
  },
  {
    method: 'post',
    path: `${team}/invites`,
    operationId: 'createTeamInvite',
    deprecated: true,
    handler: sendInvite,
    request: body(inviteBody),
    responses: { 201: invitation, 400: invalid },
  },
  {
    method: 'delete',
    path: invite,
    operationId: 'cancelChurchInvite',
    handler: ({ db, params, identity }) =>
      cancelInvite(db, params.churchId, params.inviteId, identity.sub),
    responses: { 204: changed },
  },
  {
    method: 'post',
    path: '/api/church-invites/join',
    operationId: 'joinChurch',
    handler: ({ request, env, db, identity }) => joinChurch(request, env, db, identity),
    request: body(z.object({ code: field, teamId: optional })),
    responses: {
      200: answer(
        'Church and joined teams',
        z.strictObject({ churchId: text, teamId: text, teams: z.array(text) })
      ),
      400: invalid,
      409: { description: 'Invitation already used', content: errorBody },
      429: limited,
    },
  },
]
