# Offline use and storage eviction

Status: the install steps on the welcome card are built; the install nag and the recovery below are **plans,
not built**. The TODO has the one-line items.

## The usage to design for

Usage pattern to design for: a dedicated iPad opened every 3 to 4 weeks, often on poor wifi.
So: the app must open offline from its cache (done: the build precaches everything,
tests/built.playwright.ts), data must survive the weeks between (the install nag, below), and
a signed-in session must still work after weeks (test an expired token with
no network: local setlists must still show)

## Safari clears a site's storage

install nag ("install to keep your data on this device"). The welcome card (a new user's home
page) already has an "Install it" step with the reason and the per-platform instructions
(src/js/install.ts has the detection and the Chromium prompt): this is the nag that keeps asking
after that, below. this will be important for a dedicated church
iPad that is only opened when its owner is on the rota (every 3 to 4 weeks). Safari (iOS, and
macOS) deletes a site's script-writable storage (IndexedDB, localStorage, the service worker
and its caches) after 7 days of Safari use without the user interacting with the site (days
the browser is used, not calendar days: a rarely used iPad is not wiped just by sitting idle,
but Safari use on other days counts; WebKit's "Full Third-Party Cookie Blocking and More"
post, 2020; re-checked 2026-12-13: it says a Home Screen web app has its own days-of-use counter and that deleting
its data would be a bug, and the 2023 "Updates to Storage Policy" post separately allows eviction under storage
pressure or long disuse unless storage is persistent, which it grants by heuristic, e.g. for a Home Screen web app) unless the site is added to the Home Screen, which has its
own counter. What is lost: the sign-in, the device's copy of the library, unsynced changes, and what only the device kept; and at
church, with poor wifi, the setlists are gone until the person signs in and the device syncs.
On iOS and iPadOS in a Safari tab (not navigator.standalone) it should INSIST: not a corner
banner that "Not now" dismisses for weeks, but a sheet over the home page that explains the
risk in one line and walks through Share › Add to Home Screen, back each time the app is
opened in Safari until it is installed. Allow "Continue in Safari anyway" for that visit only
(people borrow an iPad, or are mid-rota). Never over a setlist (the home page only). Detect
iOS with the user agent or, for iPadOS (which reports as a Mac), maxTouchPoints > 1.
The platform detection, the Chromium prompt and the instructions already exist in
src/js/install.ts and the welcome card: reuse them. Skip when already installed. Installing
also lets Chrome grant persistent storage.

## Recovering after the storage has been cleared

The first plan for this, a copy of the sign-in kept by the Worker in a cookie and a re-sync of the space from Google
Drive, is **dropped** (2026-12-03): the Drive sync is gone (docs/SYNC_ARCHITECTURE.md), and a space that has moved to
Chordless keeps its data on the server (docs/CENTRAL_STORAGE.md). After an eviction the person signs in again and the
device pulls the library and setlists back. What is lost is what was never synced, and what only the device kept. So the
cure is the sign-in, and the prevention is the nag above and syncing early and often. Whether signing in again after a
wipe should be made easier than it is (the cookie idea would have helped a signed-in session survive) is open; it is an
auth change, to be reviewed with the owner before anything is built.

## Telling whether it was cleared (built)

Each launch leaves a marker (a count and two times) in localStorage and in a small IndexedDB database of
its own, and reads the ones the last launch left (`src/js/storage-survival.ts`). The This device page says
what it found ("Kept between launches": kept, partly cleared, or nothing from an earlier launch), and
with reports on, `chordless.storage.launch` carries it (docs/OBSERVABILITY.md). It was added for a
Safari web app (File, Add to Dock) that opened as a first use every time. A page load is a launch, and
the marker is the app's own: it is not in the databases it checks on, and holds nothing of the person's.
It cannot tell a first launch from everything cleared, so a "nothing from an earlier launch" is worth
reading with what the person says. This is the detection that recovery would start from.

## Restoring the sign-in after a wipe (open: needs an auth review before it is built)

`confirmSession` (`src/js/google-auth.ts`) starts from the device's own sign-in record and says `signed-out` when there is
none, without asking the Worker, so a session cookie the browser still holds is never used after the device's storage is
cleared. The cookie (`worker/src/session-cookie.ts`) is `HttpOnly`, set by the Worker and not script-writable, so the
7-day cap does not apply to it, and it may outlive an eviction. Whether it does on iOS is not known: `chordless.storage.launch`
now says (`.cookie_valid`, `.evicted`) and a trigger watches it. Build the restore only if that shows it happens.

The restore, if built: with no local record, `confirmSession` asks the Worker (the cookie goes with the request); a valid
cookie returns who the person is, the page rebuilds its sign-in record and the sync pulls the library and setlists back;
an invalid or absent one changes nothing. Review points: the cookie is already a bearer credential the browser sends on
every request, so this adds no reach, but a wiped shared or borrowed device would sign in as the last person without
being asked, so it needs a plain "Signed in as X: not you?" with one-tap sign-out.
