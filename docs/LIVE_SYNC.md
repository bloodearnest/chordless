# Live sync

When someone changes a setlist, the other people who have it open see the change in seconds, not at
the next 60 second tick. There is nothing to switch on: opening a setlist joins its room (2026-11-30;
before, a Go live button did). **Status: built (2026-10-26), not yet tried on real devices, so the speed
below is an estimate.** The sync this speeds up is in [SYNC_ARCHITECTURE.md](SYNC_ARCHITECTURE.md);
spaces and roles are in [SPACES.md](SPACES.md); share links are in [SHARING.md](SHARING.md).

## The idea: a trigger, not a channel for content

The live channel carries **one word**: `changed`, which may add which setlist and the version number its
write made, as `{"type":"changed","setlist":"<id>","rev":N}`: an opaque id and counter (D1's `setlists.version`),
no content. A device that has just sent its changes to the space says it (one frame per setlist written, and a plain
`changed` if anything else was sent too; a deletion is plain). A device that holds that setlist at exactly that
`rev` does not fetch (it is its own echo, or already read): only equal skips, never "not older", so a restore that
takes the version back is read. The Worker accepts those two shapes and nothing else, and relays what it checked;
a share's room takes only the plain frame. The other devices that have the setlist open run a sync *now* instead of at the next tick.
The content moves the way it always does (Drive, or the team service, through the sync), so:

- Everything the sync already does applies unchanged: conflicts, the diff toast with Undo, a
  late song, charts for songs the device has never seen. There is no second way for a setlist to
  arrive, no merging, and no "who is the leader" rule: whoever has pushed, tells.
- The Worker holds nothing. No setlist, chart or key crosses the socket, so the copyright rule
  (CLAUDE.md) is not stretched. The only thing a Durable Object keeps for the channel is, for a
  share's room, the hash of the secret its sender proved. A team's room keeps no storage at all:
  who may send is asked of D1.
- If the channel is down, nothing is lost: the tick carries on, and a reconnect syncs once to
  catch up. The channel is an accelerator.

**What it costs.** It is as fast as the data's way through Drive. **A share** is quick: the sharer's
device brings it up to date 300 ms after an edit (`PUBLISH_DEBOUNCE_MS`), without waiting for the sync,
and says so as soon as the upload is done; Drive makes the new version readable 0.5 to 0.7 s after that
(40 updates against the real Drive: the 95th percentile 0.71 s), and the recipient fetches it at once.
Expect about 3 to 4 s from an edit to a recipient's screen, measured in two real browsers. **A team
space** is as fast as the sync (the sender's push, then Drive's feed of changes, about 5 s behind a
change when measured once, 2026-10-19, then the follower's pull): expect 5 to 10 s, and measure it when
there are two accounts to. A follower fetches once after a `changed` (the sender rings after the write is committed in D1, which is read-after-write on the primary; there were follow-up fetches for Drive's lag until 2026-11-30). If that is too slow for a team space, the
way to faster is relaying the setlist itself, which needs a design for merging it (the first design of
this document did; see "Decisions"). Both need the sender to reach Drive: a leader who is offline tells
no one, where a relay would still have worked.

## The protocol (`src/js/live-protocol.ts`)

- A page opens a WebSocket to `/api/teams/<team>/live` (a church's team: any member of its church
  may join, and its writers and admins send; `worker/src/church-team-live.ts`), `/api/space/<id>/live`
  (a team still on Drive) or `/api/share/<fileId>/live` (a share), asking for the subprotocols
  `chordless` and, after it, a proof of who it is: the person's Chordless session token (a Google ID
  token, for a Drive team), or a share sender's secret. A browser cannot set `Authorization` on
  `new WebSocket`, and a URL gets logged, so the proof rides in `Sec-WebSocket-Protocol`, a request
  header. The Worker answers with `chordless` alone (the proof is never echoed). A recipient of a
  share asks for `chordless` only.
- `{"type":"changed"}`: sent by a device that may send, relayed as it is to every other socket.
  Anything else from a sender closes its socket (1003); from a device that may not send, 1008.
- `ping` / `pong`: the page pings every 25 s and takes no answer in 10 s for a dead socket (a phone
  that changed network says nothing). The Durable Object answers with the runtime's auto-response,
  without waking.

## A team space (`worker/src`)

- **Route** (`team-live.ts`, before the wrapper in `team-routes.ts` that rebuilds every answer as a
  new `Response`, which would drop a 101's socket): the ID token is checked, then the role, before any
  object is touched. A stranger and a space that is not there get the same answer (SECURITY.md).
  The router's cross-origin check covers the upgrade. The Worker passes the object a fresh header
  with who the device is, which a browser's request cannot reach it with.
- **The object** (`team-room.ts`, the hibernation API): `ctx.acceptWebSocket` and the handler
  methods, so a quiet space is out of memory and costs nothing. The socket's attachment is the
  account and the space (no email), and nothing else is known of it between messages. **Writers send, readers only listen**
  (`live-relay.ts`), and the role is the space's *now* (looked up on every message), so a member who
  was removed or demoted is refused at once. Their sockets are also closed when their membership
  changes. (The test harness does not tell a client of a close made outside a message, so that
  close is not directly seen in a test: `worker.node.test.ts` says so.)
- Frames are never logged (`[observability.logs]` is on).

## A share, for people with no account (`share-live.ts`, `share-room.ts`)

Recipients of a share link have no space and no Worker identity, and the share is an encrypted
bundle the Worker cannot read, so only a trigger can reach them. A share has a room of its own: a
Durable Object named by the share file's id (`SHARE_ROOM`, migration v2).

- **Listening** needs only the file id, which is in the link, as downloading does.
- **Sending** needs a secret, `SetlistShare.liveSecret`, made on the sharer's device the first time
  the setlist is live while shared, and kept on the setlist beside the key (so it is private to the
  space, and the sharer's other devices have it). The room keeps its hash from the first use; a
  different secret later is refused (403), and the claim is forgotten 48 h after the sharer last
  connected. A recipient who got in first can therefore lock the sharer out of a room, but only
  with the file id, and only for 48 h, and a ping carries nothing: the cost of a squat is that the
  recipients wait for the tick.
- A share room takes 500 sockets, then answers 503.
- **The sharer** said `changed` when the share's file had been uploaded. A link made on Chordless
  (`/s/sh_…`) is told by the Worker itself when what it shows changes (`share-notify.ts`), so no device
  sends; an old Drive link is no longer updated, and its room has listeners only.
- **A recipient** live on the link fetches the share again, as it is now: `GET
  /api/share/<id>?fresh=1`. The edge cache keeps Drive quiet for a congregation (one request a
  minute per file); `fresh` skips it and asks Drive, but with **collapsed forwarding**: while Drive is
  being asked about a file, every request for it (fresh or not) waits for that answer and does not ask
  again, and a failure is shared and not kept. So a congregation fetching at once is one question to
  Drive, and one person looping on `?fresh=1` is at most one at a time per file (per Worker instance:
  best effort, not a global limit). The result is
  saved as a sync would (`reloadShare`, origin `sync`), so the page showing the share follows it and
  says what changed. Nothing happens for a share the device has no copy of.

## The client (`src/js`)

- **The sync** (`space-data-runtime.ts`, the Chordless sync, since Drive's was removed) gives
  `syncSpaceDataFor(spaceId)`, which syncs a space now, and `SyncPushedEvent`, sent on `window`
  when a sync sent changes made on this device. A failed sync leaves the change to the next one. That
  is what the channel waits for before it tells the others.
- **`LiveChannel`** (`live-channel.ts`): one socket, with a new token for each connection (which also
  handles the hour-long ID token), backoff from 1 s up to 30 s, and the ping. It is told to retry at
  once when the device comes back online or the app is shown.
- **`LiveSync`** (`live-sync.ts`, started by `app.ts`): it lives with the app, not a page, so
  moving about while live keeps the channels. `liveTargets` says which are wanted, from the live
  record's URL and the space the setlist is in (`LiveState.spaceId`, set by the page from its own database, never
  the space the app was last in):
  - `/setlist/<id>` in a team space: that space's channel. A rung room syncs that space, and looks for the setlist
    in it.
  - `/s/<fileId>` (received by link): the share's room, as a listener.
  - anything else, or nothing live: none.

  A team space's room is told after a
  `SyncPushedEvent` (a reader does not: only writers send); on a
  `changed` it syncs, or fetches the share, once; and on every
  (re)connect it does so once, to catch up on what it missed. A **recipient of a share** also fetches it
  every `SHARE_POLL_MS` (30 s) while live and on screen, whatever the channel says: a team space has the
  sync's minute tick for a "changed" that was missed, and a share has nothing else. (Found by the
  two-browser test, where Drive was slow once; the cost is one conditional request,
  a 304, every 30 s.)
- **The dot** in the setlist's header, beside the edit button (`#live-status`, `data-sync`, `live-sync-status.ts`): green when every
  channel is up, amber while connecting, hollow when not. Hollow loses nothing. It is shown on the overview
  of a setlist that has a room, and not otherwise (a Personal space has none). It is not a button.
- **Out of sight.** The channels are let go `AWAY_MS` (5 minutes) after the app is hidden (the system drops a
  background socket anyway, and it costs the battery) and joined again, with one fetch, when it is shown.

## There is no live mode

There was: a Go live button, a record in `localStorage`, the screen kept awake on every page and the channels above. It was
taken out (2026-11-30) because nobody found it, and nothing it did needs a switch. Do not bring it back.

- **The setlist that is open** is all that is left of it (`live.ts`, in memory only; `goLive` and `leaveLive` are names from
  the mode). The views set it, `LiveSync` reads it for the rooms to join, and telemetry for a session id. It holds a URL and
  not a setlist's id, because a share's URL is what opens it.
- **The screen stays awake** while a setlist or a share is open (`WakeLockController.hold()`), if "Keep the screen awake" is
  on, up to the idle limit (`keepAwakeLimitMs`). The browser drops the lock when the page is hidden, so it is asked for again
  when the page is shown.
- **Edit mode stays available** while playing: a wrong capo or a late song is what it is for (CLAUDE.md, "be permissive in the
  moment").

What the web platform does not give us, so that it is not tried again:

- **Fullscreen** (`requestFullscreen()`) was tried and dropped: Android shows a popup that has to be swiped away, iOS
  ignores it, and on a desktop it is rarely wanted.
- **The manifest's `display`** is for the whole installed app and cannot differ by view.
- **Do Not Disturb** cannot be turned on from a page. The most we can do is describe the iOS Shortcut or Android routine that
  does it when Chordless opens.

## Decisions

- **A trigger, not the setlist.** The first design relayed a projection of the leader's setlist and
  stored the latest one in the Durable Object for late joiners. Checking it against the code found
  holes: `setlistContentHash` includes `share`, so a projection never hashes as
  the local record; replacing a record needs merging device-only fields; the push decides by that
  hash, so a replaced setlist would be pushed to Drive by every follower, colliding with the leader's;
  `syncsBack` is per space, not per setlist; a leader needed one-device-at-a-time rules. All of it
  disappears if the channel only says "sync".
- **A WebSocket in the space's Durable Object, not WebRTC.** It works on any network (church guest
  wifi isolates clients; carriers sit behind CGNAT), the object already knows each member's role, and
  the Worker already brokers a team space's content. One transport.
- **The proof in a subprotocol, not a ticket.** A ticket would need a Worker secret and a route; the
  header is as private as `Authorization` is on every other request.
- **Per space, not per setlist.** A sync reads everything that changed anyway.
- **Not a preference, and no mode.** The channel opens while a setlist that has one is open and the app is in
  sight, for anyone with the setlist, whatever their role: a writer's push rings it, and a reader only listens.
  It only makes a sync happen sooner. A preference can be added if people want it.
- **A setlist keeps no edits of a chart of its own.** A typo fixed, or a variant made, is the song's
  and syncs as one. (`chordproEdits`, which nothing wrote, was removed.)

## Tests

- `live-relay.node.test.ts`: the subprotocol, who may send what.
- `team-routes.node.test.ts` ("the live route"), `share-live.node.test.ts`: the order of checks (a
  token before any object, then the role), what reaches the object (only what the Worker settled), the
  refusals.
- `worker.node.test.ts`, in workerd: sockets on the real objects. A writer's frame reaches the others
  and not back; a reader's or a malformed frame closes the sender and reaches no one; spaces and
  shares are kept apart; a removed or demoted member sends nothing; the ping is answered; a share's
  first secret is its sender's and another is refused.
- `share-proxy.node.test.ts`: `?fresh=1`.
- Browser unit tests: `live-channel.test.ts` (backoff, ping, dead socket), `live-sync.test.ts` (which
  channels, what each does),
  `share-receiver.test.ts` (`reloadShare`), `setlist-page-edges.test.ts` (the dot).
- `just test-live-share` (`tests/drive/live-share.drive.node.test.ts`, not in CI): a share file in the
  test account's real Drive, the real Worker, real WebSockets. A recipient is told of an update (a few
  ms locally) and finds it in the share at its first fetch. `LIVE_SHARE_UPDATES=15 just
  test-live-share` also measures how long Drive takes to make an updated share readable, over many
  updates read straight from Drive: 40 updates, **0.5 to 0.73 s** after the upload finished (median
  0.64 s, 95th percentile 0.71 s; the upload itself 1.2 to 2.9 s, median 1.5 s). (An earlier reading of
  2.7 s was the Worker's own edge cache serving the old copy to a fetch within 3 s of the last; `?fresh=1`
  now skips the cache, with the fetches collapsed.) Keep the number small: 40 updates polled every 150 ms made about 200 requests with one API
  key from one address in minutes, and Google answered everything from that address with its "Sorry..."
  page for a while, which is the per-address limit that is the reason downloads go through the Worker.
  The team space's feed is not measured (it needs two accounts).
- `just test-live` (`tests/live/live-share.live.playwright.ts`, not in CI): two real browsers. A sharer
  signed in as the test account (a real Drive folder, the share made from the UI) and a recipient with no
  account, both live on `just serve-live`'s server. The sharer adds a song; the recipient's page shows it
  2.8 to 3.3 s later (five runs; the test's polling makes it steps of half a second): the app's short
  wait after an edit, the share's upload (1.2 to 2.9 s on its own), the ping, the fetch. It had been 7 s
  before the share was published at once and the room told at the upload, and it found that the sync that
  runs by itself did not update shares at all (the sync's share step, in `incrementalSync`).
- **Not covered: a team space in two browsers.** A member has to be a different Google account from
  the owner, and there is one test account. Until there are two: two real devices on different
  networks, then wifi dropped mid-service, are the test.

## Running it locally

`just serve` (Vite with the Cloudflare plugin, 1.64) does not pass WebSocket upgrades to the Worker:
the page's attempt hangs up, the dot stays hollow, and the tick carries on. **`just serve-live`** does:
the Worker is `wrangler dev` in its own process and Vite proxies to it (BUILD.md). Checked: an upgrade
through Vite's port reaches the Worker's route (a bad token gets its 401). A deploy passes them too.

## Moving everyone to a song

A second word on the channel, from a writer of a team's room only: `{"type":"goto","setlist":"<id>","song":N}`
(`song` is a position counted from 0, never a title or key). The Worker relays it as it checks it (`parseGoto`);
a share's room does not take it. On a song, for a writer, pressing the header's live icon sends the others to that
song. A device with that setlist open navigates there (`LiveFollowEvent`). It sends nothing when the channel is down,
and says so in a toast.

## Counting the devices that have a setlist open

A device that opens a setlist tells the room which: `{"type":"open","setlist":"<id>"}` (an opaque id, as `changed`
already carries; any member may send it, a reader too, and it is counted, never relayed). The room keeps the id in the
socket's attachment (so it survives hibernation, and no storage) and tells the devices on that setlist, and on the one a
device left, how many there are: `{"type":"here","setlist":"<id>","n":N}`, including the receiver, sent when a device
opens a setlist or a socket closes (`countOn`, `team-room.ts`). A device counts devices, not people (a phone and a
desktop are 2), and a socket that went away without closing is counted until the ping finds it. The count is only shown:
nothing depends on it. The header's live icon:

- **grey**: not connected (or still connecting);
- **a blue radio symbol, no circle**: connected, and this person can only receive;
- **a blue circle with a white symbol**: connected, and this person is a leader (a writer). When other devices have the
  setlist open, their number is on it (9+ at most), and the tooltip says it.

## Not done

- Following the leader's section within a song (the song is built: see "Moving everyone to a song").
- Revoking a share closes no sockets: its room is only idle (a ping carries nothing).
- A non-leader writer who edits a live setlist pushes to Drive on the tick, as today.
- A test identity provider and fake Drive for a two-browser end-to-end test.
- Measuring the real latency, and deciding whether it is enough.
