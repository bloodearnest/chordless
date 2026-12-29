import { readFileSync, writeFileSync } from 'node:fs'
import { OpenAPIHono } from '@hono/zod-openapi'
import { internalRoutes } from '../worker/src/api.ts'
import { apiTypes, type Spec } from './api-types.ts'

const app = new OpenAPIHono()
const registry = app.openAPIRegistry
registry.registerComponent('securitySchemes', 'session', {
  type: 'apiKey',
  in: 'cookie',
  name: '__Host-chordless_session',
})
registry.registerComponent('securitySchemes', 'bearer', { type: 'http', scheme: 'bearer' })
for (const route of internalRoutes) registry.registerPath(route)
const made = app.getOpenAPI31Document({
  openapi: '3.1.0',
  info: { title: 'Chordless internal API', version: '0.1.0' },
})
// (any other field may be there: `{}` says it as `true` does, and `just openapi-compat` takes the first for a narrower one)
const spec = JSON.parse(
  JSON.stringify(made, (key, value) =>
    key === 'additionalProperties' && value && !Object.keys(value).length ? true : value
  )
) as typeof made
const path = 'docs/openapi.json'
const output = `${JSON.stringify(spec, null, 2)}\n`
// The page's types of the same (src/js/account/call-api.ts). Compared without white space, commas or brackets, which are the formatter's
const typesPath = 'src/js/account/api-types.ts'
const types = apiTypes(spec as unknown as Spec)
const bare = (text: string) => text.replace(/[\s;()|]/g, '').replaceAll('"', "'")
if (process.argv.includes('--check')) {
  if (JSON.stringify(JSON.parse(readFileSync(path, 'utf8'))) !== JSON.stringify(spec))
    throw new Error('Run just openapi to update docs/openapi.json')
  if (bare(readFileSync(typesPath, 'utf8')) !== bare(types))
    throw new Error(`Run just openapi to update ${typesPath}`)
} else {
  writeFileSync(path, output)
  writeFileSync(typesPath, types)
}
