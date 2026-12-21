import assert from 'node:assert/strict'
import { internalRoutes } from '../worker/src/api.ts'
import type { Env } from '../worker/src/env.ts'
import { handleRequest } from '../worker/src/router.ts'
import { checkAnswer } from './api-contract.ts'

// These suites also exercise unsupported methods and unknown paths, which have no contract.
const routes = internalRoutes.map(route => ({
  route,
  pattern: new RegExp(`^${route.path.replace(/\{\w+\}/g, '[^/]+')}$`),
}))
export async function contractRequest(request: Request, env: Env) {
  const path = new URL(request.url).pathname
  const match = routes.find(
    ({ route, pattern }) => route.method === request.method.toLowerCase() && pattern.test(path)
  )
  const answer = await handleRequest(request, env, { waitUntil() {} })
  if (match) {
    const declared = match.route.responses[answer.status]
    assert.ok(
      declared && !('$ref' in declared),
      `${match.route.operationId} returned ${answer.status}`
    )
    if (declared.content && !declared.content['application/json']) {
      assert.deepEqual(Object.keys(declared.content), [answer.headers.get('Content-Type')])
      assert.ok(answer.body)
    } else await checkAnswer(match.route, answer.clone())
  }
  return answer
}
