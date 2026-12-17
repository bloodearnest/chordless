# Sharing

Share links: one setlist, with its charts, sent as a link to people who may have no account.
Built (see "Status"). Replaces the earlier link sharing (`share.html`,
`share-setlist.js` and the worker's `/api/share`), which only sent song ids and never worked.

**Setlists stored on Chordless.** Copy the link from the setlist's Share dialog to send its regular
`/setlist/<id>` address to people who already have access. A leader can enable guest access, which
adds an unguessable token after `#` to the link they send. Members open the setlist in their space,
with their usual permissions and preferences, even after guest access ends. If the setlist hasn't
synced yet, the Worker checks access and the app syncs the setlist's space. Other people with the
token get the existing read-only view until the share expires or the leader stops it.

On iOS, Safari can open the link itself or let the person copy it for Chordless on the Home Screen.
In the installed app, **Open setlist link** in the menu takes the whole link and uses that app's
own session. Existing `/s/sh_…` links still work and can also be pasted there.

> **Drive links ended (2026-12-04).** Only the kind below is left: a link to a Drive file (`/s/<file id>#key`) says "This share
> has ended", and the key, the decryption and the setlist code of it are gone from the app. What this page says of them is history.
>
> **Two kinds of link (2026-12-03).** A share from a space that has moved to Chordless is **kept by the Worker**: a row
> in D1 (`shares`) says that a setlist may be read by anyone holding the link until it ends, and `GET /api/shares/<id>`
> reads the current setlist and its songs (ChordPro and MusicXML) and serves them. The link is `/s/sh_…`: 128 random
> bits, no key in it, nothing encrypted or copied, and no Update, because the link always shows the setlist as it is. It
> ends two weeks after the setlist's date, with a minimum of 24 hours from creation. A later setlist date can extend the link.
> The receiver rechecks an expired cached deadline with the Worker when it can reach it. A daily cron removes ended
> rows after a week. The leader's dialog asks the
> Worker whether the setlist is shared, so every device sees the same link (`docs/CENTRAL_STORAGE.md`, steps 6c to 6f).
> The rest of this page, with the encrypted file in the church's Drive and the key after the `#`, describes the
> **older link**: made before the move, it still opens (the Worker proxies it) and can be stopped, until its Drive files are
> deleted. Read "Drive" below as that older link.

Permanent sharing of a whole space with a team (invites, roles, the Worker's team service) and the
sign-in model are in SPACES.md. Sync itself is described in SYNC_ARCHITECTURE.md.

## Licensing and why links expire

Churches using Chordless are expected to hold a CCLI licence, and to share charts
with members of their church, which the licence covers. Chordless never hosts charts
itself: they live on devices and, for a church or a moved space, in Chordless's own storage; an older link's file is in
the church's Google Drive.

Share links put charts behind a public URL, so the risk is not the church's use but
a crawler finding a link and a copyright takedown notice following. Two defences:

- **Encryption:** the shared file is encrypted, and the key is only in the part of
  the link after `#`, which browsers never send to a server. The file alone is
  useless to anyone who finds it.
- **Expiry:** if a full link does leak, it stops working two weeks after the
  service.

---

## Status

Built: the bundle and encryption (`share-bundle.ts`, `share-crypto.ts`), making, updating and
ending a share (`share-manager.ts`, called by a sync step in `SyncManager.sync()`), the
share button in the band at the top of the setlist overview (part of the page, so it scrolls with it; the band also says who leads and the kind of service) (`setlist-share.ts` is the modal it opens: the explanation and Create, or the link, QR code, Update and Stop; the button is lit while shared), the worker's
download and preview (`worker/src/share.ts`, `share-page.ts`), and opening a link
(`share-receiver.ts`, `views/share-view.ts`, route `/s/<id>`). Not done:

- Per-device view settings on a received set (a key change there is lost when the set updates).
- Trying it on a Workspace account, and a real run with several people (see "Still to check").

### Goals

- A leader shares one setlist, with all its charts, as a short link or QR code.
- Recipients need no account: they open the link and see the set, read-only.
- The setlist and charts are kept on the recipient's device apart from anything
  else (no space, never mixed into a library), so the set still works offline
  at the service.
- **One link per setlist, updated in place.** Adding a song, changing a key or
  fixing a chart updates what recipients see, without sending a new link.
- Expires two weeks after the setlist's date: the file in Drive and the copies on
  recipients' devices.
- No server state: the encrypted file lives in the church's Drive.

### Overview

```
Leader's device                     Church's Drive                   Recipient's device
---------------                     --------------                   ------------------
setlist + charts
  → bundle (JSON)
  → compress, encrypt (key K)  →    <space>/shares/<setlistId>.share
                                    (anyone with the link can read,
                                     not discoverable)
setlist.share = {fileId, K, …}
  (synced in the private
   setlist file)

link: https://chordless.app/s/<fileId>#<K>  ───────────────────→   fetch file (API key,
                                                                     no sign-in),
                                                                     decrypt with K,
                                                                     store in its own
                                                                     IndexedDB, show it
```

### The bundle

What's encrypted. Everything a recipient needs, and nothing about the space:

```json
{
  "format": "chordless-share",
  "version": 1,
  "expires": "2026-10-25",
  "updated": "2026-10-09T19:30:00Z",
  "setlist": {
    "date": "2026-10-11",
    "time": "10:30",
    "type": "Church Service",
    "name": "",
    "owner": "Ann Smith",
    "songs": [{ "title": "…", "key": "A", "notes": "…", "chordpro": "{title: …}…" }]
  }
}
```

- The chart text is included, not song ids.
- A song's shared annotations (`docs/ANNOTATIONS.md`) are in `annotations`, only when it has some (so a share of
  a setlist without annotations keeps its hash). A receiver keeps only the well formed text annotations of them.
  The sender's private annotations and any drawings are never in a bundle.
- Not included: space ids, Drive ids, leaders' emails and ids (the bundle has the leader's name only) and sync
  fields.
