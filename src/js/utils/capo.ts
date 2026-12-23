/** A capo as a whole fret from 0 to 11; anything that isn't a number is no capo */
export function normalizeCapo(value: unknown): number {
  // (of an object, Number() asks for its text, which a stored one may not have: it throws)
  const fret = typeof value === 'number' || typeof value === 'string' ? Number(value) : 0
  if (!Number.isFinite(fret) || fret <= 0) return 0
  return Math.min(Math.round(fret), 11)
}
