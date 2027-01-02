import type { RouteConfig } from '@hono/zod-openapi'
import { z } from 'zod'
import { authenticated, body, errorBody, pdfContent } from './api-contract.ts'

export const MAX_PRINT_SONGS = 60
export const printMode = z.enum(['everything', 'as-set'])

// Describe the client's options. The existing reader still defaults unknown
// options and checks the request size before parsing any charts.
export const printChart = z.looseObject({
  title: z.string(),
  parsed: z.looseObject({ sections: z.array(z.unknown()) }),
})
const printJob = z.object({
  mode: printMode,
  songs: z.array(printChart).min(1).max(MAX_PRINT_SONGS),
  blackAndWhite: z.boolean().optional(),
  landscape: z.boolean().optional(),
  columns: z
    .union([z.literal(1), z.literal(2)])
    .optional()
    .describe('Landscape always uses two columns.'),
  setlistName: z.string().optional().describe('Only the first 200 Unicode code points are used.'),
  display: z.looseObject({}).optional(),
})

export const printOperation = {
  ...authenticated,
  method: 'post',
  path: '/api/v2/print/pdf',
  operationId: 'printSetlistPdf',
  request: body(printJob),
  responses: {
    ...authenticated.responses,
    200: {
      description: 'Printed setlist',
      headers: { 'Cache-Control': { schema: { type: 'string', enum: ['private, no-store'] } } },
      content: pdfContent,
    },
    400: { description: 'Invalid JSON, print mode or charts', content: errorBody },
    413: {
      description: 'Declared or received request body exceeds 4,000,000 bytes',
      content: errorBody,
    },
    429: { description: 'Too many PDFs for this account', content: errorBody },
    502: { description: 'Rendering failed or timed out', content: errorBody },
    503: { description: 'Sign-in or PDF rendering unavailable', content: errorBody },
  },
} satisfies RouteConfig
