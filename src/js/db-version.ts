/** A local IndexedDB database of another version than this code: too new, too old, or upgraded by another window (docs/MIGRATIONS.md) */
import { DB_VERSION } from './release-versions.ts'
import { t } from './text.ts'

/** The database on this device is of a newer version than this code can read (it cannot be downgraded) */
export class DatabaseNewerError extends Error {
  constructor() {
    super('The data on this device is from a newer version of Chordless than this one can read.')
    this.name = 'DatabaseNewerError'
  }
}

/** The database on this device is older than this code upgrades, and there is no sign-in to make it again from the server */
export class DatabaseTooOldError extends Error {
  readonly version: number
  constructor(version: number) {
    super('The data on this device is from a version of Chordless that is too old to be upgraded.')
    this.name = 'DatabaseTooOldError'
    this.version = version
  }
}

let toldDatabaseIsNewer = false
let toldDatabaseIsTooOld = false

/** Say, once, that the data is too old to upgrade, that it is untouched, and what makes it again */
export async function tellDatabaseIsTooOld(): Promise<void> {
  if (toldDatabaseIsTooOld) return
  toldDatabaseIsTooOld = true
  const { toast } = await import('./toast.ts')
  toast(t('toast-db-too-old'), { kind: 'error', details: t('toast-db-too-old-details') })
}

/** Say, once, that the data is newer than the app, and offer to look for a newer app (docs/MIGRATIONS.md) */
export async function tellDatabaseIsNewer(): Promise<void> {
  if (toldDatabaseIsNewer) return
  toldDatabaseIsNewer = true
  const [{ toast }, { appUpdate }] = await Promise.all([
    import('./toast.ts'),
    import('./app/app-update.ts'),
  ])
  toast(t('toast-db-too-new'), {
    kind: 'error',
    details: t('toast-db-too-new-details', { version: DB_VERSION }),
    action: {
      label: t('action-check-for-updates'),
      run: () => void appUpdate.check({ force: true }),
    },
  })
}

/** Say that another window upgraded the data, so that this one, which let go of it, has to be reloaded */
export async function tellDatabaseWasUpgraded(): Promise<void> {
  const [{ toast }, { appUpdate }] = await Promise.all([
    import('./toast.ts'),
    import('./app/app-update.ts'),
  ])
  toast(t('toast-db-updated-elsewhere'), {
    kind: 'error',
    /* v8 ignore next -- reloading the page would end the test run */
    action: { label: t('action-reload'), run: () => appUpdate.apply() },
  })
}
