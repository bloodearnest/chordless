/** The wire shapes for personal sync. parseSetlist remains the authority for record contents. */
import { z } from 'zod'
import {
  PERSONAL_PREFERENCE_KEYS,
  RETIRED_PREFERENCE_KEYS,
} from '../../src/js/sync/personal-preference-keys.ts'
import { limitedJson } from './http.ts'

export const SETLIST_ID = /^[A-Za-z0-9_-]{1,64}$/
// Validate the envelope separately. A bad change gets its own result and the rest still run.
const batchOf = <T extends z.ZodType>(operation: T) =>
  z.object({ ops: z.array(operation, { error: 'Invalid batch' }).max(100, 'Invalid batch') })
/** What a batch is read by: a change that is not well formed has an answer of its own, and the others are made (`personalChanges` is published) */
export const setlistBatch = batchOf(z.unknown())

const object = z.record(z.string(), z.unknown())
const nullableText = z.string().nullable()
// (loose, as a newer app's fields are kept as they came: docs/FORWARD_COMPATIBILITY.md)
export const setlistSong = z.looseObject({
  songUuid: z.string(),
  songId: z.string(),
  title: z.string(),
  ccli: nullableText,
  key: nullableText,
  tempo: z.int().nullable(),
  notes: z.string(),
  annotations: z.array(z.unknown()),
  extra: object,
})
const setlist = z
  .looseObject({
    setlistId: z.string(),
    date: z.string(),
    time: z.string(),
    type: z.string(),
    name: z.string(),
    leaderId: nullableText,
    leaderName: nullableText,
    createdBy: nullableText,
    createdAt: z.string(),
    body: object,
    songs: z.array(setlistSong),
    version: z.int().positive(),
    modifiedAt: z.string(),
  })
  .meta({ id: 'PersonalSetlist' })

export const personalLibrary = z.strictObject({
  libraryId: nullableText,
  songs: z.int().nonnegative(),
  setlists: z.int().nonnegative(),
})
export const libraryCreated = z.strictObject({ libraryId: z.string() })
export const personalList = z.strictObject({ setlists: z.array(setlist) })

const change = z.object({
  kind: z.literal('setlist'),
  id: z.string().regex(SETLIST_ID),
  baseVersion: z.int().positive().nullable(),
})
const operation = z.union([
  change.extend({
    op: z.literal('put'),
    record: object.describe(
      'A setlist record with setlistId equal to id. Use a null baseVersion to create it. The body object and the entire songs array may each contain up to 64 KiB of UTF-8 JSON.'
    ),
  }),
  change.extend({ op: z.literal('delete'), baseVersion: change.shape.baseVersion.optional() }),
])
// Describe well-formed operations. At runtime invalid entries still get an individual result.
export const personalChanges = batchOf(operation)
export const personalResults = z.strictObject({
  results: z.array(
    z.union([
      z.strictObject({ status: z.literal('ok'), version: z.int().nonnegative() }),
      z.strictObject({ status: z.literal('invalid'), error: z.string() }),
      z.strictObject({ status: z.literal('missing') }),
      z.strictObject({ status: z.literal('conflict'), current: z.union([setlist, z.null()]) }),
    ])
  ),
})

const settingsOf = (names: readonly string[]) =>
  z.object(Object.fromEntries(names.map(name => [name, nullableText.optional()])))
const overlays = z.looseObject({
  settings: settingsOf(PERSONAL_PREFERENCE_KEYS).loose(),
  setlists: z.record(z.string().regex(SETLIST_ID), object),
  songs: z.record(z.string().min(1).max(200), object),
})
export const overlayDocument = z
  .strictObject({ version: z.int().nonnegative(), body: overlays })
  .meta({ id: 'PersonalOverlays' })
const MAX_DOCUMENT_BYTES = 1024 * 1024
const SETTINGS = [...PERSONAL_PREFERENCE_KEYS, ...RETIRED_PREFERENCE_KEYS]
const overlaysOf = (id: z.ZodString, what: string) =>
  z
    .record(id, z.record(z.string(), z.unknown(), { error: `Not a ${what} overlay: {}` }), {
      error: ({ code }) => (code === 'invalid_type' ? 'Not overlays' : `Not a ${what} overlay: {}`),
    })
    .optional()
/**
 * What a device keeps for a person. What this Worker does not know of it, a setting or a part of the document, is a newer app's, and is kept as it
 * came (docs/FORWARD_COMPATIBILITY.md). A retired setting, from a device not yet updated, is left out whatever it says: neither is a reason to
 * refuse the rest, which would stop all a person keeps from being saved.
 */
export const overlayWrite = z.object({
  baseVersion: z
    .int({ error: 'A write needs the version it was made from' })
    .nonnegative('A write needs the version it was made from'),
  body: z
    .looseObject(
      {
        settings: z
          .looseObject(
            Object.fromEntries(
              SETTINGS.map(name => [
                name,
                RETIRED_PREFERENCE_KEYS.includes(name)
                  ? z.unknown().optional()
                  : z.string({ error: 'Not a setting: {}' }).nullish(),
              ])
            ),
            { error: 'Not overlays' }
          )
          .optional(),
        setlists: overlaysOf(z.string().regex(SETLIST_ID), 'setlist'),
        songs: overlaysOf(z.string().min(1).max(200), 'song'),
      },
      { error: 'The overlays are an object' }
    )
    // (as it was sent: before the retired settings go, and what was left out is there)
    .refine(body => limitedJson(body, MAX_DOCUMENT_BYTES) !== null, 'The overlays are too large')
    .transform(({ settings = {}, setlists = {}, songs = {}, ...rest }) => ({
      ...rest,
      settings: Object.fromEntries(
        Object.entries(settings).filter(([name]) => !RETIRED_PREFERENCE_KEYS.includes(name))
      ),
      setlists,
      songs,
    }))
    .describe(
      'Up to 1 MiB (1,048,576 bytes) of UTF-8 JSON before filtering. Missing sections default to empty objects.'
    ),
})
