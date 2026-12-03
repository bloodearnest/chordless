/** A colour as `#rrggbb`: all that is stored or accepted as a team's colour (anything else a stored value holds is ignored) */
export const isColour = (value: unknown): value is string =>
  typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)

/**
 * The colours a new team is given in turn, so that it starts with one that is not its neighbour's: blue, orange, green, purple,
 * rose, ochre, teal, slate. It is not what a person chooses from: an admin picks any colour they like (docs/CHURCH_UI.md).
 */
export const TEAM_COLOURS = [
  '#2477ad',
  '#d0661f',
  '#2f8f5b',
  '#8a4bb0',
  '#c2395f',
  '#8a7410',
  '#1f8f9a',
  '#6b7280',
] as const

/** The first of the palette that none of `used` has, else going round again (the 9th team has the 1st colour, and so on) */
export function nextTeamColour(used: (string | null | undefined)[]): string {
  const taken = new Set(used.filter(isColour).map(colour => colour.toLowerCase()))
  return (
    TEAM_COLOURS.find(colour => !taken.has(colour)) ??
    TEAM_COLOURS[used.length % TEAM_COLOURS.length]
  )
}

/** Black or white, whichever reads better on `colour` (WCAG relative luminance): the text of a tag in a colour chosen freely */
export function readableOn(colour: string): '#000000' | '#ffffff' {
  if (!isColour(colour)) return '#ffffff'
  const [r, g, b] = [1, 3, 5]
    .map(at => Number.parseInt(colour.slice(at, at + 2), 16) / 255)
    .map(channel => (channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4))
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b
  // (white's contrast with it, 1.05 / (L + 0.05), against black's, (L + 0.05) / 0.05)
  return 1.05 / (luminance + 0.05) >= (luminance + 0.05) / 0.05 ? '#ffffff' : '#000000'
}
