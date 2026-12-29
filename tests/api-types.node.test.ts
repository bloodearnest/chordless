/** The page's types of the Worker's API, made from its specification (scripts/api-types.ts) */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { apiTypes, typeOf } from '../scripts/api-types.ts'

describe('the type of a schema', () => {
  for (const [what, schema, type] of [
    ['text that may be null', { type: ['string', 'null'] }, 'string | null'],
    ['a whole number', { type: 'integer' }, 'number'],
    ['one of some values', { type: 'string', enum: ['a', 'b'] }, '"a" | "b"'],
    ['one value', { type: 'number', const: 1 }, '1'],
    ['one that has a name', { $ref: '#/components/schemas/Church' }, "Schemas['Church']"],
    ['either of two', { anyOf: [{ type: 'string' }, { type: 'null' }] }, 'string | null'],
    ['a list', { type: 'array', items: { type: ['string', 'null'] } }, '(string | null)[]'],
    ['a list that is always empty', { type: 'array', items: {}, maxItems: 0 }, 'never[]'],
    [
      'fields, some of which may not be there',
      { type: 'object', properties: { a: { type: 'string' }, 'b-c': {} }, required: ['a'] },
      '{ a: string; "b-c"?: unknown }',
    ],
    [
      'any fields',
      { type: 'object', additionalProperties: { type: 'number' } },
      'Record<string, number>',
    ],
    ['no fields', { type: 'object', additionalProperties: false }, 'Record<string, never>'],
    ['anything', {}, 'unknown'],
  ] as const)
    test(what, () => assert.equal(typeOf(schema as Parameters<typeof typeOf>[0]), type))

  test('is an error where it is not known, and not a guess', () => {
    assert.throws(() => typeOf({ type: 'date' }), /not known: date/)
  })
})

test('a route has what it is given, and what it answers when it works', () => {
  const made = apiTypes({
    components: { schemas: {} },
    paths: {
      '/api/x/{id}': {
        put: {
          parameters: [
            { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'q', in: 'query', schema: { type: 'string' } },
          ],
          requestBody: { content: { 'application/pdf': {} } },
          responses: {
            200: { content: { 'application/json': { schema: { type: 'boolean' } } } },
            204: {},
            304: {},
            400: { content: { 'application/json': { schema: { type: 'string' } } } },
          },
        },
      },
    },
  })
  const [, route] = made.replace(/\s+/g, ' ').split('export interface Api { ')
  assert.equal(
    route,
    '"PUT /api/x/{id}": { params: { id: string } query: { q?: string } body: Blob | undefined answer: boolean | undefined } } '
  )
})
