# Moving the setlist page into Lit

Agreed with the owner on 2026-12-30. The songs of a setlist are Lit components already (`<song-content>` and what is in it). What is round them is not: `SetlistPage`
(`src/js/setlist/setlist-page.ts`) and its helpers find and change about 150 parts of the page by hand.

## The approach

**`SetlistPage` keeps the logic** (what is saved, a sync, moving between songs), and is not made a component: that would be one very large change to the page used live.
New components draw, from properties that the page gives them. They render into the page itself and not a shadow root, as `style.css`, the speed test, the layout checks and the browser
tests find `.song-container`, `.section`, `#overview` and `#song-N`.

## The pull requests

Each is of use alone, and the work can stop after any of them.

1. **Two faults of the header** (done): a song twice in a row in two keys, and a fade that ended after the page had moved on.
2. **Small parts** (done): the live button (`<live-status>`), the words of the confirmation dialogs (`modal.ask(words)`), and the Add Song window (`<add-song-modal>`).
3. **The header**, drawn from one description of what it shows. Edit mode is in it: it is now set by hand on six parts, by `enterEditMode`, `leaveEditMode` (there are two) and the methods that
   show a key, a capo and a pitch.
4. **One song's place in the row**: its chart, the note for a song that is missing, and the one for a song that was deleted. A place is told by itself when to draw, so that one song a frame
   does not draw the row again.
5. **The row**: the overview, the places, and moving a song (`repeat`, keyed by the song). The riskiest.
6. **A lint rule** against changing a component's parts from outside (`querySelector`, then `hidden`, `textContent` or `classList`), and the docs.

## What must not change

- What LAZY_SONGS.md says: a song is drawn before it is seen, one a frame, and never while the page is scrolled. Lit renders in a microtask, so what scrolls to a new row waits for it first.
- Where a song was scrolled to, whether it is shown as its lead sheet and which sections are hidden stay with the song.
- The setlist page's tests pass with few edits. A test that has to be rewritten is said in the pull request, with why.

Before and after 4 and 5: the speed of 16 and 32 songs, and a preview on a real iPad or iPhone with `/speed-test`, by the owner. No test here makes a real finger swipe on iOS.

## Decided

- **Dragging a song in the overview** keeps moving the card itself as the finger moves (`overview-reorder.ts`): it has to, to be smooth.
- **Drawing only what changed when a sync arrives** (the whole row is drawn again today) is for after 5, in a pull request of its own, as it changes what happens.
