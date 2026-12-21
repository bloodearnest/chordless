import { z } from 'zod'

export const json = <T extends z.ZodType>(schema: T) => ({ 'application/json': { schema } })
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
