/* v8 ignore start -- start-up wiring of the whole app: the Playwright tests run it, a unit test cannot load it */
/**
 * The app shell: starts the router, which shows the view for the URL in
 * #view-outlet. The menu and the media player stay while views come and go.
 */
import '../components/nav-menu.ts'
import { AppRouter, RouteChangeEvent } from './app/app-router.ts'
import { appUpdate } from './app/app-update.ts'
import { startFirstUseSetup } from './settings/first-use.ts'
import { apiCompatibility } from './sync/api-compatibility.ts'
import './app/install.ts'
import { maybeAskName } from './account/account-name.ts'
import { listenForLaunches } from './app/launch.ts'
import { goTo, setRouter } from './app/navigation.ts'
import { startMediaPlayer } from './media/media-player-loader.ts'
import { holdReloadWhilePlaying } from './media/playing.ts'
import { holdLibraries, librariesOn, releaseLibraries } from './spaces/library-scope.ts'
import { ensurePersonalSpace } from './spaces/space.ts'
import { afterPaint } from './telemetry/frames.ts'
import { t } from './text.ts'
import { toast } from './toast.ts'
import { views } from './views/registry.ts'

const outlet = document.getElementById('view-outlet')
if (!outlet) throw new Error('The page has no #view-outlet')

const router = new AppRouter({
  outlet,
  announcer: document.getElementById('route-announcer'),
  views,
  holdReload: holdReloadWhilePlaying,
})
setRouter(router)
document.addEventListener(RouteChangeEvent.type, event => {
  document.body.dataset.view = event.route.name
})

// Start before any space sync. The cached page can open while the check is in flight.
apiCompatibility.start()
window.addEventListener('online', () => void apiCompatibility.check())
window.addEventListener('storage', event => {
  if (event.key === apiCompatibility.key && event.newValue === '1')
    apiCompatibility.setRetired(true)
})

// A branch preview starts with the songs of an export, if the dev server has one (docs/PREVIEWS.md); a
// build has none of this: Vite replaces DEV with false and drops the branch
if (import.meta.env?.DEV) {
  await import('./app/preview-seed.ts')
    .then(({ seedFromPreview }) => seedFromPreview())
    .catch(error => console.warn('[Preview] Could not seed from the export:', error))
}

// A device set to use libraries (docs/DEVICE_LIBRARIES.md) makes them, and checks them against the server, before any page
// opens a space
if (librariesOn()) {
  holdLibraries()
  try {
    await import('./spaces/library-start-app.ts').then(({ startLibrariesNow }) =>
      startLibrariesNow()
    )
  } finally {
    // (a start that could not even be loaded must not leave a space waiting for it)
    releaseLibraries()
  }
}

await router.start()
// The page started: boot.js stops waiting for it (and does not send anyone to the repair page)
window.chordlessBooted = true

// Let the first list paint before competing for the network and main thread.
// A blocked read or a background tab must not hold up the rest of startup.
if (router.view?.initialContent) {
  await Promise.race([
    router.view
      .initialContent()
      .then(() => afterPaint())
      .catch(() => undefined),
    new Promise(resolve => setTimeout(resolve, 500)),
  ])
}

// The one-time question of how they read a song, on the home page (now, or once they reach it)
startFirstUseSetup()
// Someone signed in with no name is asked for one (once a visit): a Google sign-in need not say one, an emailed code never does
void maybeAskName()
// Someone who joined a Team and nothing else is given a Personal space now (not on the page of their first invite)
void ensurePersonalSpace().catch(error =>
  console.warn('[Space] Could not make a Personal space:', error)
)
// Optional, and not needed to show the first view, so once the page is idle (a slow device is
// busy with the view and the service worker's first install: Safari has no requestIdleCallback)
if ('requestIdleCallback' in window)
  requestIdleCallback(() => startMediaPlayer(), { timeout: 3000 })
else setTimeout(startMediaPlayer, 1000)
// What the device kept from the last launch (shown on About; sent when reports are on): marks this one
import('./app/storage-survival.ts')
  .then(({ launchReport }) => launchReport())
  .catch(() => undefined)
// Anonymous usage reports, if they are on (docs/OBSERVABILITY.md): the SDK loads now the page is idle
void import('./telemetry/start.ts')
  .then(({ initTelemetry }) => initTelemetry())
  .catch(error => console.warn('[telemetry] could not load', error))
// Whether this device is still signed in: the session cookie, set again for another 400 days (and swapped for the
// refresh token of a device from before it)
void import('./account/google-auth.ts').then(({ confirmSession }) => confirmSession())
// Setlists shared by link are kept only until they end (their songs stay)
void import('./share/share-receiver.ts').then(({ tidySharedWithMe }) => tidySharedWithMe())
// The teams the person is in that this device has not set up (a second device, a new browser)
void import('./spaces/team-memberships.ts').then(({ watchTeamMemberships }) =>
  watchTeamMemberships()
)
void appUpdate.start()
function showRetirement() {
  if (!apiCompatibility.retired) return
  toast(t('api-update-required'), {
    kind: 'error',
    details: t('api-update-required-detail'),
    action: { label: t('api-update-options'), run: () => void goTo('/device') },
  })
}
apiCompatibility.addEventListener('change', showRetirement)
showRetirement()
// Setlists from the person's emails, waiting to be made: told of with a toast and the menu (docs/EMAIL_IMPORT.md)
void import('./import/waiting-imports.ts').then(({ waitingImports }) => waitingImports.start())
// The heavy files the worker did not install (the PDF reader, Verovio): fetched once the page is idle, for offline
void import('./app/precache-deferred.ts').then(({ startDeferredPrecache }) =>
  startDeferredPrecache(navigator.serviceWorker)
)
// While live on a team space, its devices tell each other of changes, to sync at once (live-sync.ts)
void import('./sync/live-sync.ts').then(({ startLiveSync }) => startLiveSync())
// ...and the pages hear of what other tabs of the app write
void import('./data-changes.ts').then(({ listenForOtherTabs }) => listenForOtherTabs())
// Files the system opens with the installed app, and links for its open window
listenForLaunches()
void import('./sync/space-data-runtime.ts').then(({ startSpaceDataSync }) => startSpaceDataSync())
/* v8 ignore stop */
