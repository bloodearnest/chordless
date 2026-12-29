/**
 * The colour each team's setlists are tagged with on the home page. A team has the one it was
 * given (`Space.colour`, kept on this device), else the next from the palette in the order the
 * spaces were made, so a new team always gets a colour that is not its neighbour's.
 *
 * The colour is only ever the tag's fill: the name is always shown as text, so nobody depends on
 * telling colours apart. A church team's colour is set when it is made (`nextTeamColour`, in the
 * Worker) and an admin may change it to any colour; the palette here is the fallback for the
 * Personal space and for a team made before there was a colour.
 */

import type { Space } from '../data-types.ts'
import { isColour, TEAM_COLOURS } from './colour.ts'
import { bySpaceAge } from './default-space.ts'

/** The colour of the setlists received by link: none of a team's */
export const SHARED_COLOUR = '#6b7280'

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
