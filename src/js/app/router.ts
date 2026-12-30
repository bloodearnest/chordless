/**
 * Routes of the app: parsing a URL into a route, building a URL from one, and
 * deciding how a move between two routes touches the browser history.
 *
 * Pure functions, with no DOM or history access, so they are easy to test and
 * can be shared by the page code and the service worker.
 *
 * A route is a plain object (see Route):
 *   { name: 'home' }                          /
 *   { name: 'home', shared: true }            /?shared: the home page of what was shared by link
 *   { name: 'songs', songUuid?: string, melody?: true }  /songs, /songs/<song uuid> (?melody: the song's melody sheet, not its lyrics)
 *   { name: 'songs', songUuid, versions: true }  /songs/<song uuid>?versions: the song, with its versions open to be managed
 *   { name: 'songs', search: string }        /songs?q=<search>: the list, searched
 *   { name: 'songs', noLeadSheet: true }    /songs?no-lead-sheet: the list, of the songs with no lead sheet (with ?q= too)
 *   { name: 'song-clash', songUuid?: string } /songs/<song uuid>?clash (a song changed in two places: which version to use),
 *                                             /songs?clash (the songs waiting for that choice)
 *   { name: 'preferences' | 'account' | 'import-song' | 'import-setlist' | 'about' | 'device' | 'contact' | 'speed-test' | 'downloads-test' | 'media' }
 *                                             /about is what Chordless is, /device how it is on this device;
 *                                             /account is Account and Teams (/storage still opens it);
 *                                             /join is a team space's invite link
 *   { name: 'import-song', songUuid }        /import-song?song=<song uuid>: a lead sheet for a song of the library
 *   { name: 'import-song', importId }        /import-song/<id>: the steps of a song that waits to be imported. One that came with an
 *                                             emailed setlist, with ?email=<id>&in=<space id>, goes back to that
 *   { name: 'import-song', spaceId, songs }  /import-song?in=<space id>&saved=<song uuid>:<key>…: songs that were just
 *                                             imported, and whether to add them to a setlist (saved-songs.ts)
 *   { name: 'church', churchId }             /account/church/<id>: one church (its details, teams, people, invites)
 *   { name: 'church-activity', churchId }    /account/church/<id>/activity: what changed in its library (docs/LIBRARY_HISTORY.md)
 *   { name: 'space', spaceId }               /account/space/<id>: everything about one space (its people, licence,
 *                                             storage and data); the id is this device's own for it
 *   { name: 'import-setlist', importId }     /import-setlist/<id>: one setlist read from an email, waiting to be
 *                                             checked and made (/import-setlist alone lists them)
 *   { name: 'sign-in', linkId? }             /sign-in/<id>: the link in the sign-in email (a bare /sign-in
 *                                             is the form to ask for one)
 *   { name: 'join', teamId?, code? }         /join/<code>: the invite link itself, a short code (/join alone is
 *                                             where one is typed); /join/<space id>/<code> is an older one's
 *                                             (older still has them in its #fragment, which routes ignore)
 *   { name: 'setlist', setlistId, songIndex, melody?: true } /setlist/<id> (the overview, songIndex -1)
 *                                             /setlist/<id>/song/<n>, and ?melody for the song's melody sheet
 *   { name: 'share', fileId, songIndex }     /s/<id> (a setlist shared by link, songIndex -1 for
 *                                             its overview) and /s/<id>/song/<n>. The key is in the
 *                                             URL's #fragment, which routes ignore.
 *   { name: 'not-found', path }
 */

import { type SavedSongs, savedSongsIn, savedSongsUrl } from '../import/saved-songs.ts'

/** Routes that are a path of their own and nothing else (and the library's list) */
export type PageName =
  | 'home'
  | 'preferences'
  | 'account'
  | 'churches'
  | 'import-song'
  | 'import-setlist'
  | 'about'
  | 'device'
  | 'contact'
  | 'speed-test'
  | 'downloads-test'
  | 'media'

