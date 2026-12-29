# Printing a setlist

**Print or save as PDF**, at the foot of the share dialog (the header's "Share or print" button, on the setlist's overview), opens the print dialog.
Print is there and not beside Share because a phone's header has no room for both next to a team's live icon. A received share has no share
dialog, so its header has a printer in place of Share, which opens the print dialog itself (`refreshShareButton`, `setlist-header.ts`).
The dialog has the choices, and then opens the browser's own print window. Choose a printer there, or "Save as PDF" for one PDF file of the whole
setlist. There is no PDF library: the page is laid out by the browser and a print stylesheet, so it works offline.

## What is printed

Each song starts on a page of its own and runs onto more pages if it needs them. A song has its title, its writers, a line of
"Key - G | Tempo - 72 | Time - 4/4" (and "Capo - 3"), its parts, and under them the notice SongSelect's own charts have.
The parts are in the order the chart is written, or in the leader's where they edited the song's structure for this setlist (docs/RECONCILE.md, "Drawn as the leader has it"). The order they are sung in is a line of codes under the title ("V1 C V2 C×2", `PrintSong.structure`), wherever the page
lists it (docs/RECONCILE.md, "The structure viewer"): the leader's, or the library's. A song printed as its lead sheet has the line only where the leader set an order.
An instrumental part with a singer's ad-libs is printed as its chords.

Two choices (`PrintMode`, `print-plan.ts`):

- **Every part of every song** (the default): whatever is hidden or collapsed on screen is printed. Each song prints as lyrics and chords,
  lyrics, chords, or its lead sheet (a song with none cannot be printed as one). The choice is per song, and starts at lyrics and chords every
  time the dialog opens: it is not remembered.
- **As shown now**: each part as the person has it set (`SectionController.resolve`: their choices in this setlist, then for the song,
  then their defaults). Hidden parts are left out; chords only or lyrics only as chosen. A song shown as its lead sheet prints its lead
  sheet. Edit mode is not printed.

**Which songs, and the capo** (both modes):

- **Songs.** The list (folded away: every song is in, and the dialog says "3 of 3") has a tick for each song, and All and None. A song left
  out is not printed (and what it prints as is not asked); none is no print. The page's footer is the song's place in the *whole*
  setlist ("song 5 of 7", `PrintSong.position` and `of`), however many are printed.
- **Chords for the capo.** On by default: the chords as played with the capo, as on screen, and "Capo - 3" in the line under the title.
  It is offered only where the capo controls are on (a song has a capo above 0 only then, `PrintHost.capo`) and at least one of the songs
  that are printed has one. Off, the chords are those of the key as written (capo 0). The capo is each person's own (docs/PERSONAL_LAYER.md).
- **Include sections that are not sung.** Offered only where a leader's edited structure leaves something out of a song that is printed, and on by default (the
  owner, 2026-12-27): paper cannot be tapped, so a section that is not on it is not there if it is sung after all. They come after the sung ones, under "Not sung",
  in italics and grey, at the same size (in black and white, italics alone). In "As shown now" a part the person hid themselves is still left out,
  and one of these that they have shown on screen is printed whether this is on or off.
- All are asked again each time the dialog opens: all songs, with the capo and what is not sung.

The key, capo, tuning and instrument pitch are the ones on screen (the capo unless it is turned off, above).

**Page layout** (`print-layout-picker.ts`: three small pictures to choose from, in the outline style of the app's icons, as a browser's own
print window draws the orientation it offers): portrait in one column or two, or landscape in two. **Landscape in one column is not offered**: a line the width of a wide page is too long to read at a glance, and a landscape page is for a music stand, where two columns is the point (a request for it, to the Worker, is two columns too, and the stylesheet sets a landscape page in two). **Portrait in two columns** is the default, and
it is asked again each time the dialog opens, like the rest.

- **We set the page's orientation**, so the print window's own Orientation choice is not ours to offer: `<setlist-print>` names a page
  (`page: print-portrait` or `print-landscape`) and `style.css` gives each its `size: portrait|landscape`. A named page, as an `@page` rule
  cannot be in a shadow root. The paper is the person's own (A4, Letter), only turned. Chromium and the iOS PDF follow it (checked: the PDF's
  pages are 792 x 612 in landscape); desktop Safari has been patchy with a page's `size`, which is untried here.
- **Two columns** are CSS multi-column on a block around the chart (`.chart`), below the title and above the notice, which are the page's
  width; the repeating header and footer are too. A part is kept whole in a column (`break-inside: avoid`), and the columns go on to the next
  page when they are full, and are even on the last one (not `column-fill: auto`, which made a page of nothing after it). The words are 10.5pt
  (chords 9.5pt), not 12pt, as a column is half a page. A lead sheet is an engraved image and stays whole.
