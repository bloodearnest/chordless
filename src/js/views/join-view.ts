import { html, nothing } from 'lit'
import { keyed } from 'lit/directives/keyed.js'
import '../../components/invite-join.ts'
import type { Route } from '../app/router.ts'
import { PageView } from './page-view.ts'

/** The space and the invite's code, from an older link's fragment: `#<space id>.<code>` */
const OLD_FRAGMENT = /^#?([A-Za-z0-9_-]{8,64})\.([A-Za-z0-9_-]{16,64})$/

/**
 * Where an older invite link goes: the church's page, which joins the person to the church with it. A team invite and a
 * church's are one kind, kept by the Worker for the team (`/api/v2/church-invites/join`), so a link sent before the team was
 * its church's, `/join/<team>/<code>` (or older, `/join#<team>.<code>`), works there too. Null for a link that is not one
 * of those: a short code (`/join/<code>`) or none (`/join`) is the page of this view.
 */
export function churchJoinUrl(route: Route | undefined, fragment: string): string | null {
  const old = OLD_FRAGMENT.exec(fragment)
  const team = route?.name === 'join' && route.teamId ? route.teamId : old?.[1]
  const code = route?.name === 'join' && route.code ? route.code : old?.[2]
  if (!team || !code) return null
  return `/account/churches#${new URLSearchParams({ team, code })}`
}

/**
 * An invite link. A short code, `/join/<code>`, is what an invite's email carries: the page says what it is for and
 * joins the person (`invite-join`), and `/join` alone is where a code is typed. An older link, with its team in it, goes
 * on to the church's page, in place of this one in the history (a page load, not the router's: the invite is in the
 * church page's fragment, which a route does not carry).
 */
export class JoinView extends PageView {
  /** Goes to the church's page (a test gives its own) */
  /* v8 ignore next 2 -- a page load would end the test run: the tests give their own */
  // biome-ignore lint/plugin: the church's page reads the invite from its fragment, which the router drops
  go: (url: string) => void = url => window.location.replace(url)

  override willUpdate(changed: Map<string, unknown>): void {
    if (!changed.has('route')) return
    // biome-ignore lint/plugin: an older invite is the link's fragment (not a route)
    const older = churchJoinUrl(this.route, window.location.hash)
    if (older) this.go(older)
  }

  override render() {
    // biome-ignore lint/plugin: an older invite is the link's fragment (not a route)
    if (churchJoinUrl(this.route, window.location.hash)) return nothing
    const code = this.route?.name === 'join' ? (this.route.code ?? '') : ''
    // (a different code is a different page: it looks its own up)
    return keyed(code, html`<invite-join .code=${code}></invite-join>`)
  }
}
customElements.define('join-view', JoinView)

declare global {
  interface HTMLElementTagNameMap {
    'join-view': JoinView
  }
}