export type Route =
  | { name: PageName }
  | { name: 'home'; shared: true }
  | { name: 'join'; teamId?: string; code?: string }
  | { name: 'sign-in'; linkId?: string }
  | { name: 'import-setlist'; importId: string }
  | { name: 'church'; churchId: string }
  | { name: 'church-activity'; churchId: string }
  | { name: 'space'; spaceId: string }
  | { name: 'import-song'; songUuid?: string }
  | { name: 'import-song'; importId: string; emailId?: string; into?: string }
  | ({ name: 'import-song' } & SavedSongs)
  | {
      name: 'songs'
      songUuid?: string
      search?: string
      noLeadSheet?: true
      melody?: true
      versions?: true
    }
  | { name: 'song-clash'; songUuid?: string }
  | { name: 'setlist'; setlistId: string; songIndex: number; melody?: true }
  | { name: 'share'; fileId: string; songIndex: number }
  | { name: 'not-found'; path: string }

/** Pages that are a path of their own and nothing else. */
const PAGES: Readonly<Record<string, PageName | 'songs' | 'join' | 'sign-in'>> = {
  '/': 'home',
  '/songs': 'songs',
  '/preferences': 'preferences',
  '/account': 'account',
  '/account/churches': 'churches',
  '/import-song': 'import-song',
  '/import-setlist': 'import-setlist',
  '/about': 'about',
  '/device': 'device',
  '/contact': 'contact',
  '/speed-test': 'speed-test',
  '/downloads-test': 'downloads-test',
  '/join': 'join',
  '/media': 'media',
  '/sign-in': 'sign-in',
}

/** Paths that open another page (the Account and Teams page was Storage) */
const ALIASES: Readonly<Record<string, string>> = {
  '/storage': '/account',
  // (where the import page was tried before it took the other's place)
  '/import-queue': '/import-song',
}

const PAGE_PATHS: Record<string, string> = Object.fromEntries(
  Object.entries(PAGES).map(([path, name]) => [name, path])
)

/**
 * Every route name. Each is a view of the app shell (see views/registry.js),
 * which the service worker serves for every URL.
 */
export const ROUTE_NAMES: Route['name'][] = [
  ...Object.values(PAGES),
  'setlist',
  'share',
  'song-clash',
  'church',
  'church-activity',
  'space',
  'not-found',
]

const SONGS_SONG_PATH = /^\/songs\/([^/]+)$/
const SETLIST_PATH = /^\/setlist\/([^/]+)$/
const SETLIST_SONG_PATH = /^\/setlist\/([^/]+)\/song\/(\d+)$/
const JOIN_PATH = /^\/join\/([^/]+)\/([^/]+)$/
const JOIN_CODE_PATH = /^\/join\/([^/]+)$/
const CHURCH_PATH = /^\/account\/church\/([^/]+)$/
const CHURCH_ACTIVITY_PATH = /^\/account\/church\/([^/]+)\/activity$/
const SPACE_PATH = /^\/account\/space\/([^/]+)$/
const SIGN_IN_PATH = /^\/sign-in\/([^/]+)$/
const IMPORT_PATH = /^\/import-(setlist|song|queue)\/([^/]+)$/
const SHARE_PATH = /^\/s\/([^/]+)$/
const SHARE_SONG_PATH = /^\/s\/([^/]+)\/song\/(\d+)$/

/**
 * The clean path for a URL path: no trailing slash, no .html. (Wrangler serves
 * /songs for songs.html, and /index.html is the home page.)
 */
export function normalizePath(pathname: string): string {
  let path = pathname || '/'
  if (path === '/index.html') return '/'
  path = path.replace(/\.html$/, '')
  if (path.length > 1) path = path.replace(/\/+$/, '')
  return path || '/'
}

function decode(part: string): string {
  try {
    return decodeURIComponent(part)
  } catch {
    return part
  }
}

/**
 * Parse a location into a route.
 * @param location a URL string or path, or a Location/URL. Only what the routes above
 *   name is read of the query string; the hash is ignored.
 */
