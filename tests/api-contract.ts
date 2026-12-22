import assert from 'node:assert/strict'
import type { RouteConfig } from '@hono/zod-openapi'
import { z } from 'zod'

export function checkInput(route: RouteConfig, body: unknown) {
  const request = route.request?.body
  if (body === undefined) {
    assert.ok(!request?.required, `${route.operationId} requires a body`)
    return
  }
  const input = request?.content?.['application/json']
  assert.ok(input && 'schema' in input && input.schema instanceof z.ZodType)
  input.schema.parse(body)
}

/** Leave the response available for independent checks of its contents, including streamed files. */
export async function checkAnswer(route: RouteConfig, response: Response) {
  const { operationId } = route
  const { status, headers } = response
  const declared = route.responses[status]
  assert.ok(declared && !('$ref' in declared), `${operationId} returned undeclared HTTP ${status}`)
  const label = `${operationId} returned ${status}`
  let data: Record<string, unknown> = {}
  if (!declared.content) {
    assert.equal(response.body, null, `${label} with an unexpected body`)
  } else {
    const type = headers.get('Content-Type')?.split(';')[0].trim().toLowerCase()
    assert.ok(type && Object.hasOwn(declared.content, type), `${label} with Content-Type ${type}`)
    const output = declared.content[type]
    assert.ok(output && 'schema' in output)
    if (type === 'application/json') {
      assert.ok(output.schema instanceof z.ZodType)
      data = (await response.clone().json()) as Record<string, unknown>
      output.schema.parse(data)
    } else {
      assert.ok(output.schema && 'format' in output.schema && output.schema.format === 'binary')
      assert.ok(response.body, `${label} without a binary body`)
    }
  }

  if (declared.headers) {
    assert.ok(!(declared.headers instanceof z.ZodType))
    for (const [name, header] of Object.entries(declared.headers)) {
      // Google can return a profile without issuing a Chordless session.
      if (
        name === 'Set-Cookie' &&
        (operationId === 'googleSignIn' || operationId === 'linkGoogleAccount') &&
        !data.session
      ) {
        assert.ok(!headers.has(name), `${label} with a cookie but no session`)
        continue
      }
      const value = headers.get(name)
      assert.ok(value, `${label} without ${name}`)
      const schema = 'schema' in header && header.schema
      if (schema && 'enum' in schema && Array.isArray(schema.enum))
        assert.ok(schema.enum.includes(value), `${label} with unexpected ${name}`)
    }
  }
  return { data, headers }
}
