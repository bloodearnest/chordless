import { z } from 'zod'
import { errorBody, json, pdfContent } from './api-contract.ts'
import type { LibraryOperation } from './library-api.ts'
import { history } from './library-history.ts'
import { songPdf, stagePdf } from './library-pdf.ts'
import { song } from './library-song-api.ts'

const text = z.string().nullable()
const entry = z
  .strictObject({
    id: z.string(),
    kind: z.string(),
    at: z.string(),
    version: z.int().nullable(),
    batch: text,
    summary: z.record(z.string(), z.unknown()),
    changedChart: z.boolean(),
    contentHash: text,
    actor: z.strictObject({ name: text, me: z.boolean() }).nullable(),
  })
  .meta({ id: 'HistoryEntry' })
const restore = z
  .object({
    baseVersion: z.int().positive(),
    keepAsVariant: z.object({ label: z.string().min(1).max(200) }).optional(),
  })
  .meta({ id: 'RestoreSong' })
const uploadErrors = {
  400: { description: 'Invalid PDF or import parameters', content: errorBody },
  413: { description: 'PDF exceeds 1 MiB', content: errorBody },
  415: { description: 'Expected application/pdf', content: errorBody },
}
const historyPath = '/songs/{songId}/history'
const pdfPath = '/songs/{songId}/pdf'
export const fileOperations: LibraryOperation[] = [
  {
    method: 'get',
    path: historyPath,
    operationId: { libraries: 'listLibrarySongHistory', teams: 'listTeamSongHistory' },
    handler: input => history(input, 'list'),
    fallback: history,
    responses: {
      200: {
        description: 'Up to 200 entries, newest first',
        content: json(z.strictObject({ song, mayRestore: z.boolean(), entries: z.array(entry) })),
      },
    },
  },
  {
    method: 'get',
    path: `${historyPath}/{entryId}`,
    operationId: { libraries: 'readLibrarySongHistory', teams: 'readTeamSongHistory' },
    handler: input => history(input, 'read'),
    fallback: history,
    responses: {
      200: {
        description: 'Chart at this entry',
        content: json(z.strictObject({ id: z.string(), chordpro: z.string() })),
      },
    },
  },
  {
    method: 'post',
    path: `${historyPath}/{entryId}/restore`,
    operationId: { libraries: 'restoreLibrarySong', teams: 'restoreTeamSong' },
    handler: input => history(input, 'restore'),
    fallback: history,
    request: { body: { required: true, content: json(restore) } },
    responses: {
      200: {
        description: 'Restored song and optional saved variant',
        content: json(z.strictObject({ song, variant: song.optional() })),
      },
      400: { description: 'Invalid restore or entry without chart', content: errorBody },
      409: {
        description: 'Song changed elsewhere',
        content: json(z.strictObject({ error: z.string(), current: song })),
      },
    },
  },
  {
    method: 'post',
    path: '/import/pdfs',
    operationId: { libraries: 'stageLibraryPdf', teams: 'stageTeamPdf' },
    handler: stagePdf,
    request: {
      query: z.object({ name: z.string().max(200).optional() }),
      body: { required: true, content: pdfContent },
    },
    responses: {
      ...uploadErrors,
      200: {
        description: 'Staged source and detected chart details',
        content: json(
          z.strictObject({
            stageId: z.string(),
            sizeBytes: z.int(),
            musicxml: text,
            text: z.strictObject({ title: z.string(), textTitle: text, key: text, ccli: text }),
          })
        ),
      },
    },
  },
  {
    method: 'get',
    path: pdfPath,
    operationId: { libraries: 'readLibraryPdf', teams: 'readTeamPdf' },
    handler: input => songPdf(input, 'read'),
    fallback: songPdf,
    responses: { 200: { description: 'Latest source PDF attachment', content: pdfContent } },
  },
  {
    method: 'put',
    path: pdfPath,
    operationId: { libraries: 'putLibraryPdf', teams: 'putTeamPdf' },
    handler: input => songPdf(input, 'write'),
    fallback: songPdf,
    request: {
      query: z.object({
        stage: z
          .string()
          .regex(/^[A-Za-z0-9-]{8,64}$/)
          .optional(),
        import: z
          .string()
          .regex(/^[0-9A-HJKMNP-TV-Z]{26}$/)
          .optional(),
        origin: z
          .string()
          .regex(/^[a-z][a-z0-9-]{0,31}$/)
          .optional(),
        name: z.string().min(1).max(200).optional(),
      }),
      body: {
        description:
          'Required unless stage identifies a PDF staged by this account, or import one of its songs waiting to be imported.',
        content: pdfContent,
      },
    },
    responses: {
      ...uploadErrors,
      200: {
        description: 'Source and lead sheet details',
        content: json(
          z.strictObject({
            sizeBytes: z.int(),
            unchanged: z.boolean(),
            musicxml: text,
            derived: z.record(z.string(), z.unknown()).nullable(),
          })
        ),
      },
    },
  },
]