- A typical setlist (4–6 songs) is 10–15 KB of ChordPro, about 3–4 KB compressed.

### Encryption

All browser-native: `CompressionStream` and Web Crypto.

1. Serialise the bundle to JSON and compress it (`CompressionStream('gzip')`).
   Compress before encrypting: encrypted data doesn't compress.
2. Encrypt with AES-GCM, using a random 128-bit key and a fresh random 12-byte IV
   on every upload.
3. The file is the IV followed by the ciphertext.

The key is created when a setlist is first shared, and kept for the life of that
share. It's written into the link as base64url, without padding (22 characters).

### Where things are stored

**The share file:** `<space folder>/shares/<setlistId>.share`
- Its permission is `anyone` with `role: reader` and `allowFileDiscovery: false`,
  so it can be read by anyone with its id but doesn't appear in searches.
- Only this file is public. The `shares` folder and the space folder stay
  private.
- Its `appProperties` are `setlistId`, `spaceId`, `expires` and `appVersion`,
  generated in `drive-metadata.ts` like all other Drive metadata. They're readable
  by anyone with the file id, so they must never include the key.

**The key:** on the setlist, as
`setlist.share = { fileId, key, expires, bundleHash }`.
- The setlist file is private to the space. Anyone who can read it can
  already read the charts, so storing the key there exposes nothing new.
- **Any leader's device can show the link again, update the share or stop it**,
  not just the device that created it.
- `bundleHash` is a hash of the unencrypted bundle that was last uploaded. Sync uses
  it to tell when the share needs updating.

### Expiry

`expires` = the setlist's date + 14 days, or the share's creation date + 14 days if
that's later (a set shared after its date). It's recalculated if the setlist's date
changes.