export function matchRoute(location: string | { pathname: string; search?: string }): Route {
  let pathname: string
  let search: string
  if (typeof location === 'string') {
    const url = new URL(location, 'http://chordless.invalid')
    pathname = url.pathname
    search = url.search
  } else {
    pathname = location.pathname
    search = location.search ?? ''
  }
  const normalized = normalizePath(pathname)
  const path = ALIASES[normalized] ?? normalized

  // A song changed in two places is chosen over on a page of its own: /songs/<uuid>?clash, and the list of them, /songs?clash
  if (new URLSearchParams(search).has('clash')) {
    if (path === '/songs') return { name: 'song-clash' }
    const song = path.match(SONGS_SONG_PATH)
    if (song) return { name: 'song-clash', songUuid: decode(song[1]) }
  }

  const page = PAGES[path]
  // The library list can be searched, /songs?q=..., and narrowed to the songs with no lead sheet, /songs?no-lead-sheet
  if (page === 'songs') {
    const params = new URLSearchParams(search)
    const query = params.get('q')
    return {
      name: 'songs',
      ...(query ? { search: query } : {}),
      ...(params.has('no-lead-sheet') ? { noLeadSheet: true } : {}),
    }
  }
  // A lead sheet can be added to a song of the library: /import-song?song=<uuid>
  if (page === 'import-song') {
    const params = new URLSearchParams(search)
    const saved = savedSongsIn(params)
    if (saved) return { name: 'import-song', ...saved }
    const songUuid = params.get('song')
    return songUuid ? { name: 'import-song', songUuid } : { name: 'import-song' }
  }
  // The home page can show what was shared: /?shared
  if (page === 'home' && new URLSearchParams(search).has('shared'))
    return { name: 'home', shared: true }
  if (page === 'join') return { name: 'join' }
  if (page === 'sign-in') return { name: 'sign-in' }
  if (page) return { name: page }

  // A song can be shown as its melody sheet instead of its lyrics: ?melody
  const melody = new URLSearchParams(search).has('melody')
  const librarySong = path.match(SONGS_SONG_PATH)
  if (librarySong) {
    const route = { name: 'songs' as const, songUuid: decode(librarySong[1]) }
    if (new URLSearchParams(search).has('versions')) return { ...route, versions: true }
    return melody ? { ...route, melody: true } : route
  }

  const setlistSong = path.match(SETLIST_SONG_PATH)
  if (setlistSong) {
    const route = {
      name: 'setlist' as const,
      setlistId: decode(setlistSong[1]),
      songIndex: Number(setlistSong[2]),
    }
    return melody ? { ...route, melody: true } : route
  }

  const setlist = path.match(SETLIST_PATH)
  if (setlist) {
    return { name: 'setlist', setlistId: decode(setlist[1]), songIndex: -1 }
  }

  const join = path.match(JOIN_PATH)
  if (join) return { name: 'join', teamId: decode(join[1]), code: decode(join[2]) }
  const joinCode = path.match(JOIN_CODE_PATH)
  if (joinCode) return { name: 'join', code: decode(joinCode[1]) }

  const churchActivity = path.match(CHURCH_ACTIVITY_PATH)
  if (churchActivity) return { name: 'church-activity', churchId: decode(churchActivity[1]) }
  const church = path.match(CHURCH_PATH)
  if (church) return { name: 'church', churchId: decode(church[1]) }

  const space = path.match(SPACE_PATH)
  if (space) return { name: 'space', spaceId: decode(space[1]) }

  const signIn = path.match(SIGN_IN_PATH)
  if (signIn) return { name: 'sign-in', linkId: decode(signIn[1]) }

  const imported = path.match(IMPORT_PATH)
  if (imported) {
    const importId = decode(imported[2])
    if (imported[1] === 'setlist') return { name: 'import-setlist', importId }
    const params = new URLSearchParams(search)
    const [emailId, into] = [params.get('email'), params.get('in')]
    return {
      name: 'import-song',
      importId,
      ...(emailId ? { emailId } : {}),
      ...(into ? { into } : {}),
    }
  }

  const shareSong = path.match(SHARE_SONG_PATH)
  if (shareSong) {
    return { name: 'share', fileId: decode(shareSong[1]), songIndex: Number(shareSong[2]) }
  }

  const share = path.match(SHARE_PATH)
  if (share) return { name: 'share', fileId: decode(share[1]), songIndex: -1 }

  return { name: 'not-found', path }
}

/** The library's list, as it is searched and narrowed */
function listUrl({ search, noLeadSheet }: { search?: string; noLeadSheet?: true }): string {
  const query = [
    ...(search ? [`q=${encodeURIComponent(search)}`] : []),
    ...(noLeadSheet ? ['no-lead-sheet'] : []),
  ]
  return query.length ? `/songs?${query.join('&')}` : '/songs'
}

