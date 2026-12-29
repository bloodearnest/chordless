import assert from 'node:assert/strict'
import { test } from 'node:test'
import { type ClashedSong, ClashTelling, clashToast } from '../src/js/sync/song-clash-telling.ts'

const song = (uuid: string, version = 1, title = `Song ${uuid}`): ClashedSong => ({
  uuid,
  title,
  version,
})

test('songs that wait for a choice are news once, and not at every sync that finds them again', () => {
  const telling = new ClashTelling()
  assert.equal(telling.isNews('sp', [song('a')]), true)
  assert.equal(telling.isNews('sp', [song('a')]), false, 'the same song, found again')
  assert.equal(telling.isNews('sp', [song('a')]), false)
})

test('a song that is new, or whose library version has changed, is news', () => {
  const telling = new ClashTelling()
  telling.isNews('sp', [song('a')])
  assert.equal(telling.isNews('sp', [song('a'), song('b')]), true, 'another song')
  assert.equal(telling.isNews('sp', [song('a'), song('b')]), false)
  assert.equal(
    telling.isNews('sp', [song('a', 2), song('b')]),
    true,
    'the library changed it again'
  )
})

test('a song that was chosen over is forgotten, and is news if it clashes again', () => {
  const telling = new ClashTelling()
  telling.isNews('sp', [song('a'), song('b')])
  assert.equal(telling.isNews('sp', [song('b')]), false, 'one of two chosen over: nothing new')
  assert.equal(telling.isNews('sp', [song('a'), song('b')]), true, 'and it clashes again')
  assert.equal(telling.isNews('sp', []), false, 'nothing waits: nothing to tell')
  assert.equal(telling.isNews('sp', [song('a')]), true)
})

test('each space is told of on its own, and a finished sync of a space lets it be told of again', () => {
  const telling = new ClashTelling()
  assert.equal(telling.isNews('one', [song('a')]), true)
  assert.equal(telling.isNews('two', [song('a')]), true, 'the same uuid in another space')
  assert.equal(telling.isNews('one', [song('a')]), false)
  telling.forget('one')
  assert.equal(telling.isNews('one', [song('a')]), true)
  assert.equal(telling.isNews('two', [song('a')]), false)
})

test('the toast names the song when it is one, and takes the person to its page', () => {
  const went: string[] = []
  const [message, options] = clashToast([song('a b', 1, 'Amazing Grace')], url => went.push(url))
  assert.equal(
    message,
    '"Amazing Grace" was changed in two places. This device keeps its own version until you choose.'
  )
  assert.equal(options.action?.label, 'Choose')
  options.action?.run()
  assert.deepEqual(went, ['/songs/a%20b?clash'])
})

test('the toast counts the songs when they are several, and takes the person to the list', () => {
  const went: string[] = []
  const [message, options] = clashToast([song('a'), song('b'), song('c')], url => went.push(url))
  assert.equal(
    message,
    '3 songs were changed in two places. This device keeps its own versions until you choose.'
  )
  options.action?.run()
  assert.deepEqual(went, ['/songs?clash'])
})
