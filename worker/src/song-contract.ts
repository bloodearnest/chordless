/** Song fields shared by the upload reader and the internal OpenAPI contracts. */
import { z } from 'zod'
import { limitedJson } from './http.ts'

const text = z.string().nullable()
const object = z.record(z.string(), z.unknown()).nullable()
export const metadata = z.object({
  songId: z.string().min(1).max(200),
  title: z.string().max(2000),
  ccli: text,
  key: text,
  licence: text,
  isDefault: z.boolean(),
  versionOf: text,
  versionLabel: z.string().max(200),
  importSource: z
    .string()
    .regex(/^[a-z][a-z0-9-]{0,31}$/)
    .nullable()
    .optional(),
  generator: z.int().min(1).max(9999).nullable().optional(),
  detection: object.optional().describe('At most 32 KiB of UTF-8 JSON on upload.'),
  form: object.optional().describe('At most 32 KiB of UTF-8 JSON on upload.'),
})

export const bundle = z
  .object({
    format: z.literal(1),
    chordpro: z.string(),
    musicxml: text,
    base: z.string().optional(),
    editedFrom: z.string().min(1).max(128).optional(),
    baseMusicxml: z.string().optional(),
  })
  .meta({
    id: 'SongBundle',
    description:
      'At most 8 MiB serialized. Include base and editedFrom together for edits, and baseMusicxml where the score was edited too. Fields that are not listed are kept.',
  })

/** What the detector's result, and what a song's form, may come to as JSON: a song with a hundred sections is a few KB */
const MAX_RECORD_BYTES = 32 * 1024
const recorded = metadata.shape.detection.refine(
  value => limitedJson(value ?? null, MAX_RECORD_BYTES) !== null
)
const version = z.int().positive()

export const songUpload = z
  .object({
    baseVersion: version.nullable(),
    song: metadata.extend({ detection: recorded, form: recorded }),
    batch: z.string().optional(),
    bundle,
    deleted: z.boolean().optional(),
  })
  // (an edited chart says both what it was edited from, and what that was)
  .refine(
    ({ bundle: { base, editedFrom } }) => (base === undefined) === (editedFrom === undefined),
    { path: ['bundle'] }
  )
  .meta({ id: 'SongUpload' })
export const SONG_WORDS = {
  baseVersion: 'Invalid base version',
  song: 'Invalid song metadata',
  bundle: 'Invalid song bundle',
}

const STATE = 'A song deletion needs a state and a version'
export const songState = z
  .object({
    baseVersion: z.int({ error: STATE }).positive(STATE),
    deleted: z.boolean({ error: STATE }),
  })
  .meta({ id: 'SongState' })

const LABEL = 'A kept version needs a name'
export const songRestore = z
  .object({
    baseVersion: z.int({ error: 'Invalid base version' }).positive('Invalid base version'),
    keepAsVersion: z
      .object(
        {
          label: z
            .string({ error: LABEL })
            .min(1, LABEL)
            .max(200, LABEL)
            .trim()
            .refine(label => label !== '', LABEL),
        },
        { error: LABEL }
      )
      .optional(),
  })
  .meta({ id: 'RestoreSong' })
