import { getAvailableKeys } from '../chart/transpose.ts'

/** The key a song goes into a setlist in, until the person says: the one it came with (picked on SongSelect, or a leader's), else its own */
export function startingKey(
  own: string | null | undefined,
  picked: string | null | undefined
): string | null {
  if (!own || !picked) return own || picked || null
  // (what is no key, or is of the other mode, is not one to move the song to)
  const isOne = getAvailableKeys(picked).length > 0 && picked.endsWith('m') === own.endsWith('m')
  return isOne ? picked : own
}
