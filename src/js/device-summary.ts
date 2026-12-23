import type { StatusShown } from '../components/status-view.ts'
import { t } from './text.ts'

/** What the rows of the This device page found (device-status.ts): each is a row's `state` */
export interface DeviceFacts {
  /** false until the page has asked for them all */
  known: boolean
  offline: string
  update: string
  storage: string
  launch: string
}

/**
 * The answer at the top of the This device page: whether Chordless can be relied on here, or the one thing that
 * most stands in the way. The worst is first: no app offline, then data that was lost, then a sync that has
 * stopped, then data the browser may clear.
 *
 * It says "already on this device" on purpose: the page does not know whether the latest changes were synced.
 */
export function deviceSummary(facts: DeviceFacts): StatusShown & { state: string } {
  if (!facts.known)
    return {
      state: 'checking',
      look: 'none',
      icon: 'clock',
      label: t('device-checking'),
      detail: t('device-checking-detail'),
    }
  if (facts.offline === 'none')
    return {
      state: 'no-offline',
      look: 'bad',
      icon: 'warning',
      label: t('device-no-offline'),
      detail: t('device-no-offline-detail'),
    }
  if (facts.offline !== 'ready')
    return {
      state: 'not-yet',
      look: 'warn',
      icon: 'warning',
      label: t('device-not-yet'),
      detail: t('about-offline-not-yet-detail'),
    }
  if (facts.launch === 'partial')
    return {
      state: 'cleared',
      look: 'bad',
      icon: 'warning',
      label: t('device-cleared'),
      detail: t('device-cleared-detail'),
    }
  if (facts.update === 'retired')
    return {
      state: 'retired',
      look: 'warn',
      icon: 'warning',
      label: t('device-retired'),
      detail: t('device-retired-detail'),
    }
  if (facts.storage === 'best-effort')
    return {
      state: 'unprotected',
      look: 'warn',
      icon: 'warning',
      label: t('device-unprotected'),
      detail: t('device-unprotected-detail'),
    }
  return {
    state: 'ready',
    look: 'good',
    icon: 'check',
    label: t('device-ready'),
    detail: t(facts.update === 'ready' ? 'device-ready-update-detail' : 'device-ready-detail'),
  }
}
