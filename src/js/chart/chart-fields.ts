import type { ChartMetadata, SongInput } from '../data-types.ts'
/** The song fields that come from its chart's metadata */
export function chartFields(
  metadata: ChartMetadata
): Pick<
  SongInput,
  'author' | 'copyright' | 'key' | 'originalKey' | 'tempo' | 'originalTempo' | 'time'
> {
  return {
    author: metadata.artist || metadata.author || null,
    copyright: metadata.copyright || null,
    key: metadata.key || null,
    originalKey: metadata.key || null, // Preserve imported key for reset
    tempo: metadata.tempo || null,
    originalTempo: metadata.tempo || null, // Preserve imported tempo for reset
    time: metadata.time || null,
  }
}
