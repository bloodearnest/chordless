# Drawing only the songs near the one in view

A setlist is a row of songs, each as wide as the row, with scroll-snap between them. It used to draw
every song's chart when it opened. On an iPad on iOS 17 that took three seconds for sixteen songs and
twelve for thirty-two: the time grew faster than the setlist (`docs/SPEED_TEST.md`, "What it found"), and
iOS 17 has no `content-visibility` to skip the songs that are off the screen. Now every song has its
place in the row, and only the songs near the one in view have their chart in it.

## What it does

When songs are drawn and taken away is `src/js/setlist/drawing-controller.ts` (`page.drawing`); what a song is shown with is the page's
(`songInPlace` in `src/js/setlist/setlist-page.ts`).

- **A place for every song.** `renderFullSetlist` makes a `<setlist-song>` (`.section#song-N`) for every song, with an
  empty `.song-place` in it. The row, the snap points, the section observer, the addresses and the
  overview are the same whatever is drawn.
- **The window.** The song in view, and some either side (`js/setlist/song-window.ts`:
  `songsToDraw(current, count, radius)`, nearest first; the overview is before the first song, so it draws
  the first `radius`). How many is the device's level (see "Tuned to the device"); `WINDOW_RADIUS` (2) and
  `KEEP_RADIUS` (4) are the middle level. A smaller setlist is drawn whole.
- **When it moves.** `around(index)` draws what is missing from the window. It is called when the
  page opens, and when the song in view changes:
  - `scrollToSection`, which every move made by the page goes through (a tap in the overview, the
    keys, the route changing, the menu): the song to show is drawn *at once*, before the scroll, so
    that no frame shows it empty;
  - the section observer, for a swipe: the song swiped to is already drawn, and the next ones are
    drawn now;
  - moving a song in the setlist, which makes other songs the near ones.
  The ones that are not the song in view are drawn one a frame, nearest first, so that no frame draws
  more than a song; a new call drops what the last left to do, as the person has gone elsewhere.
- **One way to draw a song.** `draw(index)` has the song's place show it (`<setlist-song>`, which puts a `<song-content>` in the page) with everything it is shown with, as
  the page has it now: its chart, sections, capo, tuning, pitch, annotations, lead sheet and the order beside it. It then puts back how far
  the song was scrolled if the page was restored with that (`keptScrolls`), and looks for its lead sheet. The page's `refreshSong(index)` gives a
  drawn song the same again after any change to one of them (an edit, a key, edit mode, a preference), and does nothing for one that is not
  drawn, which gets what is current when it is. What has not changed draws nothing again, so coming to a song costs nothing but the look for its lead sheet.
- **An edit to a song that is not drawn** (a key change, a text edit) changes the data and does not
  draw it: it is drawn with the new text when it is near.
- **`content-visibility: auto`** is also on the songs' places in the row, where the browser has it
  (`@supports`, `style.css`): a song that is drawn and off the screen is not laid out or painted. Its
  size is the row's (`width` and `height` of 100%), so it needs no placeholder size. Safari before 18
  has none, which is why the window exists too: `content-visibility` skips layout and paint, and the
  window also skips making the elements and rendering the components.

## Taking songs away, and not changing a page that is moving

The first version kept every song once it was drawn. The owner of the slow iPad saw it get slower on the
later songs of a long setlist, and the text on a song being painted again as he scrolled back up to it:
what a page that has drawn every song holds is memory, and WebKit drops and repaints the pieces of a
page it has no room for. That is a likely reading, not a measured one: the leave span's totals fit it
(a 3.5 s frame, after the first ten seconds, in a session that visited 13 songs) but cannot say where in
the session; `chordless.perf.by_song`, below, can. So:

- **A song far from the one in view is taken away** (`takeAway`), the furthest first, one a frame:
  those further than `KEEP_RADIUS` (4) from it, which is two more than the ones drawn ahead
  (`WINDOW_RADIUS`, 2), so that going back and forth does not draw a song again and again. Its place in
  the row stays, empty, as one that was never drawn.
