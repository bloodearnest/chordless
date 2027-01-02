# Live sync

When someone changes a setlist, the others who have it open see the change in seconds, not at the next minute's sync. There is nothing to switch on: opening a
setlist joins its room, and leaving it leaves. The sync this speeds up is in [SYNC_ARCHITECTURE.md](SYNC_ARCHITECTURE.md); share links are in [SHARING.md](SHARING.md).

## The idea: a trigger, not a channel for content

The channel says that something `changed`, and which setlist and version. A device that hears it syncs *now*. The content moves the way it always does, so:

- Everything the sync does applies unchanged: conflicts, the toast with Undo, a late song. There is no second way for a setlist to arrive, and no rule about who is the leader:
  whoever has sent a change, tells.
- No setlist, chart or key crosses the socket, and the room stores nothing about them.
- If the channel is down, nothing is lost. The minute's sync carries on, and a reconnect syncs once to catch up.

Its cost is that a leader who is offline tells no one. Its speed has not been measured since setlists moved to the Cloudflare D1 database (OBSERVABILITY.md, "Not built").

## The protocol (`src/js/sync/live-protocol.ts`)

A page opens a WebSocket to `/api/v2/teams/<team>/live` (a team's room) or `/api/v2/share/<id>/live` (a share's), asking for the subprotocol `chordless`. A member is known by the session cookie,
which the browser sends with the upgrade. (The Worker still takes a session token as a second subprotocol, from a page from before the cookie: never in the URL, which gets logged.)

| Frame | From | What the room does |
|---|---|---|
| `{"type":"changed","setlist":"<id>","rev":N}`, or plain `{"type":"changed"}` | a worship leader or admin's device that has just sent changes | relays it to the others |
| `{"type":"goto","setlist":"<id>","song":N}` | the same | relays it |
| `{"type":"open","setlist":"<id>"}` | any member | counts the device on that setlist; never relayed |
| `{"type":"here","setlist":"<id>","n":N}` | the room | |
| `ping`, answered `pong` | the page, every 25 s | the runtime answers without waking the room; no answer in 10 s is a dead socket |

- Only these exact texts are accepted, so nothing else can travel the channel. A frame that is not one closes the sender's socket (1003), and so does one from someone who may not send it (1008).
- `rev` is the setlist's version in the database. A device that has that setlist at **exactly** that version does not fetch. Only equal counts, never "not older", so that a restore is read.

## A team's room (`worker/src/church-team-live.ts`, `team-room.ts`, `live-relay.ts`)

- **Joining:** any member of the team's church. The Worker checks who they are before any Durable Object is touched, and a stranger and a team that is not there get the same answer.
- **Sending:** the role is asked of the database on every message, so someone removed or demoted is refused at once. Their open socket is not closed (`dropSockets` is there, and nothing calls it), so until it drops they
  still hear that something changed, though they can fetch nothing.
- The room is a Durable Object only because a hibernating WebSocket must be held by one. It keeps no storage, and a quiet one costs nothing. Frames are never logged.
- A Personal space has no room: a person's other devices find a change at their next sync.

## Share links

A share has a room of its own (`share-live.ts`, `share-room.ts`), joined with only the id that is in the link.

- **The Worker rings it** (`share-notify.ts`) when a setlist that is shared, or a song in one, is written. No device of the leader's takes part, so a change from anywhere reaches the readers.
- A reader who has it open fetches the share again (`reloadShare`), and does so every 30 s anyway (`SHARE_POLL_MS`), as it has no other sync to find a ring that was missed.
- A room takes 500 sockets, then answers 503.
- The room still accepts a sender's secret (`X-Share-Publisher`), from when the leader's device rang it. No device sends one now.

## The client (`src/js`)

- **`LiveSync`** (`live-sync.ts`) lives with the app, not a page. `liveTargets` says which rooms are wanted, from the setlist that is open. It tells the room after a
  `SyncPushedEvent` (the write is committed by then, so one fetch is enough), and fetches once on every connection, to catch up.
- **`LiveChannel`** (`live-channel.ts`) is one socket: it tries again after 1 s, up to 30 s, and at once when the device is back online or the app is shown.
- **Out of sight**, the channels are let go after 5 minutes (`AWAY_MS`): the system drops a background socket anyway, and it costs battery.

## Moving everyone to a song

A second word on the channel, from a writer of a team's room only: `{"type":"goto","setlist":"<id>","song":N}`
(`song` is a position counted from 0, never a title or key). The Worker relays it as it checks it (`parseGoto`);
a share's room does not take it. On a song, for a writer, pressing the header's live icon sends the others to that
song. A device with that setlist open navigates there (`LiveFollowEvent`). It sends nothing when the channel is down,
and says so in a toast.

## Counting the devices that have a setlist open

The room keeps the setlist a device opened with its socket, so it survives hibernation without storage, and tells the devices on that setlist how many there are when one opens or closes it (`countOn`). It
counts devices, not people, and one that went away without closing until the ping finds it. The number is only shown. The header's icon (`#live-status`):

- **grey**: not connected, or still connecting;
- **a blue radio symbol, no circle**: connected, and this person can only receive;
- **a blue circle with a white symbol**: connected, and this person may lead. When other devices have the setlist open their number is on it (9+ at most).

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

- **A trigger, not the setlist.** The first design sent the leader's setlist itself, with the latest kept in the room for those who join late. That needs merging, rules about which fields belong to a device, and
  one leader at a time. All of it goes away if the channel only says "sync".
- **A WebSocket, not WebRTC.** It works on any network: church guest wifi keeps devices apart, and phone networks sit behind shared addresses.
- **A room for a team, not for a setlist.** A sync reads everything that changed anyway.
- **Not a preference.** It only makes a sync happen sooner.

## Tests

- `live-relay.node.test.ts` (who may send what), `church-team-live.node.test.ts`, `share-live.node.test.ts` and `share-notify.node.test.ts` (the Worker's side), and `worker.node.test.ts`, which has sockets on the real objects in workerd.
- `live-channel.test.ts`, `live-sync.test.ts`, `live.test.ts`, and in Playwright `live.playwright.ts` and `live-mode.playwright.ts`.
- **Not covered:** two signed-in people in two browsers. Two real devices on different networks, with the wifi dropped during a service, are the test.

## Running it locally

`just serve` does not pass WebSocket upgrades to the Worker: the page's attempt hangs up and the minute's sync carries on. **`just serve-live`** does: the Worker is `wrangler dev` in its own process and Vite proxies to it
(BUILD.md).

## Not done

- Following the leader's section within a song.
- Stopping a share closes no sockets. Its room is only idle.
- Measuring the real latency, and deciding whether it is enough.
