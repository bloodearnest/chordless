import type { StatusShown } from '../../components/status-view.ts'
import { getBlob } from '../account/auth-db.ts'
import type { Space } from '../data-types.ts'
import { listSpaces } from '../spaces/space.ts'
import { t } from '../text.ts'
import { deliveryFor, readDelivery } from './background-setlists.ts'

interface Tags {
  getTags(): Promise<string[]>
}
interface Managers {
  sync?: Tags
  periodicSync?: Tags
}
type Mode = 'upload' | 'refresh'
type State = 'enabled' | 'available' | 'off' | 'unknown' | 'signed-out' | 'unsupported'
function row(state: State, label: string, detail: string): StatusShown & { state: State } {
  return {
    state,
    label,
    detail,
    look: state === 'enabled' ? 'good' : 'none',
    icon: state === 'enabled' ? 'check' : 'clock',
  }
}

/** Inspect existing registrations only. Reading This device must never arm a sync or prompt. */
export async function backgroundStatus(
  registration: () => Promise<Managers | undefined> = async () =>
    (await navigator.serviceWorker?.getRegistration()) as Managers | undefined,
  permission: (name: string) => Promise<string> = async name =>
    (await navigator.permissions.query({ name: name as PermissionName })).state,
  auth: () => Promise<{ updated_at: string } | undefined> = getBlob,
  spaces: () => Promise<Space[]> = listSpaces
) {
  const unavailable = () =>
    row('unsupported', t('device-background-off'), t('device-background-unsupported'))
  try {
    const worker = await registration()
    if (!worker?.sync && !worker?.periodicSync) return unavailable()
    const signIn = await auth()
    if (!signIn)
      return row('signed-out', t('device-sync-signed-out'), t('device-background-signed-out'))
    const current = await spaces()
    async function check(manager: Tags | undefined, mode: Mode) {
      if (!manager) return 'off'
      try {
        const state = await permission(
          mode === 'upload' ? 'background-sync' : 'periodic-background-sync'
        )
        if (state !== 'granted') return 'off'
        const tags = await manager.getTags()
        for (const tag of tags) {
          const saved = readDelivery(tag)
          if (!saved || saved.authUpdatedAt !== signIn?.updated_at) continue
          const space = current.find(item => item.id === saved.spaceId)
          const live = space && deliveryFor(space, saved.account, saved.authUpdatedAt, mode)
          if (live && live.libraryId === saved.libraryId && live.teamId === saved.teamId)
            return 'enabled'
        }
        return mode === 'upload' ? 'available' : 'off'
      } catch {
        return 'unknown'
      }
    }
    const [upload, refresh] = await Promise.all([
      check(worker.sync, 'upload'),
      check(worker.periodicSync, 'refresh'),
    ])
    if (upload === 'unknown' || refresh === 'unknown')
      return row('unknown', t('device-background-unknown'), t('device-background-unknown-detail'))
    const enabled = upload === 'enabled' || refresh === 'enabled'
    const sending =
      upload === 'enabled'
        ? t('device-background-queued')
        : upload === 'available'
          ? t('device-background-uploads')
          : t('device-background-no-uploads')
    const receiving =
      refresh === 'enabled' ? t('device-background-refresh') : t('device-background-no-refresh')
    const state = enabled ? 'enabled' : upload === 'available' ? 'available' : 'off'
    return row(
      state,
      enabled
        ? t('device-background-enabled')
        : upload === 'available'
          ? t('device-background-available')
          : t('device-background-off'),
      `${sending} ${receiving}`
    )
  } catch {
    return row('unknown', t('device-background-unknown'), t('device-background-unknown-detail'))
  }
}
