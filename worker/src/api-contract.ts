import { z } from 'zod'

export const json = <T extends z.ZodType>(schema: T) => ({ 'application/json': { schema } })
const binary = { schema: { type: 'string' as const, format: 'binary' } }
export const pdfContent = { 'application/pdf': binary }
export const audioContent = { 'audio/mpeg': binary }
export const errorBody = json(z.object({ error: z.string() }).meta({ id: 'ApiError' }))
const security: Record<string, string[]>[] = [{ session: [] }, { bearer: [] }]
export const authenticated = {
  tags: ['internal'],
  security,
  responses: {
    401: { description: 'Sign in first', content: errorBody },
    403: { description: 'Cross-origin request', content: errorBody },
    500: {
      description: 'Internal server error',
      content: json(
        z.object({ error: z.string(), message: z.string() }).meta({ id: 'InternalError' })
      ),
    },
  },
}

export const body = (schema: z.ZodType) => ({ body: { required: true, content: json(schema) } })
export const answer = (description: string, schema: z.ZodType) => ({
  description,
  content: json(schema),
})
export const invalid = { description: 'Invalid request', content: errorBody }

export const conditionalRead = { headers: z.object({ 'If-None-Match': z.string().optional() }) }
export const etagHeaders = { ETag: { schema: { type: 'string' as const } } }
export const syncHeaders = {
  ...etagHeaders,
  'Cache-Control': { schema: { type: 'string' as const, enum: ['private, no-cache'] } },
}
export const varyAuthorization = { schema: { type: 'string' as const, enum: ['Authorization'] } }
