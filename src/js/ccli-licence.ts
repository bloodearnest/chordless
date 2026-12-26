/**
 * A church's CCLI licence number, as kept for a space (docs/CCLI.md).
 */

/**
 * A CCLI licence number as typed, tidied: spaces and a leading "#" or "CCLI" dropped. Only
 * tidied, never judged (the formats differ by country), and empty if nothing is left.
 */
export function cleanLicence(typed: string | undefined): string {
  return (typed ?? '')
    .replace(/^\s*(ccli)?\s*(licen[cs]e)?\s*(no\.?|number|#)?\s*:?/i, '')
    .replace(/\s+/g, '')
}

/**
 * The church's CCLI licence number that SongSelect puts on a chart it downloads for that church:
 * the `{ccli_license: N}` directive, or the trailer's "CCLI License # N" (also "Licence No. N").
 * Empty where the chart has none.
 */
export function licenceOfChart(chordpro: string): string {
  const directive = /\{\s*ccli_license\s*:\s*([^}\s]+)\s*\}/i.exec(chordpro)
  const trailer = /CCLI®?\s+Licen[cs]e\s*(?:#|No\.?|Number)?\s*:?\s*(\d[\d ]*\d|\d)/i.exec(chordpro)
  return (directive?.[1] ?? trailer?.[1] ?? '').replace(/\s+/g, '')
}

/**
 * Whether a chart carries the CCLI material SongSelect puts on its charts (the license and
 * Song # lines, the footer with the terms of use), which a chart written by hand does not have
 */
export function hasCcliBumph(chordpro: string): boolean {
  return /CCLI Song #|SongSelect|CCLI Licen[cs]e|\{\s*ccli_license/i.test(chordpro)
}
