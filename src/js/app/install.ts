/**
 * Installing Chordless to the home screen (or dock): which way this browser offers, and the
 * Chromium install prompt, which is only fired once, early, so it is caught as the app starts
 * (app.ts imports this) and kept until something asks for it.
 */

/** How the user can install the app here, if at all */
export type InstallMode =
  /** Already running as an installed app */
  | 'installed'
  /** A browser tab, on a device that has the app installed (Chrome, Edge: they then have no prompt) */
  | 'elsewhere'
  /** The browser has an install prompt to show (Chrome, Edge) */
  | 'prompt'
  /** iPhone and iPad: Share, then Add to Home Screen (there is no API) */
  | 'ios'
  /** Safari on a Mac: File, then Add to Dock (there is no API) */
  | 'mac-safari'
  /** No way to install from here that we know of (Firefox, say) */
  | 'none'

/** What the mode is worked out from, so it can be tested */
export interface InstallEnvironment {
  standalone: boolean
  hasPrompt: boolean
  /** The browser says the app is installed on this device */
  installedHere: boolean
  userAgent: string
  maxTouchPoints: number
}

/** Chromium's install prompt event (not in the DOM types) */
interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

/** An iPhone or iPad (iPadOS reports itself as a Mac, but a Mac has no touch screen) */
function isIos({ userAgent, maxTouchPoints }: InstallEnvironment): boolean {
  return /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)
}

/**
 * Whether this is the installed app on an iPhone or iPad. Its web view has no print window (`window.print()` does
 * nothing there), where the same page in a Safari tab prints: a setlist is printed another way (docs/PRINTING.md)
 */
export function isIosApp(env: InstallEnvironment): boolean {
  return env.standalone && isIos(env)
}

export function installModeFor(env: InstallEnvironment): InstallMode {
  if (env.standalone) return 'installed'
  // (a prompt is only offered while the app is not installed, so it is the newer word of the two)
  if (env.hasPrompt) return 'prompt'
  if (env.installedHere) return 'elsewhere'
  const { userAgent } = env
  if (isIos(env)) return 'ios'
  const isSafari =
    /Safari\//.test(userAgent) && !/Chrome|Chromium|CriOS|Edg|OPR|Firefox|FxiOS/.test(userAgent)
  if (/Macintosh/.test(userAgent) && isSafari) return 'mac-safari'
  return 'none'
}

/** Fired on window when the mode may have changed (the prompt arrived, or the app was installed) */
export const INSTALL_CHANGE_EVENT = 'chordless:install-change'

let deferredPrompt: BeforeInstallPromptEvent | null = null
let installedHere = false

window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault()
  deferredPrompt = event as BeforeInstallPromptEvent
  installedHere = false
  window.dispatchEvent(new Event(INSTALL_CHANGE_EVENT))
})

window.addEventListener('appinstalled', () => {
  deferredPrompt = null
  installedHere = true
  window.dispatchEvent(new Event(INSTALL_CHANGE_EVENT))
})

/** Lists the installed apps the manifest names in `related_applications`: this one (not in the DOM types) */
interface RelatedAppsNavigator {
  getInstalledRelatedApps?(): Promise<unknown[]>
}

/**
 * Ask the browser whether the app is installed on this device. A tab is not told any other way: what it sees is only
 * that no prompt comes, as in a browser that cannot install. Chrome and Edge answer (Android, and from version 140 on
 * a computer), and only if the manifest names the app by its full id, so not at another address than the real one.
 */
export async function checkInstalledHere(
  browser: RelatedAppsNavigator = navigator as RelatedAppsNavigator
): Promise<void> {
  try {
    const apps = await browser.getInstalledRelatedApps?.()
    if (!apps?.length) return
  } catch (error) {
    // (it refuses in a frame, say)
    console.warn('Could not ask whether the app is installed:', error)
    return
  }
  installedHere = true
  window.dispatchEvent(new Event(INSTALL_CHANGE_EVENT))
}
void checkInstalledHere()

function currentEnvironment(): InstallEnvironment {
  return {
    standalone:
      window.matchMedia('(display-mode: standalone)').matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true,
    hasPrompt: deferredPrompt !== null,
    installedHere,
    userAgent: navigator.userAgent,
    maxTouchPoints: navigator.maxTouchPoints,
  }
}

export function currentInstallMode(): InstallMode {
  return installModeFor(currentEnvironment())
}

/** Whether this is the installed app on an iPhone or iPad (`isIosApp`) */
export function runningAsIosApp(): boolean {
  return isIosApp(currentEnvironment())
}

/** Show the browser's install prompt. @returns whether the user accepted */
export async function promptInstall(): Promise<boolean> {
  const prompt = deferredPrompt
  if (!prompt) return false
  // It can be used once
  deferredPrompt = null
  await prompt.prompt()
  const { outcome } = await prompt.userChoice
  window.dispatchEvent(new Event(INSTALL_CHANGE_EVENT))
  return outcome === 'accepted'
}
