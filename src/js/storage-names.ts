/**
 * What this device's localStorage has by the names of before January 2027 is given today's (old-names.ts), once, when the app starts. Whatever
 * reads any of it imports this file, so that it is done before the first read.
 */
import { settingNow, stateNow } from './old-names.ts'

const FONT = { was: 'font_annotations', is: 'font_cues' }

/** What is under this key, by today's names; null where it is that already */
function now(key: string, text: string): string | null {
  if (key.startsWith('chart_colours_')) {
    const value = settingNow(key, text)
    return value === text ? null : value
  }
  // (read only where there can be one: there is a state for every setlist that was ever opened)
  if (!key.startsWith('state-') || !/"(annotations|notes)":/.test(text)) return null
  const state = JSON.parse(text)
  const named = stateNow(state)
  return named === state ? null : JSON.stringify(named)
}

export function renameStored(
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
  keys: string[]
): void {
  for (const key of keys) {
    try {
      const text = storage.getItem(key)
      if (text === null) continue
      if (key === FONT.was) {
        if (storage.getItem(FONT.is) === null) storage.setItem(FONT.is, text)
        storage.removeItem(key)
        continue
      }
      const named = now(key, text)
      if (named !== null) storage.setItem(key, named)
    } catch (error) {
      // (one that cannot be read or saved stays as it is, and never stops the others or the app)
      console.error(`Failed to rename what is kept in ${key}:`, error)
    }
  }
}

try {
  renameStored(localStorage, Object.keys(localStorage))
} catch {
  // (no storage, or none that may be used)
}
