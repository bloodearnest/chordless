import { buildUrl, matchRoute } from '../app/router.ts'

/** The permanent address of a setlist, optionally granting temporary guest access. */
export function setlistLink(origin: string, setlistId: string, shareId?: string): string {
  const path = buildUrl({ name: 'setlist', setlistId, songIndex: -1 })
  return `${origin}${path}${shareId ? `#${shareId}` : ''}`
}

export function guestShareId(fragment: string): string | undefined {
  return /^#(sh_[A-Za-z0-9_-]{22})$/.exec(fragment)?.[1]
}

/** Only accept setlist links from this installation of Chordless. Keep legacy share keys intact. */
export function pastedSetlistLink(value: string, origin: string): URL | null {
  if (!value.trim()) return null
  try {
    const url = new URL(value.trim(), origin)
    const route = matchRoute(url)
    if (url.origin !== origin || (route.name !== 'setlist' && route.name !== 'share')) return null
    return url
  } catch {
    return null
  }
}