- **Where it was scrolled to is kept** (`keptScrolls`, by the section's id) and put back when it is
  drawn again, unless songs start at their top (Preferences), when there is nothing to put back. A page
  that is restored (`captureViewState`) has these too. Moving a song in the setlist forgets them: they
  are by place.
- **A song shown as its lead sheet is kept further out** (`SHEET_KEEP_EXTRA`, 2 more either side than a song
  of lyrics): drawing it again engraves the sheet again, which costs more, so going back and forth between
  nearby songs does not. It is not kept for ever: a setlist of sheets drawn whole was slow towards its end
  (`chordless.perf.by_song`, `L<n>`, in `docs/OBSERVABILITY.md`, says how many were sheets on each song).
  It stays shown as its lead sheet (that is the song's, not what is drawn) and is engraved when it is drawn
  again. A change of instrument pitch engraves again only the sheets that are drawn.
- **Nothing is drawn or taken away while the page is being scrolled** (`#scrolling`, any `scroll`
  in the page): the queues wait until it has stopped for `SCROLL_SETTLE_MS` (150 ms). A song made in a row
  that is settling into a snap point, or in a page that is being scrolled to read, is what makes it stutter
  (and the first swipe on the iPad stopped between two songs; the layout check below is for that).
  The song that is about to be seen is the exception: it is drawn at once, as before.

## Not painted: the songs that are drawn and far

Where the browser has no `content-visibility` (Safari before 18), a song that is drawn and off the screen is
still composited and painted: each is a scroller with a layer and tiles of its own. A recording from an iPad
on iOS 17 (Safari's Web Inspector, `/ios-debugging.html`) showed the compositing, not scripts or layout, as the
cost that grew through the setlist, and a few frames at songs 11 and 12 of 16 about a quarter slower.

- **Hidden, not undrawn.** `#showNear(index)` (called at the start of `around`, so before the scroll) sets
  `data-near` on the songs within `NEAR_RADIUS` (1) of the one in view; `style.css` hides the others
  (`visibility: hidden`) when the row has `data-hide-far`, which the page sets where
  `CSS.supports('content-visibility', 'auto')` is false. A hidden song keeps its size and its place, so the snap
  points and the observer do not change, and it is shown before it is swiped to.
- **It does not replace drawing only the near songs.** Hiding skips painting and compositing, not making the
  elements, their layout and their memory: that is what the window and taking songs away are for.
- A guess, not a measured fix: whether it helps shows in `chordless.perf.by_song` for iPads
  after it is deployed.

## Tuned to the device

A fast device can draw songs ahead without a long frame, and should draw further, so that a swipe never
shows a song being drawn; a slow one should draw fewer. `js/setlist/window-tuner.ts` has three levels,
`ahead/keep`: 1/2, 2/4 and 3/5 (never wider: a long setlist drawn whole was slow, which is memory, above).

- **Starts wide, steps down.** A device with no history starts at the widest. The page measures the time
  between the animation frames that come one after the other as songs are drawn (`#next`: a gap of 50 ms
  or more is a long frame, `LONG_FRAME_MS`, so a song was dear to draw). Three long frames among the last ten
  songs drawn narrow it a level. (The frames of a page that is scrolling, or in the background, are not
  counted: nothing is drawn while it scrolls, and a gap of a second is the page having been away.)
- **Widens again slowly.** Sixty songs drawn with no long frame widen it a level, and each time it has had to
  narrow, it takes twice as long to be trusted again (up to eight times).
- **Kept for next time.** What it settled on is kept on the device (`setlist_window_learned`), so a slow
  iPad does not learn it again at every opening.
- **Pinned in Preferences.** "Drawing songs ahead": Automatic, or Few (1), Some (2), Many (3) songs either
  side. A pinned level is not tuned and does not change what was learned.
- It is only drawing that is measured, not scrolling or memory: a device that is smooth to draw on but
  slow to scroll through a long setlist is not narrowed by this. `chordless.setlist.window` on the open
  span (`auto:2`, `pinned:1`) and `chordless.perf.by_song` say whether it should have been.

## The layout checks

The row was seen stopped between two songs, and the header's round buttons squashed, on an iPad on
iOS 17: browser laying out with a stale width (`docs/OBSERVABILITY.md`, `chordless.layout.check`). It
was checked only after the screen was turned. The owner has seen it on devices with no turn, so the page
also asks for a check **when it opens** and **after the first swipe**, late (when iOS has settled), where
the check also puts a row stopped between two songs back on the nearest. `chordless.layout.phase` says
which: `settled`, `late`, `open`, `swipe`.

## What it does not do

- **Browser find and screen readers cannot see a song that is not drawn.** A song is reached by the
  overview, the route or a swipe, each of which draws it.
- **It does not make a song cheaper to draw.** The cost per song is still not understood
  (`docs/SPEED_TEST.md`); this caps how many are drawn at once.

## How to tell whether it worked

**On a device, in a recording** (Safari's Web Inspector, `/ios-debugging.html`): the page marks the timeline with
`console.timeStamp`: `song N` when song N (by its number in the setlist, from 1) comes into view, `overview`,
and `draw N` and `drop N` as a song is drawn or taken away. They show where in a recording each song was, so
the frames and compositing before and after each can be told apart without screenshots (which slow the device).
The call does nothing when no recording is running.

`chordless.setlist.drawn` on the `chordless.setlist.open` span is how many songs were drawn at first
(`chordless.setlist.songs` is how many there are). `chordless.setlist.first_paint_ms` and `.settled_ms`
are now of what was drawn, not of the whole setlist, so they should stop growing with the setlist:
`P50(chordless.setlist.settled_ms)` by `chordless.setlist.songs`, where `os.name` is `iPadOS`, before and
after.

`chordless.perf.by_song` on the leave span is the frames on each song in turn (the overview is -1):
`song:long frames/frames@songs drawn`, comma-joined, in the order they were seen, the last sixty. A
setlist that slows towards its end shows as the long fraction rising along the list, and, with the
count of songs drawn beside it, whether that follows how many are drawn. `chordless.perf.long_frames` is
still the total.

## Risks that were looked for

- Tests that assume every song is drawn (about a dozen): the test harness draws every song after it
  opens the page, unless a test asks for `windowed`, and `tests/setlist-page-lazy.test.ts` is of the
  window itself.
- A song reached before it is drawn: the cases are the page opening on a song (`/setlist/<id>/song/9`
  draws 7 to 9 before it scrolls there), a tap in the overview, a swipe, and the route changing.
- Melody mode (a song shown as its lead sheet) draws the song first if it is not drawn.
- Lazily drawn songs have the same section states, capo, tuning, pitch and annotations as the others
  (`tests/setlist-page-lazy.test.ts`).
