import assert from 'node:assert/strict'
import type { RouteConfig } from '@hono/zod-openapi'
import { z } from 'zod'

export function checkInput(route: RouteConfig, body: unknown) {
  if (body !== undefined) {
    const input = route.request?.body?.content?.['application/json']
    assert.ok(input && 'schema' in input && input.schema instanceof z.ZodType)
    input.schema.parse(body)
  }
}

export async function checkAnswer(route: RouteConfig, response: Response) {
  const { operationId } = route
  const status = response.status
  const declared = route.responses[status]
  assert.ok(declared && !('$ref' in declared), `${operationId} returned undeclared HTTP ${status}`)
  if (!declared.content) {
    assert.equal(response.body, null)
    return { data: {}, headers: response.headers }
  }
  const output = declared.content['application/json']
  assert.ok(output && 'schema' in output && output.schema instanceof z.ZodType)
  assert.match(response.headers.get('Content-Type') ?? '', /^application\/json\b/)
  const data = (await response.json()) as Record<string, unknown>
  output.schema.parse(data)
  return { data, headers: response.headers }
}
