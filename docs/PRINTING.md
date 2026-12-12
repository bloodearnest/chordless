# Printing a setlist

The **Print** button (a printer, by Share, on the setlist's overview; also on a received share, as printing writes nothing back)
opens a dialog and then the browser's own print window. Choose a printer there, or "Save as PDF" for one PDF file of the whole
setlist. There is no PDF library: the page is laid out by the browser and a print stylesheet, so it works offline.

## What is printed

Each song starts on a page of its own and runs onto more pages if it needs them. A song has its title, its writers, a line of
"Key - G | Tempo - 72 | Time - 4/4" (and "Capo - 3"), its parts, and under them the notice SongSelect's own charts have.

Two choices (`PrintMode`, `print-plan.ts`):

- **Every part of every song** (the default): whatever is hidden or collapsed on screen is printed. Each song prints as lyrics and chords,
  lyrics, chords, or its lead sheet (a song with none cannot be printed as one). The choice is per song, and starts at lyrics and chords every
  time the dialog opens: it is not remembered.
- **As shown now**: each part as the person has it set (`SectionController.resolve`: their choices in this setlist, then for the song,
  then their defaults). Hidden parts are left out; chords only or lyrics only as chosen. A song shown as its lead sheet prints its lead
  sheet. Edit mode is not printed.

The key, capo, tuning and instrument pitch are the ones on screen.

A **Black and white** box (off each time the dialog opens) makes the chords, annotations, grey text and small print all black, for a
printer with no colour or a page to be copied (`black-and-white` on `<setlist-print>`).

## The notice

`printNotice`: a chart that came from SongSelect keeps its own trailer, line for line (`CCLI Song #`, the writers, the copyright,
"For use solely with the SongSelect Terms of Use", `CCLI License #`), with the church's licence added if the trailer has none. A chart
typed by hand gets the copyright, `CCLI Song #` and `CCLI License #` it has, and nothing it does not: never a claim the chart does not
make (docs/CCLI.md). A lead sheet carries the notice of its own (`<score-view>`), and the setlist's name and the song's place are at
the foot of every song. The licence is the space's `ccliLicence`, else the one the chart carries.

## How it works

- `print-controller.ts`: `printChoices` (the songs, and which have a lead sheet), `buildPrintSongs` (each song as it prints, from the
  page as it is now: `SetlistPage._printHost()`), and `printSongs`.
- `<setlist-print>` (`src/components/`) is the paper. `printSongs` puts it in `<body>` just before `window.print()` and takes it out on
  `afterprint`; it is `display: none` on screen. `ready()` waits for every chart to be drawn, every part to be in its state, and every
  lead sheet to be engraved.
- `style.css` (the `@media print` block) hides everything in `<body>` but the paper and removes the app's fixed height. `@page` (no margin: see below)
  is there too.
- **Always light.** The paper sets the light theme's colours, a fixed text size in points, and `color-scheme: light` on itself, so
  neither the dark theme, the reader's own chord and annotation colours, their tints (chord and annotation highlights) nor the screen's
  text size reaches the page. Tints are for the screen: they are reset on the paper, and a test checks it. Custom properties inherit into the charts'
  shadow roots, which is how it reaches them.
- A part is not cut across two pages: `song-section` is `display: block` in print with `break-inside: avoid` (a custom element is inline by default, and an inline box is never kept whole), so a part that does not fit goes to the next page whole. A part longer than a page has to be cut. A song's title is kept with its first part.
- **No browser header or footer.** A browser prints its own line (the date, the address, "1/16") in the page's margin, and none where the page has no margin. So `@page` has a margin of 0 (`style.css`) and the margin is padding on each song (14mm, `box-decoration-break: clone` so that it is on every page a song runs onto). The person can still turn the browser's line on in the print window, which then prints over the padding.

## Not done

- The notice is at the foot of a song's last page: each song is at least a page tall (`min-height: 100%`, with `<html>`, `<body>` and the paper at `height: 100%` in print, so it is the page's, whatever the size of the window; `100vh` was tried first and is the window's height in a real print, though it is the page's in headless Chromium). A song longer than a page has its notice after its last part, and if that part fills the page the notice has a page of its own (a flex item cannot be kept with the part before it).
- Whether a browser says "after print" differs (iOS Safari may not): the paper then stays, hidden, until the next print replaces it.
