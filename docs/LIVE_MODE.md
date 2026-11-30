# Live mode (no longer a mode)

**Status: built (2026-11-30). There is no Go live button.** This page keeps what the old mode was for, and where
each part went.

Live mode was an explicit "we are performing from this setlist" state: a button in the setlist's header, a record
in `localStorage`, the screen kept awake on every page, and the live channels of
[LIVE_SYNC.md](LIVE_SYNC.md). Nobody found it, and the things it did no longer need a switch:

- **Keeping the screen awake** was already automatic while a setlist is open (`WakeLockController.hold()`, from
  `SetlistView` and `ShareView`). It still is, if "Keep the screen awake" is on, with the one idle limit
  (`keepAwakeLimitMs`, half an hour by default, none on mains power). Live no longer holds it on other pages
  (the library, Preferences), and no longer overrides the limit.
- **Edits reaching others quickly**: a change is pushed as soon as it is made (`SpaceDataAutoSync`), whatever the
  mode. What the mode added was the other devices pulling at once, over the room. Opening a setlist now joins its
  room (`SetlistPage._joinRoom`), and leaving it leaves.

## What is kept

`js/live.ts` is now the setlist that is open, in memory only (`getLive`, `goLive`, `leaveLive`, `LiveChangeEvent`;
the names are from the old mode). The views set it, `LiveSync` reads it to find the rooms to join, and telemetry
reads it for a session id. A reload opens the setlist again, so nothing is stored. Another setlist opened replaces
it (a share's URL has its key in the fragment, which is why it is a URL and not a setlist id: see
[SHARING.md](SHARING.md)).

The header shows a small dot, `#live-status`, when the setlist has a room: green when the other devices are reached
at once, amber while connecting, hollow when only the minute's sync reaches them (nothing is lost). It is not a
button.

## What the web platform allows

- **Wake lock** needs no permission. The browser drops it when the page is hidden, so it is asked for again when
  the page is visible.
- **Fullscreen** (`requestFullscreen()`) was tried and dropped: Android shows a popup that has to be swiped away,
  iOS ignores it, and on desktop it is rarely wanted.
- **Manifest `display`** applies to the whole installed app and can't vary by view.
- **Do Not Disturb** can't be switched on from a page. The most we can do is document the iOS Shortcuts / Android
  routines recipe for "when Chordless opens".

## Edit mode

Edit mode stays fully available. Fixes mid-performance (a wrong capo, a late song) are what it is for. Nothing
here takes an option away: see "be permissive in the moment" in [CLAUDE.md](../CLAUDE.md).

## Not done

- Following the leader's place in the setlist (which song, where in it). If it comes, it is opt-in and separate:
  the room only says "changed", and following someone is a different thing from being kept up to date.
- A leader's own devices on a Personal space have no room: the sync's tick carries them.
