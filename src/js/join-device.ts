/**
 * What kind of device an invitee is on, for the join page (docs/SPACES.md, "Setting up and joining a team
 * space"): the system, because a phone has a Google account on it and a laptop may not (and a Hotmail
 * user on Android who goes to Google's sign-up lands in the *device's* add-account flow), and whether the
 * page is open in the built-in browser of another app, where Google refuses to sign anyone in. Read from
 * the user agent, as telemetry does (`parseUserAgent`): an iPad says it is a Mac, and its touch points
 * tell it apart.
 */
import { parseUserAgent } from './telemetry/device.ts'

export type JoinOs = 'android' | 'ios' | 'other'

export interface JoinDevice {
  os: JoinOs
  /** The app whose built-in browser this is ("Facebook"), or null for a browser of its own */
  inAppBrowser: string | null
  /**
   * Whether an app installed from this browser keeps its own sign-in and data, apart from the browser's, and a link
   * from another app opens in the browser and never in it: Safari on an iPhone or iPad (the Home Screen) and on a Mac
   * (the Dock). Chrome and Edge (Android or desktop) share the browser's data with the app they install, so what is
   * done in one is done in the other.
   */
  separateApp: boolean
}

/** The apps that open a link in a browser of their own, which Google does not sign anyone in through */
const IN_APP_BROWSERS: [string, RegExp][] = [
  ['Facebook', /FBAN|FBAV|FB_IAB/],
  ['Instagram', /Instagram/],
  ['Line', /\bLine\//],
  ['WeChat', /MicroMessenger/],
  ['Snapchat', /Snapchat/],
  ['TikTok', /musical_ly|BytedanceWebview|TikTok/],
  ['LinkedIn', /LinkedInApp/],
  ['Twitter', /Twitter/],
  // (any Android WebView that says so: an app showing a page inside itself)
  ['another app', /; wv\)/],
]

export function joinDevice(
  userAgent: string = navigator.userAgent,
  touchPoints: number = navigator.maxTouchPoints
): JoinDevice {
  const { os: parsed, browser } = parseUserAgent(userAgent, touchPoints)
  const system = parsed.name
  const os: JoinOs =
    system === 'Android' ? 'android' : system === 'iOS' || system === 'iPadOS' ? 'ios' : 'other'
  const inApp = IN_APP_BROWSERS.find(([, pattern]) => pattern.test(userAgent))
  // (a Mac's Safari: another browser on a Mac shares its data with its apps)
  const separateApp = os === 'ios' || (system === 'macOS' && browser.name === 'Safari')
  return { os, inAppBrowser: inApp ? inApp[0] : null, separateApp }
}
