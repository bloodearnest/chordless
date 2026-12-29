import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { boxLabel, partName, rowNames } from '../src/js/chart/section-label.ts'

describe('rowNames', () => {
  it('leaves a box with one row of words its own name', () => {
    assert.deepEqual(rowNames('CHORUS 1 & 2', 1), ['CHORUS 1 & 2'])
    assert.deepEqual(rowNames('INTRO', 0), ['INTRO'])
  })

  it('names each row of a box named for as many sections by its own', () => {
    assert.deepEqual(rowNames('VERSE 2 & 3', 2), ['VERSE 2', 'VERSE 3'])
    assert.deepEqual(rowNames('VERSE 1 - 3', 3), ['VERSE 1', 'VERSE 2', 'VERSE 3'])
    assert.deepEqual(rowNames('CHORUS 1a, 1b', 2), ['CHORUS 1a', 'CHORUS 1b'])
  })

  it('numbers the rows of a box with no number', () => {
    assert.deepEqual(rowNames('VERSE', 3), ['VERSE 1', 'VERSE 2', 'VERSE 3'])
  })

  it('says which row it is, as a note, where the box has a number or a letter, or names another number of sections', () => {
    assert.deepEqual(rowNames('VERSE 2', 2), ['VERSE 2 (1)', 'VERSE 2 (2)'])
    assert.deepEqual(rowNames('BRIDGE A', 2), ['BRIDGE A (1)', 'BRIDGE A (2)'])
    assert.deepEqual(rowNames('VERSE 1 & 2', 3), [
      'VERSE 1 & 2 (1)',
      'VERSE 1 & 2 (2)',
      'VERSE 1 & 2 (3)',
    ])
  })
})

describe('partName', () => {
  it('writes a part as a label of its own', () => {
    const names = (label: string) => boxLabel(label).parts.map(partName)
    assert.deepEqual(names('Bridge A'), ['Bridge A'])
    assert.deepEqual(names('Chorus 1b / 2'), ['Chorus 1b', 'Chorus 2'])
    assert.deepEqual(names('Intro / Turnaround'), ['Intro', 'Turnaround'])
  })
})
