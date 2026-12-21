import assert from 'node:assert/strict'
import { internalRoutes } from '../worker/src/api.ts'
import type { Env } from '../worker/src/env.ts'
import { handleRequest } from '../worker/src/router.ts'
import { checkAnswer, checkInput } from './api-contract.ts'

// These suites also exercise unsupported methods and unknown paths, which have no contract.
const routes = internalRoutes.map(route => ({
  route,
  pattern: new RegExp(`^${route.path.replace(/\{\w+\}/g, '[^/]+')}$`),
}))
export function contractRequest(request: Request, env: Env) {
  return checked(request, env, false)
}

export function modelRequest(request: Request, env: Env) {
  return checked(request, env, true)
}

async function checked(request: Request, env: Env, model: boolean) {
  const path = new URL(request.url).pathname
  const match = routes.find(
    ({ route, pattern }) => route.method === request.method.toLowerCase() && pattern.test(path)
  )
  if (model) assert.ok(match, `Missing contract for ${request.method} ${path}`)
  // Generated actions can deliberately be invalid. Check the inputs of accepted actions.
  const input = model && request.body ? request.clone() : undefined
  const answer = await handleRequest(request, env, { waitUntil() {} })
  if (match) {
    if (input && answer.ok) checkInput(match.route, await input.json())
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
