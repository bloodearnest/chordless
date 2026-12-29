/** What a chart's directives say of its song, read and written: the key, and who wrote it, its copyright, tempo and time. The text alone */
import { ChordProParser } from './parser.ts'

/** The key a chart says it is in, if it says */
export function keyOfChart(chordpro: string): string | null {
  return /^\s*\{\s*key\s*:\s*([^}\s]+)\s*\}/im.exec(chordpro)?.[1] ?? null
}

/** The details of a song that its chart says, as directives, and another chart can be given */
export const DETAILS = ['artist', 'copyright', 'tempo', 'time'] as const

/** All of them that a chart says: those, and who arranged it, which is the arrangement's own and is never given to another */
const SAID = [...DETAILS, 'arranger'] as const
export type Details = Partial<Record<(typeof SAID)[number], string>>

/** The details a chart gives: who wrote it, its copyright, tempo and time signature */
export function detailsOf(chordpro: string): Details {
  const { metadata } = new ChordProParser().parse(chordpro)
  const found: Details = {}
  for (const name of SAID) {
    const value = String(
      (name === 'artist' ? metadata.artist || metadata.author : metadata[name]) ?? ''
    ).trim()
    if (value) found[name] = value
  }
  return found
}

/** The directive that says a detail (who wrote it may be said by `artist` or `author`) */
const directive = (name: (typeof SAID)[number]) =>
  new RegExp(`^\\s*\\{\\s*(?:${name === 'artist' ? 'artist|author' : name})\\s*:.*\\}\\s*$`, 'i')

/**
 * The chart with these details: one it has already is given the new value, one it lacks is added
 * as a directive under the title line (or at the top when there is none)
 */
export function withDetails(chordpro: string, details: Details): string {
  const lines = chordpro.split('\n')
  const added: string[] = []
  for (const name of SAID) {
    if (!details[name]) continue
    const line = `{${name}: ${details[name]}}`
    const at = lines.findIndex(each => directive(name).test(each))
    if (at >= 0) lines[at] = line
    else added.push(line)
  }
  const title = lines.findIndex(line => /^\s*\{\s*title\s*:/i.test(line))
  lines.splice(title + 1, 0, ...added)
  return lines.join('\n')
}
