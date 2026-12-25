# Sharing a setlist by link

A leader can let someone with no account read one setlist, with its songs, from a link or a QR code. The link always shows the setlist as it is now. (Sharing with a
team is membership of a church: CHURCHES.md. Links made in the Google Drive era, `/s/<file id>#<key>`, say "This share has ended"; how they worked is in the git
history of this page, before 2026-12-26.)

## Licensing and why links expire

Churches using Chordless are expected to hold a CCLI licence, and to share charts
with members of their church, which the licence covers. Charts live on devices and in
Chordless's own private storage, where the Worker serves them only to the church's members (or,
for a personal library, to its owner). A share link is the one way for anyone else to read them.

Share links put charts behind a public URL, so the risk is not the church's use but
a crawler finding a link and a copyright takedown notice following. The defences:

- **An unguessable link:** 128 random bits, so it can only be opened by someone who was given it. Links ask not to be indexed, and a preview in a chat app
  says only that a setlist was shared (`share-page.ts`).
- **Expiry:** if a link does leak, it stops working two weeks after the setlist's date, or when the leader stops it.
- **Nothing is taken out of it:** a song in a received setlist cannot be added to a library, as that could be another church's (CCLI.md).

Anyone holding a link can read the setlist until it ends, and can keep what they saw. Expiry is about links found later, not about trusting the people it was sent to.

## The link

The Share dialog gives the setlist's own address, `/setlist/<id>`, which opens for people who already have access. **Enable guest access** adds a token to it,
`/setlist/<id>#sh_…` (`setlist-link.ts`), and that is what makes it work for anyone.

- **A member** who opens either is taken to the setlist in their own space, with their own permissions and settings, even after guest access ends. If it has not synced to this
  device, the Worker is asked (`GET /api/setlists/<id>/access`) and the space is synced.
- **Anyone else** with the token reads it. The older form, `/s/sh_…`, still works.
- **On iOS** a link opens in Safari, not the app on the Home Screen. **Open setlist link** in the app's menu takes a pasted one.
- The token is after the `#` so that it is not in the address the browser asks for. The installed app on Android is given links by the system, which would lose it: `launch.ts` hands it on
  (`incoming-link.ts`).

## On the server

`worker/src/shares.ts`. A row in `shares` says that a setlist may be read by whoever has the link. **It is no copy**: the Worker reads the setlist and its songs each time, so there
is nothing to update when a key or a chart changes, and nothing to clean up in R2.

- **Who may share, find or stop one:** the owner of a personal setlist, or a worship leader or admin of the church. A setlist has one live share: asking again gives the same link, on any device.
- **It ends** at the end of the day two weeks after the setlist's date, and never less than a day after it was made (for an old setlist). Moving the setlist later
  extends it; moving it earlier does not shorten it.
- **The Worker decides on every read**: 404 if there never was one, 410 if it ended. The daily run only removes rows a week after they end.
- **What is sent:** the setlist's date, time, type, name, leader's name and songs, with their notes and shared annotations, and each chart and lead sheet. Not who made it, any address or account, or private annotations.
- An `ETag` of the setlist's and songs' versions makes asking again cheap (304).

## On the device that receives it

`share-receiver.ts`, `views/share-view.ts`. Received setlists are kept in a local IndexedDB database of their own (`shared-with-me`), apart from every space and never synced, so they open
offline. The page is the setlist page with `readOnly`: no edit mode, and a line saying who sent it. Transposing and hiding sections work as in any setlist.

- **Online**, the Worker is asked whether it changed. **Offline**, the copy is shown, until the end the device was told.
- **When it ends**, the setlist, what the person set on it, and any song no other received setlist uses are deleted: on opening it, on starting the app, and on showing the home page (`tidySharedWithMe`).
- **If the setlist is in a space** on the device (the person joined the church), the received copy goes: they have the real one.
- **Live**, a change arrives in seconds: LIVE_SYNC.md, "Share links".

They are on the home page under "Shared with me", and at `/?shared`.

## Not built

- Local edits to a received setlist that outlast an update: a key changed there is lost when the leader changes something (TODO, "sharing").
- The lead sheets are sent and not kept: a received song has its chart only.

## Tests

`shares.node.test.ts` (the Worker's rules), `share-notify.node.test.ts`, `share-page.node.test.ts`, `server-share.test.ts`, `setlist-share.test.ts`,
`share-receiver.test.ts`, `share-view.test.ts`, and in Playwright `share.playwright.ts`, `share-and-open.playwright.ts` and `share-button.playwright.ts`.
