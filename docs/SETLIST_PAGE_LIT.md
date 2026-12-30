# Moving the setlist page into Lit

Agreed with the owner on 2026-12-30, and **done** the same day. The songs of a setlist are Lit components already (`<song-content>` and what is in it). What is round them is not: `SetlistPage`
(`src/js/setlist/setlist-page.ts`) and its helpers find and change about 150 parts of the page by hand.

## The approach

**`SetlistPage` keeps the logic** (what is saved, a sync, moving between songs), and is not made a component: that would be one very large change to the page used live.
New components draw, from properties that the page gives them. They render into the page itself and not a shadow root, as `style.css`, the speed test, the layout checks and the browser
tests find `.song-container`, `.section`, `#overview` and `#song-N`.

## The pull requests

Each is of use alone, and the work can stop after any of them.

1. **Two faults of the header** (done): a song twice in a row in two keys, and a fade that ended after the page had moved on.
2. **Small parts** (done): the live button (`<live-status>`), the words of the confirmation dialogs (`modal.ask(words)`), and the Add Song window (`<add-song-modal>`).
3. **The header** (done): `<setlist-header>` draws it from one description, which `SetlistHeader` works out from the page (`#shown`). Whatever has changed, the page says `header.refresh()`.
   Edit mode is read there, and no part has a copy to be set. It draws at once and not in a microtask, so a song's key is never beside another's chart. While the controls fade to another
   song they stay the one before's; the lead sheet's colour does not wait for that.
4. **One song's place in the row** (done): `<setlist-song>` is the `.section` itself, `#song-N`, and not something in it. It draws the chart, the note over a song that was deleted and the one
   for a song that is missing, from what the page works out (`songInPlace`). `DrawingController` tells each by itself when to draw (`show`, `takeAway`), which it does at once. Measured in a
   production build, with 16 and 32 songs: as before.
5. **The row** (done): `<setlist-row>` is the scroller itself, `.song-container`, with the overview and a `<setlist-song>` for each song. `show` has new places for a setlist, and `move` takes one to
   another place with all that is drawn of it, and no other out of the page. A place has a key of its own and not its song's, as another version of a song is put in the place of the one there.
   What the overview shows is worked out in one place (`OverviewController.shown`).
6. **A lint rule** (done): `lint/no-hand-changed-ui.grit` refuses an element's text, class or `hidden` set from outside it, and elements moved by hand. A component may say these of itself. Seven places
   say why they are left, and three files are left out in `biome.json`: dragging a song in the overview, placing the annotations of a line by measuring it, and the editor of the app's words, which is for developers.

## What must not change

- What LAZY_SONGS.md says: a song is drawn before it is seen, one a frame, and never while the page is scrolled. Lit renders in a microtask, so what scrolls to a new row waits for it first.
- Where a song was scrolled to, whether it is shown as its lead sheet and which sections are hidden stay with the song.
- The setlist page's tests pass with few edits. A test that has to be rewritten is said in the pull request, with why.

Before and after 4 and 5: the speed of 16 and 32 songs, and a preview on a real iPad or iPhone with `/speed-test`, by the owner. No test here makes a real finger swipe on iOS.

- **The library's song page has the same parts** (`<app-header>`, `<musical-metadata-display>`, `<song-settings-popover>` with the key picker, `<song-bar>`) and the same margins, with a template of its own (`library-view.ts`). It has no tempo, capo, pads or annotations to change, and an Add to Setlist button. The two are kept alike (the owner, 2026-12-30): a change to
  how a part looks or works is made in the part, and one to what the header offers is looked at in both. Pictures of both are compared before and after.

## Decided

- **Dragging a song in the overview** keeps moving the card itself as the finger moves (`overview-reorder.ts`): it has to, to be smooth.
- **Drawing only what changed when a sync arrives** (the whole row is drawn again today) is for after 5, in a pull request of its own, as it changes what happens.
