/** The live channel's rules (worker/src/live-relay.ts), apart from the sockets that carry it */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  CHANGED,
  changedFrame,
  gotoFrame,
  parseChanged,
  parseGoto,
} from '../src/js/live-protocol.ts'
import { judge, judgeSender, tokenFromProtocol } from '../worker/src/live-relay.ts'

describe('tokenFromProtocol', () => {
  test('is the second of the subprotocols a page asked for, after ours', () => {
    assert.equal(tokenFromProtocol('chordless, eyJ.abc.def'), 'eyJ.abc.def')
    assert.equal(tokenFromProtocol('chordless,eyJ.abc.def'), 'eyJ.abc.def')
  })

  test('is none for anything else', () => {
    for (const header of [
      null,
      '',
      'chordless',
      'chordless, ',
      'other, eyJ.abc.def',
      'eyJ.abc.def, chordless',
      'chordless, eyJ.abc.def, more',
    ]) {
      assert.equal(tokenFromProtocol(header), null, String(header))
    }
  })
})

describe('judge', () => {
  test('relays the frame from a writer, an admin or the owner', () => {
    for (const role of ['writer', 'admin', 'owner'] as const) {
      assert.equal(judge(role, CHANGED), 'relay', role)
    }
  })

  test('closes a reader that sends anything', () => {
    assert.deepEqual(judge('reader', CHANGED), { close: 1008, reason: 'Only the sender sends' })
    assert.equal((judge('reader', 'anything') as { close: number }).close, 1008)
  })

  test('closes a message that is not exactly the frame: nothing else is ever relayed', () => {
    for (const message of [
      '',
      '{"type":"changed","setlist":{}}',
      '{"type": "changed"}',
      '{"type":"other"}',
      new ArrayBuffer(8),
    ]) {
      assert.equal((judge('writer', message) as { close: number }).close, 1003)
    }
  })
})

describe('a setlist at its version', () => {
  const frame = changedFrame({ setlist: '01HZ-abc_1', rev: 7 })

  test('is relayed from a writer, and closes a reader that sends it', () => {
    assert.equal(judge('writer', frame), 'relay')
    assert.equal((judge('reader', frame) as { close: number }).close, 1008)
  })

  test('is read back as what it says, and the plain frame as plain', () => {
    assert.deepEqual(parseChanged(frame), { setlist: '01HZ-abc_1', rev: 7 })
    assert.equal(parseChanged(CHANGED), 'plain')
  })

  test('is nothing else: another shape, size or type is closed, not relayed', () => {
    for (const message of [
      '{"type":"changed","setlist":"a","rev":0}',
      '{"type":"changed","setlist":"a","rev":1.5}',
      '{"type":"changed","setlist":"a","rev":"1"}',
      '{"type":"changed","setlist":"","rev":1}',
      '{"type":"changed","setlist":"a b","rev":1}',
      `{"type":"changed","setlist":"${'a'.repeat(65)}","rev":1}`,
      '{"type":"changed","setlist":"a","rev":1,"title":"Amazing Grace"}',
      '{"rev":1,"setlist":"a","type":"changed"}',
      '{"type":"changed","setlist":"a"}',
      '[]',
      'null',
    ]) {
      assert.equal(parseChanged(message), null, message)
      assert.equal((judge('writer', message) as { close: number }).close, 1003, message)
    }
  })
})

describe('a goto frame', () => {
  const frame = gotoFrame({ setlist: 'abc', song: 3 })

  test('is relayed from a writer, closes a reader, and reads back', () => {
    assert.equal(judge('writer', frame), 'relay')
    assert.equal((judge('reader', frame) as { close: number }).close, 1008)
    assert.deepEqual(parseGoto(frame), { setlist: 'abc', song: 3 })
  })

  test('is nothing else: another shape is closed, and a share’s room does not take it', () => {
    for (const message of [
      '{"type":"goto","setlist":"abc","song":-1}',
      '{"type":"goto","setlist":"abc","song":1000}',
      '{"type":"goto","setlist":"abc","song":1.5}',
      '{"type":"goto","setlist":"abc","song":1,"title":"x"}',
      '{"song":1,"setlist":"abc","type":"goto"}',
      '{"type":"goto","setlist":"a b","song":1}',
      '[]',
      'nope',
    ]) {
      assert.equal(parseGoto(message), null, message)
      assert.equal((judge('writer', message) as { close: number }).close, 1003, message)
    }
    assert.equal((judgeSender(true, frame) as { close: number }).close, 1003)
  })
})

describe('a share’s room', () => {
  test('relays the plain frame only: a share says nothing of a setlist’s version', () => {
    assert.equal(judgeSender(true, CHANGED), 'relay')
    const frame = changedFrame({ setlist: 'abc', rev: 2 })
    assert.equal((judgeSender(true, frame) as { close: number }).close, 1003)
    assert.equal((judgeSender(false, CHANGED) as { close: number }).close, 1008)
  })
})
