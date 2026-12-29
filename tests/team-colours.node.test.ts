import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { Space } from '../src/js/data-types.ts'
import { isColour, nextTeamColour, readableOn, TEAM_COLOURS } from '../src/js/spaces/colour.ts'
import { teamColours } from '../src/js/spaces/team-colours.ts'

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

describe('nextTeamColour', () => {
  it('starts with the first colour, and gives the next that the church’s teams do not have', () => {
    assert.equal(nextTeamColour([]), TEAM_COLOURS[0])
    assert.equal(nextTeamColour([TEAM_COLOURS[0]]), TEAM_COLOURS[1])
    assert.equal(nextTeamColour([TEAM_COLOURS[1], null, '#ABCDEF']), TEAM_COLOURS[0])
    assert.equal(nextTeamColour([TEAM_COLOURS[0].toUpperCase()]), TEAM_COLOURS[1])
  })

  it('goes round when every colour is taken', () => {
    assert.equal(nextTeamColour([...TEAM_COLOURS]), TEAM_COLOURS[0])
    assert.equal(nextTeamColour([...TEAM_COLOURS, '#111111']), TEAM_COLOURS[1])
  })
})

describe('readableOn', () => {
  it('is white on a dark colour and black on a light one', () => {
    assert.equal(readableOn('#2477ad'), '#ffffff')
    assert.equal(readableOn('#000000'), '#ffffff')
    assert.equal(readableOn('#ffff00'), '#000000')
    assert.equal(readableOn('#ffffff'), '#000000')
  })

  it('is white for what is not a colour', () => {
    assert.equal(readableOn('red'), '#ffffff')
    assert.equal(readableOn(''), '#ffffff')
  })

  it('reads at 4.5:1 or better on every palette colour, and on the colours a picker may give', () => {
    const luminance = (colour: string) => {
      const [r, g, b] = [1, 3, 5].map(at => {
        const channel = Number.parseInt(colour.slice(at, at + 2), 16) / 255
        return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const contrast = (a: string, b: string) => {
      const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x)
      return (high + 0.05) / (low + 0.05)
    }
    // (the worst case for the better of black and white is about 4.58:1, so any colour reads)
    for (const colour of [...TEAM_COLOURS, '#808080', '#777777', '#767676', '#0000ff', '#ff0000'])
      assert.ok(contrast(colour, readableOn(colour)) >= 4.5, colour)
  })
})
