# Routing

The app is a single page. `index.html` is a shell: a `#view-outlet` that the router fills
with the view for the URL, the menu (`<nav-menu>`) and the media player, which stay
while views come and go, so music carries on when you move around.

Every URL is served the shell (by the service worker, and by the worker's SPA fallback),
and `js/app.ts` starts the router.

## Routes

URLs are paths; the router doesn't use `#hashes` (a lint rule forbids them).

| URL | Route | View |
| --- | --- | --- |
| `/`, `/?shared` (what was shared by link: `{ name: 'home', shared: true }`, its own view) | `home` | `home-view.ts` |
| `/songs`, `/songs?q=<search>`, `/songs?no-lead-sheet` (only the songs with no lead sheet, for a church's admin; with `?q=` too), `/songs/<uuid>` (`?melody` on a song: its lead sheet; `?versions`: the song with its versions open to be managed, which the page takes out of the URL once they are) | `songs` | `library-view.ts` |
| `/songs/<uuid>?clash` (a song changed in two places: which version to use), `/songs?clash` (the songs waiting for that choice: docs/SONG_CLASH.md) | `song-clash` (`songUuid` for one) | `song-clash-view.ts` |
| `/setlist/<id>`, `/setlist/<id>/song/<n>`, `/setlist/<id>/song/<n>?melody` | `setlist` (`songIndex` -1 is the overview; `melody: true` is the song as its lead sheet) | `setlist-view.ts` |
| `/join/<code>` (a church team's invite link: a short code; bare `/join` is where one is typed), `/join/<space id>/<code>` (an older link, which goes on to the church's page) | `join` with `code`, and `teamId` for an older one | `join-view.ts` |
| `/account/church/<id>` (one church: its details, teams, people and invites: docs/CHURCHES.md) | `church` with `churchId` | `church-view.ts` |
| `/account/church/<id>/activity` (what changed in a church's library, for every member: docs/LIBRARY_HISTORY.md) | `church-activity` with `churchId` | `church-activity-view.ts` |
| `/account/space/<id>` (who leads a Personal space's setlists; a team's links to its church: docs/ACCOUNT.md) | `space` with `spaceId` | `space-view.ts` |
| `/sign-in/<id>` (the link in the sign-in email; bare `/sign-in` is the form to ask for one: docs/ACCOUNT.md) | `sign-in` with `linkId` | `sign-in-view.ts` |
| `/s/<id>`, `/s/<id>/song/<n>` (a received share, read-only: docs/SHARING.md) | `share` | `share-view.ts` |
| `/account` (Account and Teams, docs/ACCOUNT.md; `/storage` opens it too), `/account/churches`, `/media`, `/about` (what Chordless is, for someone new to it: a shared setlist's "What is Chordless?" opens it), `/device` (how it is on this device: whether it can be relied on, its version and updates, when it last synced and what waits to be sent (`device-sync.ts`, which only reads), what it keeps, repair), `/contact`, `/speed-test` (times made-up songs on this device: docs/SPEED_TEST.md), `/downloads-test` (a trial by hand, for as long as it is needed: docs/IMPORT_WIZARD.md, "Seeing what was downloaded: a trial"), `/preferences`, `/import-song` (the songs waiting to be imported; `/import-song/<id>`, the steps of one: docs/IMPORT_WIZARD.md; `/import-song?in=<space>&saved=<uuid>:<key>…`, whether to add songs just saved to a setlist; `/import-song?song=<uuid>`, a lead sheet for a song the library has), `/import-setlist` (and `/import-setlist/<id>`, one setlist from email waiting: docs/EMAIL_IMPORT.md) | by name | `*-view.ts` |
| anything else | `not-found` | `not-found-view.ts` |

- `js/app/router.ts` is pure: `matchRoute(url)`, `buildUrl(route)`, and `historyAction(from, to,
  state)`, which says whether a move pushes a history entry, replaces it, or goes back.
  Opening a song from a list or overview pushes; song to song replaces; song to the
  list goes back, if you came from it (the entry we pushed is marked `fromParent`).
- `js/app/app-router.ts` is the runtime: it follows link clicks (including inside shadow DOM)
  and back/forward, loads a view *before* changing the URL (so a failed load can't leave
  the address bar pointing at nothing), swaps views in a view transition, sets the title,
  tells screen readers (an `aria-live` region), and sends a `RouteChangeEvent`.
- `js/views/registry.ts` lists the views by route name; each loads its module when first
  shown. A test checks there is one for every route.
- The route is also a Lit context (`js/app/route-context.ts`) for components that need it.

To move from code, use `goTo(url)` (`js/app/navigation.ts`), not `location`. Links in markup
(`<a href="/songs">`) need nothing: the router follows them. `goTo(url, { fresh: true })` makes the
view afresh even when the route is the one shown: for after the data it reads has changed
(a space removed, say), as the app does not reload for that.

## Views

A view is a custom element extending `PageView` (`js/views/page-view.ts`): light DOM, so
the stylesheet and ids apply; class `view`, so it lays out as a child of `.app-container`.

- The router sets `route` on the view, before it is attached and when the route changes
  *within* the view (another song of the same setlist). React in `willUpdate()`.
- The router removes the view when leaving it. **Undo what the view did outside itself**
  in `disconnectedCallback()`: listeners on `window`/`document`, observers, timers, classes
  on `<body>` (edit mode), and anything it put in the shell (the menu's song list).
  `SetlistPage.dispose()` and `LibraryView` are examples.
- Views own their scrolling: the page itself doesn't scroll.
- **Coming back to a view** with the back or forward button, it should look as it was left.
  What belongs in the URL goes there: the library's search is `/songs?q=...` (typing replaces
  the entry, after a short pause), so it survives reload, links and back with no extra code.
  What doesn't (scroll positions, which years are open) is view state: each history entry has a
  `key`; when a view is left, or the page is hidden, the router asks it for `captureViewState()`
  (something JSON can hold, or nothing) and keeps that against the entry, in memory and in
  `sessionStorage` (the latest 50 entries). When a view is made for that entry again, in
  response to back, forward or a reload, it gets the state as `restoredState`, set before it
  attaches like `route`. A new navigation is a new entry, so starts clean; moving between
  entries of the same view keeps the live view and restores nothing.
  `PageView` keeps the `<main>`'s scroll by default (`restoreScroll()` waits for what the
  view shows to be tall enough); the library keeps its list scroll, the home page the years
  that were opened, and a setlist how far each song was scrolled.

## The media player

`<media-player>` lives in the shell. It shows on setlists, and elsewhere only while
something is playing (`active` attribute, `isActive`). Leaving a setlist sends
`SongChangeEvent(null)`, which clears the *current* song but not the one playing.

**What plays is only stopped by the person, with the stop button** (or Space, its key) (the owner, 2027-01-01). Not by moving to another
song, the overview or another page, not by Escape (which leaves edit mode and closes menus), and not by the page reloading by itself: a page
that needs to (below) asks first while the player is `active` (`js/media/playing.ts`).

It is in the bottom right corner of the page, against both edges, and cannot be moved (since 2026-12-24; before, it floated and was dragged).
Collapsed, it is a translucent tab like the song structure's above it (`edgeTabStyles`), of three keys in a row: expand, play (the song
in view) and stop. Expanded, the deck (the display, the click's and the pads' controls, and the pads for the song in view; the click's "1st" key is the "Emphasise downbeat"
preference itself, for every song) slides up from the bottom of the
page behind those keys, which stay where they are and become its own: there is one play and one stop, always in the same place, and the settings join the key that
collapses it. It is
translucent too, a little less so, and has the theme's colours; on a phone it is as wide as the screen. It has no title bar: the display
has the titles of what is playing and what is next. `--player-room` (`style.css`) is the height the tab takes, which the song's structure
keeps clear of.

The pads' knob goes from nothing to the "Maximum pad volume" setting (half, unless it is changed), so that all of its turn is for the quiet
levels pads are used at. What is kept is how loud they are, not where the knob is: changing the maximum moves the knob, and only makes the
pads quieter if they were above it.

**A song that changes key has no pads** (the owner, 2026-12-30): a pad is in one key, and the app does not know which section is being sung. The pads of the song
before fade out as it starts, the click plays as ever, and the display marks its key ("C!") and says why. No pad is fetched for it and the player offers no pad set for it; one chosen for
it is kept for when it has no key change (`changesKey`, `src/js/chart/key-changes.ts`).

The player is optional: setlist navigation is the core, and the player may be off on an older
device. `js/media/media-player-loader.ts` loads its code only if the device has Web Audio and the
player is on in Preferences (and when it is switched on later); a player that fails to load is
a warning, not an error; and pads are only preloaded when the player and pads are on.
Don't let the setlists depend on it.

## Reloads

The page reloads on purpose to take a new version of the app (the menu's "Update ready" item), and where a view's code cannot be loaded (while the player plays, it offers to instead). Each
has a `biome-ignore lint/plugin` saying why. Anything else that needs to leave the page
is a bug: use `goTo()`.

## Adding a view

1. A `PageView` subclass in `js/views/`, registered with `customElements.define`.
2. An entry in `js/views/registry.ts`, and the route in `js/app/router.ts` if it is new.
3. Teardown for anything it does outside its own elements.
