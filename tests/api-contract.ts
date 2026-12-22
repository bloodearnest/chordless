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
  // A conditional read promises the same headers on the JSON and the bodyless 304.
  if (declared.headers && 'ETag' in declared.headers) {
    for (const [name, header] of Object.entries(declared.headers)) {
      const value = response.headers.get(name)
      assert.ok(value, `${operationId} returned ${status} without ${name}`)
      const schema = 'schema' in header && header.schema
      if (schema && 'enum' in schema && Array.isArray(schema.enum))
        assert.ok(schema.enum.includes(value), `${operationId} returned ${name}: ${value}`)
    }
  }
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
