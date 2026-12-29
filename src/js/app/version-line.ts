import { t } from '../text.ts'
import type { RunningVersion } from './app-update.ts'

/** "Version 2026.12.23.3, released 23 December 2026", or as much of it as is known */
export function versionLine(running: RunningVersion | null): string {
  if (!running) return t('about-version-unknown')
  const date = running.released ? new Date(running.released) : null
  if (!date || Number.isNaN(date.getTime())) return t('about-version', { version: running.version })
  return t('about-version-released', {
    version: running.version,
    date: date.toLocaleDateString(undefined, {
      timeZone: running.buildId ? 'UTC' : undefined,
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }),
  })
}
