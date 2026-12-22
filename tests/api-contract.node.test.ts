import assert from 'node:assert/strict'
import { test } from 'node:test'
import { internalRoutes } from '../worker/src/api.ts'
import { checkAnswer, checkInput } from './api-contract.ts'

function operation(id: string) {
  const route = internalRoutes.find(route => route.operationId === id)
  assert.ok(route, id)
  return route
}

test('contract checks distinguish a missing required body from an optional cookie renewal body', () => {
  checkInput(operation('renewSessionCookie'), undefined)
  assert.throws(() => checkInput(operation('renameAccount'), undefined), /renameAccount/)
})

test('contract checks accept JSON parameters but reject a different media type with a JSON prefix', async () => {
  const account = operation('getAccount')
  const response = (type: string) =>
    new Response('{"error":"Sign in first"}', { status: 401, headers: { 'Content-Type': type } })
  await checkAnswer(account, response('application/json; charset=utf-8'))
  await assert.rejects(
    checkAnswer(account, response('application/json-patch+json')),
    /Content-Type/
  )
})

test('contract checks enforce the session cookie even when the JSON is valid', async () => {
  await assert.rejects(
    checkAnswer(operation('renewSessionCookie'), Response.json({ signed_in: true })),
    /Set-Cookie/
  )
})

test('contract checks enforce PDF cache policy and leave binary bodies available to callers', async () => {
  const print = operation('printSetlistPdf')
  const pdf = (policy: string) =>
    new Response('PDF', {
      headers: { 'Content-Type': 'application/pdf', 'Cache-Control': policy },
    })
  await assert.rejects(checkAnswer(print, pdf('public')), /Cache-Control/)
  const response = pdf('private, no-store')
  await checkAnswer(print, response)
  assert.equal(await response.text(), 'PDF')
})

test('a pad download needs both the declared audio type and a stream', async () => {
  const pad = operation('readTeamPad')
  const download = (type: string, body: string | null) =>
    new Response(body, { headers: { 'Content-Type': type } })
  await assert.rejects(checkAnswer(pad, download('application/pdf', 'PDF')), /Content-Type/)
  await assert.rejects(checkAnswer(pad, download('audio/mpeg', null)), /binary body/)
})
