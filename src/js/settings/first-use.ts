import { RouteChangeEvent } from '../app/app-router.ts'
import { matchRoute, type Route } from '../app/router.ts'
import { openDefaultSpace } from '../spaces/all-spaces.ts'
import { hasStoredMusicianType, isSetupDone, markSetupDone } from './preferences.ts'

/**
 * The first-use setup is asked on the setlists home page only. Someone who follows a link (an
 * invite, a sign-in email, a setlist read from an email, a share) lands on a page with something
 * to do, which on an iPhone or iPad may be to open the installed app instead: a welcome on top of
 * that would hide it. They are asked when they first reach home.
 */
export const asksFirstUse = (route: Route): boolean =>
  route.name === 'home' && !('shared' in route && route.shared)

let pending: Promise<void> | null = null
/** The question being asked (it removes itself once answered) */
let asking: HTMLElement | null = null

/**
 * Ask the first-use setup question, once, if this is the home page. Someone who has already chosen
 * a musician type, or has songs or setlists (they were here before this question existed), is not
 * asked.
 */
export function maybeShowFirstUseSetup(): Promise<void> {
  // (a route change while the songs are being counted must not ask twice)
  pending ??= ask().finally(() => {
    pending = null
  })
  return pending
}

async function ask(): Promise<void> {
  if (isSetupDone() || asking?.isConnected) return
  if (!asksFirstUse(matchRoute(window.location))) return
  if (hasStoredMusicianType()) return markSetupDone()
  const db = await openDefaultSpace()
  const [songs, setlists] = await Promise.all([db.getAllSongs(), db.getAllSetlists()])
  if (songs.length > 0 || setlists.length > 0) return markSetupDone()

  await import('../../components/first-use-setup.ts')
  asking = document.createElement('first-use-setup')
  document.body.append(asking)
}

/**
 * Ask now, if this is the home page, or as soon as the user reaches it.
 * @returns a function that stops listening for the home page
 */
export function startFirstUseSetup(): () => void {
  const stop = () => document.removeEventListener(RouteChangeEvent.type, onRoute)
  const onRoute = (event: Event) => {
    if (isSetupDone()) return stop()
    if (asksFirstUse((event as RouteChangeEvent).route)) void maybeShowFirstUseSetup()
  }
  if (isSetupDone()) return stop
  document.addEventListener(RouteChangeEvent.type, onRoute)
  void maybeShowFirstUseSetup()
  return stop
}
