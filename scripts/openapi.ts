import { readFileSync, writeFileSync } from 'node:fs'
import { OpenAPIHono } from '@hono/zod-openapi'
import { internalRoutes } from '../worker/src/api.ts'

const app = new OpenAPIHono()
const registry = app.openAPIRegistry
registry.registerComponent('securitySchemes', 'session', {
  type: 'apiKey',
  in: 'cookie',
  name: '__Host-chordless_session',
})
registry.registerComponent('securitySchemes', 'bearer', { type: 'http', scheme: 'bearer' })
for (const route of internalRoutes) registry.registerPath(route)
const spec = app.getOpenAPI31Document({
  openapi: '3.1.0',
  info: { title: 'Chordless internal API', version: '0.1.0' },
})
const path = 'docs/openapi.json'
const output = `${JSON.stringify(spec, null, 2)}\n`
if (process.argv.includes('--check')) {
  if (JSON.stringify(JSON.parse(readFileSync(path, 'utf8'))) !== JSON.stringify(spec))
    throw new Error('Run just openapi to update docs/openapi.json')
} else writeFileSync(path, output)
