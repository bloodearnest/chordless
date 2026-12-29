import { writeMusicXml } from './score-musicxml.ts'
import { readMusicXml } from './score-musicxml-read.ts'
import { FIXES_FIELD, withoutFixes } from './sheet-fixes.ts'

/** A stored lead sheet as it was before a person put it right (docs/CHART_EDITOR.md, "Fixing a mistake"): the same text where nobody has */
export function originalSheet(musicxml: string): string {
  const score = readMusicXml(musicxml)
  return score?.fixes ? writeMusicXml(withoutFixes(score)) : musicxml
}

/** How many of what a person put right in a stored lead sheet could not be put on again, since it was made again */
export const unfitIn = (musicxml: string): number =>
  // (it is read only where there are any)
  musicxml.includes(FIXES_FIELD) ? (readMusicXml(musicxml)?.fixes?.unfit ?? 0) : 0
