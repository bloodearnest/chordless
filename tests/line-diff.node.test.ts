import assert from 'node:assert/strict'
import { test } from 'node:test'
import { lineDifferences } from '../src/js/chart/line-diff.ts'

test('texts that are the same have nothing different', () => {
  assert.deepEqual(lineDifferences('a\nb\nc', 'a\nb\nc'), { onlyInFirst: [], onlyInSecond: [] })
  assert.deepEqual(lineDifferences('', ''), { onlyInFirst: [], onlyInSecond: [] })
})

test('a line added to one side is only in that side', () => {
  assert.deepEqual(lineDifferences('a\nb', 'a\nx\nb'), { onlyInFirst: [], onlyInSecond: ['x'] })
  assert.deepEqual(lineDifferences('a\nx\nb', 'a\nb'), { onlyInFirst: ['x'], onlyInSecond: [] })
})

test('a line that was changed is gone from one side and new in the other', () => {
  assert.deepEqual(
    lineDifferences('[G]Amazing grace\nhow sweet', '[G]Amazing grace\nhow sweet the sound'),
    {
      onlyInFirst: ['how sweet'],
      onlyInSecond: ['how sweet the sound'],
    }
  )
})

test('blank lines and the spaces at the end of a line say nothing', () => {
  assert.deepEqual(lineDifferences('a\n\n\nb  \n', 'a\nb'), { onlyInFirst: [], onlyInSecond: [] })
})

test('the differences are in the order the lines are in', () => {
  const found = lineDifferences('1\n2\n3\n4\n5', '1\nB\n3\nD\n5')
  assert.deepEqual(found, { onlyInFirst: ['2', '4'], onlyInSecond: ['B', 'D'] })
})

test('a line that moved is not different, and one repeated in one side only is', () => {
  assert.deepEqual(lineDifferences('chorus\nverse', 'verse\nchorus'), {
    onlyInFirst: ['chorus'],
    onlyInSecond: ['chorus'],
  })
  const repeated = lineDifferences('a\nb\nb', 'a\nb')
  assert.deepEqual(repeated, { onlyInFirst: ['b'], onlyInSecond: [] })
})

test('a text too long to compare in order is compared by how many times each line is in it', () => {
  const long = Array.from({ length: 3001 }, (_, index) => `line ${index}`)
  const changed = [...long.slice(0, 3000), 'a different last line']
  assert.deepEqual(lineDifferences(long.join('\n'), changed.join('\n')), {
    onlyInFirst: ['line 3000'],
    onlyInSecond: ['a different last line'],
  })
  // (and with a line twice on one side and once on the other)
  const twice = [...long, 'line 5']
  assert.deepEqual(lineDifferences(twice.join('\n'), long.join('\n')), {
    onlyInFirst: ['line 5'],
    onlyInSecond: [],
  })
})