It's enforced in three places:
1. **Sync** revokes the public permission of expired share files and trashes them (see Sync below).
2. **Recipients** delete the setlist once it's past `expires` (its songs stay: see "Shared with me").
3. **Recipients** delete the setlist if the file is gone, so the fetch returns
   404.

Expiry depends on someone in the space syncing. A file nobody cleans up stays
in Drive, but it's still encrypted, so it's useless without the full link.

### Sharing (sharer's UI)

- **Where:** a Share button on the setlist, for signed-in users with write access to
  the space folder.
- **Not shared yet:** "Create share link". This builds the bundle, creates a key,
  uploads the file, sets the permission and saves `setlist.share`. It needs to be
  online.
- **Already shared:** shows the link, a **QR code** for sharing in the room, Copy,
  native share (`navigator.share`), the expiry date and "Stop sharing".
- **"Stop sharing"** revokes the public permission (that is what ends access: trashing alone
  does not), trashes the file and clears `setlist.share`. It's
  outward-facing and ends people's access, so it asks for confirmation. Sharing again
  afterwards creates a new key and file, so old links stay dead.
- **QR code:** browsers have no built-in QR generator, so this needs a small library,
  vendored into `src/vendor` like Lit.

### Sync

Two new steps in `SyncManager.sync()`, after setlists and songs are pushed:

1. **Update shares.** For each setlist with an unexpired `share`:
   - Rebuild the bundle and hash it.
   - If the hash differs from `bundleHash`, re-encrypt with the same key and a new IV,
     and update the same Drive file with `updateFile`. The link doesn't change.
   - Save the new `bundleHash`, and `expires` if the date changed.

   The bundle changes when songs are added, removed or reordered, when a key, note or annotation
   changes, and when one of its charts is edited.
2. **Clean up shares.** List `shares/`, and revoke the public permission of, and then move to the Drive trash, every file whose
   `expires` has passed, or whose setlist doesn't exist or has no `share` pointing at
   it. Clear `share` on setlists whose share expired.
   - Trash, never permanent deletion, as for everything the app removes.
   - Any leader's sync can do this, not just the sharer's.

Later:
- **Immediate background sync** (SYNC_ARCHITECTURE.md) sends a change to a setlist moments after it
  is saved; share updates are made by the sync that follows.
- **Scheduled sync** would make cleanup more regular. Periodic Background Sync only
  exists in Chromium-based browsers, for installed apps, so until then cleanup runs
  whenever someone opens the app and syncs.

### Opening a link (recipient)

The link is `https://chordless.app/s/<fileId>#<key><code>`, about 70 characters. The `<code>` is 6
characters, the first 32 bits of the sharer's setlist id (a UUID), in base64url. Someone who has
that setlist in their current space is taken to it at once (`replace`), with no download;
the code is short, so a clash would only open another of their own setlists. Anyone else opens
the share with the key. (The file id has to be Drive's own: Drive won't take ids we choose.)

The service worker routes
`/s/*` to the share page.

**In the installed app** a link is opened through Chrome's launch queue, not a page load, and routes
are paths, so the key in the fragment would be lost. `launch.ts` hands the fragment of any link it is
launched with to the page (`incoming-link.ts`, tagged with the path it came for), and the share view
takes it before it reads the address. A tab, and the iOS home-screen app, which does not capture
links, keep the fragment in the address as before. Not checked in a real installed app.

1. Download the file from the worker: `GET /api/share/<fileId>`. No sign-in needed. It returns
   the ciphertext and an `ETag`; send it back as `If-None-Match` to learn cheaply whether
   anything changed (304). See "The download proxy".
2. Decrypt with the key from the link and decompress.
3. Check the format. If it's past `expires`, show "This share has ended" and keep
   no setlist.