- **On a short screen** (under 700px tall: an iPhone SE) the explanations under "What to print" are hidden, and the pictures and gaps are smaller, so that the dialog fits without scrolling (docs/TESTING.md, "Mobile layout"). A runner's fonts are wider than a developer's: the iOS dialog has to fit with room to spare, as one that fitted by a pixel locally overflowed by 42 on GitHub's.
- The layout goes to the Worker with the rest (`landscape`, `columns`), which prints the same page: `print-page.ts` sets it on the paper.


A **Black and white** box (off each time the dialog opens) makes the chords, annotations, grey text and small print all black, for a
printer with no colour or a page to be copied (`black-and-white` on `<setlist-print>`).

## The notice

`printNotice`: a chart that came from SongSelect keeps its own trailer (`CCLI Song #`, the writers, the copyright, "For use solely
with the SongSelect Terms of Use", `CCLI License #`), with the church's licence added if the trailer has none. A chart typed by hand
gets the copyright, and `CCLI Song # N | CCLI License # N`, that it has, and nothing it does not: never a claim the chart does not make
(docs/CCLI.md). To take less room it is set in 7pt, and two things are left out of it because the page says them already: the
**licence's own line**, joined to the song's on one line (`CCLI Song # 123 | CCLI License # 555`), and the **writers' line**, only
when it is the same writers as the page prints under the title (compared without capitals, commas, "and" and "&": `printAuthor`).
A writers' line that differs stays, as the chart's notice. Everything else of the trailer is kept as it is: the copyright and the
terms are what CCLI's licence asks to travel with a song (docs/CCLI.md, "The notice travels with it"). A lead sheet carries the notice of
its own (`<score-view>`), and the setlist's name and the song's place are at the top of every page (below). The licence is the space's
`ccliLicence`, else the one the chart carries.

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
- **No browser header or footer.** A browser prints its own line (the date, the address, "1/16") in the page's margin, and none where the page has no margin. So `@page` has a margin of 0 (`style.css`) and the margin is the padding of the cells of each song's table (14mm), which repeat with it on every page. The person can still turn the browser's line on in the print window, which then prints over the padding.

## Annotations, and edit mode

The annotations a person has on a song (docs/ANNOTATIONS.md: the setlist's for everyone, and their own) are printed with the chart: the
page gives `PrintSong.annotations` (`AnnotationsController.chartAnnotations`), which the Worker is sent too, and in "Black and white" they
are black like everything else. Edit mode is `<body>`'s, so a page printed while editing would print the editor's controls ("+ Annotation on
the whole song"): `<song-display>` has none until it is given `editMode`, which `<setlist-print>` never gives it, so the paper has none whatever the page was doing.
`tests/setlist-print.test.ts` and `tests/setlist-print.playwright.ts` cover both.

## Every page says which song it is

Each song is a `<table>` (`setlist-print.ts`), for the one thing only a table repeats: its `<thead>` and `<tfoot>` print on **every page the song
is on**, in Chrome, Safari and Firefox alike (checked in Chromium's PDF; the others by their engines' rules).

- **The top of every page**: the setlist's name, small, and **Song 3 of 7**, in bold 12pt (the setlist's place, whichever songs are printed:
  `PrintSong.position` and `of`). Not in the notice, where it was too subtle.
- **The foot of every page**: the CCLI notice, at the bottom of a page that is full. So the notice is on each page of a long song, as the licence
  asks of a copy of a song, and a page torn off still has it. The last page of a long song has it after its content, not at the page's foot
  (a table's height is the first page's). A single page song has it at the foot.
- The title, writers and key are the table's first page only.

- **The bar grid on paper** is the same grid as on a screen (`bar-grid.ts`, `bar-columns.ts`): there is no layout of its own for paper, and no rule for a print medium.
  What differs are the inputs: the width it is laid out at, the size of the chords (11pt, 9.5pt in two columns, against the screen's 1.2rem), and that a print has no
  backgrounds.
  - **It is measured, at the width it prints at.** The grid measures what its bars need from a laid-out page, and the paper is never on a screen (`display: none`
    until the print), so `ready()` lays it out where nobody sees it (`measuring`: off the left of the screen, hidden, at the page's width, A4's, 210mm or 297mm
    turned, with the columns and the text sizes it prints with) until its grids have chosen how many bars go to a line and how wide a cell is (`measureGrids`),
    and the print is made with that: a crowded bar takes two cells, or its chords are squeezed, as on a screen. The grids of the paper are laid out among
    themselves (`Columned.group`), not with those of the page, so measuring a column of paper does not change the page it is made on.
  - **Its sizes are in step with the chords** (`--u`, a unit that is a nineteenth-and-a-fifth of the chord size: 1px at the screen's default, 1.2rem). The lines of a bar,
    the room round the chords and the height of a bar are all in it, so a bar is the same bar at any chord size. They were fixed pixels, for a screen, and on paper a
    repeat sign was printed over the first chord, and a bar and its barlines were twice as tall as the chord. `tests/bar-grid-scale.playwright.ts` checks it over the
    media and the chord sizes.
  - **A grid that has not been measured** has cells of eight chord heights, as many to a line as fit, in every medium (not none, which printed a gap where the chords
    were). It is the layout until the page has chosen one.
  - **The barlines are backgrounds** (gradients), which a print leaves out unless the element asks for them to be kept (`print-color-adjust: exact` on `.bl`): the Worker
    makes its PDF with backgrounds off (`printBackground: false`), and so does a browser's print unless the person turns "Background graphics" on.

- **A long line of words and chords, set over several lines** (a column is narrow, so more of them wrap): every word has a place for a chord over it, an empty one where
  it has none, so that the words on a line sit on one baseline. The end of a long lyric with no chord over it then had a blank row above it, as tall as a row of
  chords, which read as a gap. `collapseEmptyChordRows` (`src/js/chart/chord-rows.ts`, run by `<song-section>` when it is laid out at a new width) takes the empty places
  from the words of each line that has no chord at all (`no-chords`); a word with a chord, and the words beside one, keep theirs. It is the same on a screen.

## Where the browser cannot print

The installed app on an iPhone or iPad has no print window: `window.print()` does nothing in a home-screen web app (a Safari tab
prints). `runningAsIosApp()` (`install.ts`) says so, and then the dialog says "Make PDF", not "Print":

1. **Make.** `makePdf` (`print-controller.ts`) draws the paper here first, for the state each part is in (`collectStates`), then
   sends the songs as data to `POST /api/print/pdf` (`worker/src/print-pdf.ts`): the same `PrintSong` list, with `states`, the
   options and how the chords are shown (`currentDisplayPreferences`). A lead sheet is not sent: a song that was to print as one
   is its chart. What is sent of it is the bars each part is drawn in (`cues.placements`, a few kilobytes: `docs/JAZZ_CHARTS.md`), without
   its notes, so a part with no words, or shown as chords, prints as bars on the same grid as the page. The Worker needs a session, takes at most 60 songs and 4 MB, and is limited to 6 a minute per account (`PRINT_PDF`).
2. **The Worker** opens `/print.html` (`src/print.html`, `print-page.ts`: nothing but `renderPrint`) in Cloudflare Browser
   Rendering (`[browser]` in `wrangler.toml`, `@cloudflare/puppeteer`), calls `renderPrint(payload)`, which draws `<setlist-print>` and
   resolves when it is ready, and prints the page with `page.pdf()`: the same stylesheet and the same component as a browser's print,
   so the pages are the same. It keeps nothing and reads nothing from D1 or R2: the songs are the caller's own copy.
3. **Share.** The dialog's button is then "Share PDF", with iOS's own share symbol (the square with an arrow rising from it: the `share-up` icon, not the three joined circles that the setlist's Share button has) so that it is the button people know opens the share sheet: a second tap, as the share sheet has to be asked for by a tap, and the render
   takes several seconds. `sharePdf` gives it to `navigator.share` (Print, Save to Files and AirPrint are in the sheet), or opens it
   where there is no share sheet for files. Changing a choice in the dialog makes the PDF stale: the button says "Make PDF" again.

Cost: Browser Rendering is billed by the browser hour (10 a month are included in the Workers Paid plan, then $0.09 an hour, with
10 concurrent browsers included, at 2026-12-13: check the current pricing page). A PDF takes a few seconds, so use is a rounding error.
The privacy page says what is sent (`src/privacy.html`, "Printing a setlist"). Offline, or signed out, it fails with a toast.

Not run in tests: Cloudflare's browser (the Worker's route is tested with a stand-in, `tests/print-pdf.node.test.ts`) and the share
sheet. What is tested is that the page the Worker prints from, given a payload, prints to the right PDF in Chromium
(`tests/setlist-print.playwright.ts`), and that the client sends what the Worker takes.

## Not done

- A page of a long song says which song it is, not which page of it: a browser's print has no counter per song (`counter(page)` is the document's, only in page margin boxes, which Chrome has and Safari and Firefox do not, and a `counter-reset: page` at each song did not restart it in Chrome). A page after the song's first has no title block, which is how to tell it.
- Whether a browser says "after print" differs (iOS Safari may not): the paper then stays, hidden, until the next print replaces it.
- The PDF the Worker makes has no lead sheets, and the dialog says so ("does not support printing lead sheets, only ChordPro charts", the lead sheet choice is off for every song and the as-shown-now note leaves it out; `makePdf` still sends a chart if one is asked for anyway): Verovio in Cloudflare's browser is untried.
  The route itself was never run against the real Browser Rendering by the tests; the first deploy is the first run. The fonts there are
  its own, so lyrics may be set in a different typeface from the screen's.
