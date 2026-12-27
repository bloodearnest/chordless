/**
 * What the mobile layout test visits (tests/mobile-layout.playwright.ts) and how small it makes the screen. A page, or a
 * route, that is added has to be named here, or say why it cannot be (tests/fluid-layout.node.test.ts checks every route is).
 * This is the "mobile layout" rule of CLAUDE.md, "UI is fluid".
 */

/** Screens the app has to fit, sideways always: the narrowest we hold to (an old iPhone SE), the smallest that runs iOS 17, and a common one */
export const MOBILE_VIEWPORTS = [
  { width: 320, height: 568 },
  { width: 375, height: 667 },
  { width: 390, height: 844 },
] as const

/** A route name, and the address that shows it with the songs seedSetlist makes, or why the test cannot visit it */
export const MOBILE_PAGES: Record<string, string | { exempt: string }> = {
  home: '/',
  songs: '/songs',
  preferences: '/preferences',
  account: '/account',
  churches: '/account/churches',
  'import-song': '/import-song',
  'import-setlist': '/import-setlist',
  about: '/about',
  device: '/device',
  contact: '/contact',
  'speed-test': '/speed-test',
  'downloads-test': '/downloads-test',
  join: '/join',
  media: '/media',
  'sign-in': '/sign-in',
  setlist: '/setlist/seeded-setlist',
  'song-clash': '/songs/song-alphasong?clash',
  church: '/account/church/none',
  'church-activity': '/account/church/none/activity',
  space: '/account/space/none',
  'not-found': '/nowhere',
  share: {
    exempt: 'a share is on the server: its page is the setlist page, which is visited above',
  },
  // (more than the routes: a page that is one route in different states)
  'import-song, for a song of the library': '/import-song?song=song-alphasong',
  'setlist, a song': '/setlist/seeded-setlist/song/0',
  'songs, a song': '/songs/song-alphasong',
}