4. Store it in the **"Shared with me" database** (`shared-with-me`), apart from any
   space: one `ChordlessDB`, local only (never synced), holding the received setlists
   (id `share-<fileId>`) and their songs, as a space's does, so the setlist page can
   show them. The setlist's `received` field holds the key, `ETag`, `expires` and `setlistId`, so
   `/s/<fileId>` works again on that device without the fragment. Songs are reused when the
   device already has that exact chart (by content hash); a changed chart is added as the new
   default of its song, and the earlier one stays as a variant.
5. Show it **read-only**, with the setlist page itself (given that database and
   `readOnly`):
   - no edit mode, and the info dialog has no edit or delete, and there is no share button
   - the overview says who sent it, with a link to what Chordless is
   - transposing and hiding chords work, as in any setlist

**Opening it again:**
- **Online:** ask the worker with the stored `ETag`. A 200 means it changed: decrypt and
  replace the local copy. A 304 means nothing did. A 404 means sharing stopped or expired: show "This share has ended" and
  delete the setlist (its songs stay).
- **Offline:** show the local copy.

**Tidying:** on every app start, and whenever the home page lists them
(`tidySharedWithMe`), delete received setlists that are past their `expires`, or that the
user now has in a space (below). The databases from before there was one
(`chordless-share-*`) are deleted. Songs are never deleted.

### Shared with me

Everything a user has seen should stay available to them. Setlists are temporary, songs are
not.

- **Where:** the `shared-with-me` database, a local-only space. Sync never touches it.
- **What's kept:** a received setlist lasts as long as its share. Its songs stay for good:
  a share ending, expiring or being replaced never deletes one.
- **Where it shows:** on the home page, as a "Shared with me" group of the current setlists
  (it only appears when there are some). For someone with no setlists of their own it is all
  there is, in place of the welcome card; otherwise it sits below their own.
- **First visit:** like anyone arriving for the first time, a recipient with no songs or
  setlists is asked once, in a modal (`first-use-setup`), how they read (chords or lyrics only,
  capo). The welcome card no longer asks.
