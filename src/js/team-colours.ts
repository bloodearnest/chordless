/**
 * The colour each team's setlists are tagged with on the home page. A team has the one it was
 * given (`Space.colour`, kept on this device), else the next from the palette in the order the
 * spaces were made, so a new team always gets a colour that is not its neighbour's.
 *
 * The colour is only ever a tint and a dot beside the team's name: the name is always shown as
 * text, so nobody depends on telling colours apart.
 */
import type { Space } from './data-types.ts'
import { bySpaceAge } from './default-space.ts'

/** Colours that read apart from each other, light or dark: blue, orange, green, purple, rose, ochre, teal, slate */
export const TEAM_COLOURS = [
  '#2477ad',
  '#d0661f',
  '#2f8f5b',
  '#8a4bb0',
  '#c2395f',
  '#a28a1a',
  '#1f8f9a',
  '#6b7280',
] as const

/** The colour of the setlists received by link: none of a team's */
export const SHARED_COLOUR = '#6b7280'

/** A colour as `#rrggbb`, which is all the picker offers (anything else a stored value holds is ignored) */
export const isColour = (value: unknown): value is string =>
  typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)

/** Each space's colour: the one it was given, else the palette in the order the spaces were made */
export function teamColours(spaces: Space[]): Map<string, string> {
  const colours = new Map<string, string>()
  const ordered = [...spaces].sort(bySpaceAge)
  ordered.forEach((space, at) => {
    colours.set(
      space.id,
      isColour(space.colour) ? space.colour : TEAM_COLOURS[at % TEAM_COLOURS.length]
    )
  })
  return colours
}
