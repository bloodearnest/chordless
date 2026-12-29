/** Song fields shared by the upload reader and the internal OpenAPI contracts. */
import { z } from 'zod'

const text = z.string().nullable()
const object = z.record(z.string(), z.unknown()).nullable()
export const metadata = z.object({
  songId: z.string().min(1).max(200),
  title: z.string().max(2000),
  ccli: text,
  key: text,
  licence: text,
  isDefault: z.boolean(),
  variantOf: text,
  variantLabel: z.string().max(200),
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