/** The URL path for a route. The inverse of matchRoute. */
export function buildUrl(route: Route): string {
  switch (route.name) {
    case 'songs':
      if (route.songUuid) {
        const shown = route.versions ? '?versions' : route.melody ? '?melody' : ''
        return `/songs/${encodeURIComponent(route.songUuid)}${shown}`
      }
      return listUrl(route)
    case 'import-song':
      if ('importId' in route) {
        const query = new URLSearchParams({
          ...(route.emailId ? { email: route.emailId } : {}),
          ...(route.into ? { in: route.into } : {}),
        }).toString()
        return `/import-song/${encodeURIComponent(route.importId)}${query && `?${query}`}`
      }
      if ('songs' in route) return savedSongsUrl(route)
      return 'songUuid' in route && route.songUuid
        ? `/import-song?song=${encodeURIComponent(route.songUuid)}`
        : '/import-song'
    case 'song-clash':
      return route.songUuid ? `/songs/${encodeURIComponent(route.songUuid)}?clash` : '/songs?clash'
    case 'setlist': {
      const base = `/setlist/${encodeURIComponent(route.setlistId)}`
      return route.songIndex >= 0
        ? `${base}/song/${route.songIndex}${route.melody ? '?melody' : ''}`
        : base
    }
    case 'share': {
      const base = `/s/${encodeURIComponent(route.fileId)}`
      return route.songIndex >= 0 ? `${base}/song/${route.songIndex}` : base
    }
    case 'not-found':
      return route.path
    case 'home':
      return 'shared' in route ? '/?shared' : '/'
    case 'join':
      if (route.code && route.teamId)
        return `/join/${encodeURIComponent(route.teamId)}/${encodeURIComponent(route.code)}`
      return route.code ? `/join/${encodeURIComponent(route.code)}` : '/join'
    case 'church':
      return `/account/church/${encodeURIComponent(route.churchId)}`
    case 'church-activity':
      return `/account/church/${encodeURIComponent(route.churchId)}/activity`
    case 'space':
      return `/account/space/${encodeURIComponent(route.spaceId)}`
    case 'sign-in':
      return route.linkId ? `/sign-in/${encodeURIComponent(route.linkId)}` : '/sign-in'
    case 'import-setlist':
      return 'importId' in route
        ? `/${route.name}/${encodeURIComponent(route.importId)}`
        : `/${route.name}`
    default: {
      const path = PAGE_PATHS[route.name]
      if (!path) throw new Error(`Unknown route: ${route.name}`)
      return path
    }
  }
}

/** True when two routes are the same place. */
export function sameRoute(a: Route, b: Route): boolean {
  return buildUrl(a) === buildUrl(b)
}

/**
 * Where a route sits in a section of the app that has a list or overview and
 * things inside it: the library (its list, then a song) and a setlist (its
 * overview, then a song). Null for routes that are not in such a section.
 */
function placeOf(route: Route): { section: string; depth: number } | null {
  if (route.name === 'songs') return { section: 'songs', depth: route.songUuid ? 1 : 0 }
  if (route.name === 'setlist') {
    return { section: `setlist:${route.setlistId}`, depth: route.songIndex >= 0 ? 1 : 0 }
  }
  if (route.name === 'share') {
    return { section: `share:${route.fileId}`, depth: route.songIndex >= 0 ? 1 : 0 }
  }
  return null
}

/** True when going from the list/overview of a section into one of its songs */
export function isDescent(from: Route, to: Route): boolean {
  const a = placeOf(from)
  const b = placeOf(to)
  return Boolean(a && b && a.section === b.section && a.depth === 0 && b.depth === 1)
}

/**
 * How moving from one route to another changes the browser history:
 *
 *   'push'     add an entry (going deeper into the app)
 *   'replace'  swap the current entry (a lateral move, or no move at all)
 *   'back'     go back one entry (undoing an earlier push)
 *
 * Within the library or a setlist: from the list/overview into a song pushes;
 * song to song replaces; song to the list/overview goes back if the song was
 * reached from it (the entry we pushed, marked `fromParent` in the history
 * state), and replaces if it was a direct link. Moves between pages push.
 *
 * @param from the current route
 * @param to the target route
 * @param state the current history entry's state
 */
export function historyAction(
  from: Route,
  to: Route,
  state?: { fromParent?: boolean } | null
): 'push' | 'replace' | 'back' {
  if (sameRoute(from, to)) return 'replace'

  const a = placeOf(from)
  const b = placeOf(to)
  if (!a || !b || a.section !== b.section) return 'push'

  if (a.depth === 0 && b.depth === 1) return 'push'
  if (a.depth === 1 && b.depth === 0) return state?.fromParent ? 'back' : 'replace'
  // From song to song
  return 'replace'
}
