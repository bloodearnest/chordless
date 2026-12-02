import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { isColour } from '../src/js/colour.ts'
import type { Space } from '../src/js/data-types.ts'
import { TEAM_COLOURS, teamColours } from '../src/js/team-colours.ts'

const space = (id: string, createdDate: string, colour?: string) =>
  ({ id, name: id, createdDate, modifiedDate: createdDate, colour }) as Space

describe('teamColours', () => {
  it('gives the palette in the order the spaces were made', () => {
    const colours = teamColours([space('b', '2026-02-01'), space('a', '2026-01-01')])
    assert.equal(colours.get('a'), TEAM_COLOURS[0])
    assert.equal(colours.get('b'), TEAM_COLOURS[1])
  })

  it('keeps the colour a space was given, and ignores one that is not a colour', () => {
    const colours = teamColours([
      space('a', '2026-01-01', '#112233'),
      space('b', '2026-02-01', 'red'),
    ])
    assert.equal(colours.get('a'), '#112233')
    assert.equal(colours.get('b'), TEAM_COLOURS[1])
  })

  it('goes round the palette when there are more teams than colours', () => {
    const many = Array.from({ length: TEAM_COLOURS.length + 1 }, (_, at) =>
      space(`s${String(at).padStart(2, '0')}`, `2026-01-${String(at + 1).padStart(2, '0')}`)
    )
    assert.equal(teamColours(many).get(many[TEAM_COLOURS.length].id), TEAM_COLOURS[0])
  })

  it('knows a #rrggbb colour', () => {
    assert.equal(isColour('#A0b1C2'), true)
    assert.equal(isColour('#abc'), false)
    assert.equal(isColour(undefined), false)
  })
})
