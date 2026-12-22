import type { RouteConfig } from '@hono/zod-openapi'
import { z } from 'zod'
import { authenticated, body, errorBody } from './api-contract.ts'
import { MAX_PRINT_SONGS } from './print-pdf.ts'

// Describe the client's options. The existing reader still defaults unknown
// options and checks the request size before parsing any charts.
const chart = z.looseObject({
  title: z.string(),
  parsed: z.looseObject({ sections: z.array(z.unknown()) }),
})
const printJob = z.object({
  mode: z.enum(['everything', 'as-set']),
  songs: z.array(chart).min(1).max(MAX_PRINT_SONGS),
  blackAndWhite: z.boolean().optional(),
  landscape: z.boolean().optional(),
  columns: z
    .union([z.literal(1), z.literal(2)])
    .optional()
    .describe('Landscape always uses two columns.'),
  setlistName: z.string().optional().describe('Only the first 200 UTF-16 code units are used.'),
  display: z.looseObject({}).optional(),
})

export const printOperation = {
  ...authenticated,
  method: 'post',
  path: '/api/print/pdf',
  operationId: 'printSetlistPdf',
  request: body(printJob),
  responses: {
    ...authenticated.responses,
    200: {
      description: 'Printed setlist',
      headers: { 'Cache-Control': { schema: { type: 'string', enum: ['private, no-store'] } } },
      content: { 'application/pdf': { schema: { type: 'string', format: 'binary' } } },
    },
    400: { description: 'Invalid JSON, print mode or charts', content: errorBody },
    413: {
      description: 'Declared length or decoded text length exceeds 4,000,000',
      content: errorBody,
    },
    429: { description: 'Too many PDFs for this account', content: errorBody },
    502: { description: 'Rendering failed or timed out', content: errorBody },
    503: { description: 'Sign-in or PDF rendering unavailable', content: errorBody },
  },
} satisfies RouteConfig
