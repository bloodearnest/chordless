/** A colour as `#rrggbb`: all that is stored or accepted as a team's colour (anything else a stored value holds is ignored) */
export const isColour = (value: unknown): value is string =>
  typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