- **Joining the space:** a share carries `setlistId`, the sharer's setlist id (a random
  UUID that gives no access to anything). When the user later joins that space and sync
  brings the setlist, a space setlist has the share's `setlistId`, and the received copy
  is deleted: they have the real one now, permanently. (Shares made before `setlistId` existed
  get one the next time the sharer's sync updates them.)

**Built:** search across the device's databases (the library and the add-song modal tag "From …"), and "Add to my
library", which copies a song from another database into the current space (`other-songs.ts`). A setlist can only
point at songs in its own space's database, so adding is always a copy: deduplicated by content hash, then by the
song's deterministic id, as a variant if the song is there in another form. It is up to the user to add. A copy of a
chart from SongSelect into another church's space is a transfer between churches, which SongSelect's terms do not
allow (docs/CCLI.md), so that copy is to ask first, once songs record the licence they came in under.
**Still to build:** deleting received songs by hand, and warnings on deleting a space or "Reset from Drive". A synced
song deleted only here would come back at the next sync, so only songs received by link can be deleted locally:
those have no Drive copy.

### The download proxy

Recipients don't fetch from Google. Google needs an API key for anonymous downloads, and
rate-limits them per IP: repeated bursts of downloads from one address got ours served a
"Sorry... automated queries" page (which has no CORS headers, so it shows up in a browser as
a CORS error). A room of people on one wifi opening a link looks the same. So
`worker/src/share.ts` serves `GET /api/share/<fileId>`:

- It fetches the file from Drive with the API key, which is a Worker secret
  (`GOOGLE_API_KEY`: `.dev.vars` in dev, a Worker secret in production) and never reaches a browser.
- It caches each answer at the edge for 60 seconds, so Drive sees about one request per file
  a minute however many people open the link. The cache is deliberately short, not matched to
  `expires`: updates must reach recipients, and a stopped or expired share must start giving
  404 (Drive does that once its public permission is revoked) within a minute.
- `ETag` is a hash of the ciphertext; `If-None-Match` gets a 304.
- **Only Drive's 404 means "ended".** Rate limits, error pages and unreachable Drive are 502,
  so a recipient keeps their local copy. Bad ids never reach Drive, and anything over 1 MB
  isn't relayed.
- It only ever sees ciphertext: the key is in the link's `#`.

### Security notes

- The key travels only in the link fragment and in the private setlist file. Google
  and Chordless's servers only ever see ciphertext.
- AES-GCM also detects tampering: a modified file fails to decrypt.
- The API key is created once, in the same Google Cloud project as the OAuth client, restricted
  to the Drive API. It only lets Google attribute quota to the project. It lives in the
  worker, not the client. Users never create one. Its HTTP referrer restriction is moot (the
  worker sends none): the Drive API restriction is the one that counts, and the key can be
  rotated.
- Anyone holding a full link can read the set until it expires or sharing stops.
  "Stop sharing" is the way to cut it off early.
- Recipients can keep what they've seen (screenshots, saved pages). Expiry is about
  links found later, not about trusting recipients.

### Verified against real Drive

Checked with a throwaway page, since removed (a personal Google account, a file in My Drive root):

- **Public permissions under `drive.file`:** the app can create `anyone`/`reader` with
  `allowFileDiscovery: false` on a file it created.
- **Downloading without sign-in:** `files.get?alt=media` needs an **API key**: with none,
  Google answers 403 "The request is missing a valid API key". With one it works from a
  browser, CORS included.
- **Updating in place:** the file id stays, `md5Checksum` changes, and anonymous readers see
  the new content immediately.
- **Burst:** 40 parallel anonymous downloads all returned 200, but repeated bursts then got the
  IP blocked for downloads (see "The download proxy"). Hence the proxy.
- **Trashing does not revoke access.** A trashed file is still downloadable by anyone with the
  link. To end access, **delete the `anyoneWithLink` permission, then trash the file**; after
  that an anonymous download is a 404. Stop sharing and expiry cleanup both do both steps.

Still to check:

- **Workspace accounts:** an admin can block sharing outside the domain. On 2026-10-19 sign-in,
  sync and the probe's make-it-public step all passed on a Workspace account whose admin had not
  blocked it. The blocked case is untested against real Google (it would need an organisational
  unit with the setting off, so as not to touch real shares). The share dialog says it clearly
  without knowing Google's text: a refusal (HTTP 4xx other than 401 and 429) of the step that
  makes the file readable by anyone is reported as "your organisation may not allow links that
  anyone can open; the song list to paste still works", with Google's message in brackets, and the
  half-made file is trashed.
- **Creating the file in the space's `shares/` folder** (the spike used My Drive).
- **The proxy in production:** the Cache API behaves differently in `wrangler dev`.

### Tests

- **Unit tests:**
  - building a bundle from a setlist and its songs, with no space ids or emails
  - encrypting and decrypting round trip, and tampering failing
  - the expiry calculation
  - the bundle hash changing only when the content does
- **`fake-drive`:** binary uploads, `anyone` permissions (and their removal), and
  `anonymousDownload()`, which stands in for the worker: 200 while the permission is there
  (trashed or not), 404 once it is revoked.
- **Sync tests:**
  - update shares only when the bundle changed, keeping the same file id
  - clean up expired and orphaned shares, using trash only
  - a second leader's sync updates and cleans up another leader's share
- **Playwright:**
  - share a setlist, then open the link in a fresh browser context
  - change a key, sync, reopen: the recipient sees it
  - stop sharing: the recipient sees "ended" and the local copy is gone
  - a past `expires` deletes the setlist (not its songs) on start

Where the tests are: `share-bundle.node.test.ts`, `share-proxy.node.test.ts`,
`share-page.node.test.ts`, `tests/drive/` (the real-Drive suite), `share-sync.test.ts`,
`share-receiver.test.ts`, `setlist-share.test.ts` and `share.playwright.ts` (which stubs the
worker's download and blocks service workers; the offline path is in `share-receiver.test.ts`).
