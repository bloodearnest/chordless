# The speed test

`/speed-test` runs through one of the person's own setlists on the device it is opened on, as they would use it, like
a game's benchmark, and gives a report to copy or send. It is for a device that feels slow, which only the device can
describe: an old iPad is the case it was made for. It is linked from the Contact page, and is a page of the app like any
other (`docs/ROUTING.md`).

It replaced (2 December 2026) a test of made-up songs drawn four ways in a box on the speed test page, which measured
the cost of the components but not what the person feels: their own charts, the setlist page's drawing of the songs
near the one in view, a sync, and a page that has been running a while. What that test found is below, as history.
Unlike a Web Inspector trace, which can only be taken of a Safari tab, this runs in the installed app too.

## What it does

The page asks whose setlists (each of the device's spaces, its Teams and its Personal space, the default first, as the
home page has its chips: a slow setlist could be in any of them), and lists that space's setlists, newest first. Choosing one (`js/speed-test/setlist-run-app.ts`)
opens it on its own page, as the person would, with a small banner at the bottom that says how far it has got. Then
(`js/speed-test/setlist-run.ts`), for each song in turn:

1. **Move to it**: the song's route, as the app moves to a song (a slide to a neighbour, `scrollToSection`). The frames
   are noted from then until the row has arrived at the song, its chart is drawn (the page draws the songs near the one
   in view, `docs/LAZY_SONGS.md`) and every component in it has rendered, and the browser has painted: `drawMs`, and the
   frames of the move.
2. **Scroll it to its end**, at a flick's speed (1200 px a second, `scrollDown`), or for 15 s at most: the frames of the
   scroll. Then it is put back at its top.

And then the whole setlist again. A song slow both times is slow for what it is; one slow only the second time is slow
for how long the page had been running (memory, or something that grows). For each song of each pass it also notes how
tall the song is (in screens), how many elements and shadow roots the whole setlist page has (does the page grow?), what
a sync wrote meanwhile (`data:change` events of origin `sync`), and the JavaScript heap where the browser says (not
Safari).

Frames are summarised as the page's own report does (`js/speed-test/measure.ts`, `js/telemetry/frames.ts`): how many,
how many long (50 ms or more), the worst, the median and the 95th percentile. The median shows the device's refresh rate
(8 ms at 120 Hz; 33 ms under Low Power Mode).

A touch or a key press anywhere stops it, and it comes back with what it had. It moves the page by replacing the history
entry, so the speed test page it comes back to is where back leaves from, as before. The live channel does not follow a
leader's song (`docs/LIVE_SYNC.md`), so nobody else's page moves with it. Nothing is saved: each song is left at its
top, as the app leaves one that is moved on from.

A page cannot make a real finger swipe: it scrolls as the app's own code does. Drawing, painting, compositing, a sync
and memory are the same as in use; how WebKit runs a finger's flick may not be.

If the page is hidden while it runs (the screen locks, another app comes in front) a browser makes no frames, and the
numbers are wrong: the report says so.

## What it says

`js/speed-test/report.ts` makes plain text: the Contact page's details (the Support ID, the version, the device, the
browser, the user agent: `js/app/contact.ts`), then the cores, reduced motion, whether there is a service worker and the
theme, when it ran and for how long, what the person wrote about the device (a box for anything else, and a choice for
Low Power Mode, which a page cannot see), the setlist's size and how long it took to open, and then each pass: a line
for the pass (its long frames, and its worst), and a line for each song. A song is said by its place in the setlist,
never its title. The wording of the report is in code, as the Contact page's is: it is for us to read.

The person can send it by copying it or by starting an email (`emailBody`, `emailLink`: the same as the Contact page).

## What goes to Honeycomb

When a test ends, each song of each pass is sent as a span, `chordless.speedtest.song` (`js/speed-test/telemetry.ts`,
through `recordSpan`), with the numbers as attributes. They go with the app's other usage reports and by the same
switch: **with usage reports off nothing is sent**, the page says so before the test and after it, and the report is
still there to copy or email. Reports are on unless a person turns them off (`docs/OBSERVABILITY.md`, Identity).

Each span has the same attribute names, so that Honeycomb can break down by them: `chordless.speedtest.id` (one per
test, shared by its spans), `.report_version` (3), `.songs`, `.passes`, `.pass`, `.song_index`, `.order` (its place in
the run), `.charted`, `.draw_ms` and `.open_ms` (left off if no frame came), the move's and the scroll's frames
(`.move_frames`, `.move_long_frames`, `.move_worst_ms`, `.move_median_ms`, `.move_p95_ms`, and the same for `scroll_`),
`.screens`, `.sync_writes`, `.elements`, `.shadow_roots`, `.heap_mb` (where the browser says), `.hidden`, `.stopped`,
`.total_ms`, `.cores`, `.reduced_motion`, `.controlled` (a service worker has the page), `.theme`, `.low_power` (what
the person said) and `.outcome`. The browser, OS, screen, pixel ratio, display mode and device id are on every span
already (`baseline.ts`). A test that cannot finish is one span, `chordless.speedtest.run`, with `.outcome` `error`, and
the error's class and message (`.error`, `.error_message`), as the app's other errors are. (Report versions 1 and 2 were
the made-up songs' test: `chordless.speedtest.run` spans with a `.variant`.)

- "Which songs are slow on that iPad?" is `SUM(chordless.speedtest.scroll_long_frames)` by `.song_index` and `.pass`,
  where `device.id` is the device's (its Support ID is the first eight characters).
- "Does it get slower the longer the page runs?" is the same by `.pass`, or `.order`; and `MAX(.elements)` by `.order`.

**What is not sent:** what the person writes in the note box (it could say anything: it is only in the report they copy
or email), and anything of a song but its place in the setlist: no title, lyric or chord.

## Where it is

| | |
| --- | --- |
| `src/js/speed-test/setlist-run.ts` | the run through a setlist, on whatever page it is given |
| `src/js/speed-test/setlist-run-app.ts` | the app's side: opening the setlist, the banner, stopping, coming back |
| `src/js/speed-test/measure.ts` | counting a page, waiting for its components, noting frames, scrolling, summarising frames |
| `src/js/speed-test/report.ts` | the report, and what the device says of itself |
| `src/js/speed-test/telemetry.ts` | the spans sent to Honeycomb |
| `src/components/app-speed-test.ts`, `src/components/speed-test-banner.ts`, `src/js/views/speed-test-view.ts` | the page, and the banner over the setlist |
| `tests/speed-test.test.ts`, `tests/speed-test-app.test.ts`, `tests/speed-test-telemetry.test.ts`, `tests/app-speed-test.test.ts` | unit tests, on a page that is laid out as the setlist's (`tests/fake-setlist-page.ts`) |
| `tests/speed-test.playwright.ts` | the test on the real setlist page |

## What it found

(The made-up songs' test, before 2 December 2026: songs drawn all at once in a box, four ways.)

The first run on the iPad that made this (iPadOS 17, Safari, the installed app, Low Power Mode on, 4
cores, 27 November 2026), settled time and the scroll's median frame:

| Songs | Real | Lyrics (no chords) | Plain |
| --- | --- | --- | --- |
| 5 | 694 ms | 639 ms | 128 ms |
| 16 | 3283 ms, 647 ms a frame | 3014 ms, 82 ms a frame | 187 ms, 33 ms a frame |
| 32 | 12111 ms, 205 ms a frame | 12086 ms, 189 ms a frame | 549 ms, 33 ms a frame |

(33 ms a frame is the 30 fps cap of Low Power Mode.) The real 16-song figure is what the same
device's own reports gave for a real setlist of that size (3.6 to 3.8 s), so the test is a fair
stand-in. What it says:

- It is not the amount of text: the plain page has as many elements as the real one and is 17 times
  faster to draw at 16 songs, and scrolls at the device's cap.
- Drawing does not depend on the chords: the components with no chords are as slow as with them,
  with a twentieth of the components. What is left is the song and section components.
- The time grows faster than the setlist: lyrics only took 0.64, 3.0 and 12.1 s at 5, 16 and 32 songs.
- Scrolling does depend on the chords (647 ms a frame with them, 82 without, at 16 songs).
- The same test on an Android phone in Chrome showed none of this (a steady 17 ms a frame), so it is
  the WebKit engine on a slow device.

Each section's show/hide control (`.hide-pill`) had a `backdrop-filter: blur(4px)`: one for every
labelled section, hidden outside edit mode, and drawn over an opaque background in both themes, so it
showed nothing. A backdrop blur is a costly layer in WebKit, and it matches the first three points
(it is on every section and absent from the plain page). It was removed. **That it was the cost is
a hypothesis**: rerun the test on the iPad, with Low Power Mode as it was, and compare `real` at 16
songs with the table above. The chord highlight (a tint behind each chord) was suspected for the
scrolling, and the person said turning it off made no noticeable difference, so it was left alone.

The removal did not change the test's numbers (16 songs, real: 3283 ms before and 3313 ms after, a
median scroll frame of 647 and 663 ms), so the blur was **not** the cost as the test measures it; the
person did say scrolling in a real setlist was much better afterwards, which the test (it scrolls the
whole page, not one song in a setlist) cannot confirm. What is left is the cost of drawing every
song at once, which grows faster than the setlist.

What the components cost, from the runs in Honeycomb (27 and 28 November, the iPad with Low Power
Mode off; `chordless.speedtest.shadow_roots` and `.components`):

| Songs | Shadow roots (real and lyrics) | Real (1,616 components at 16) | Lyrics (80 components at 16) |
| --- | --- | --- | --- |
| 5 | 25 | 694 ms | 595 ms |
| 16 | 80 | 3371 ms | 3028 ms |
| 32 | 160 | 12637 ms | 12003 ms |

`chord-display` was a Lit component with no shadow root (it rendered into its section's), so real has
twenty times the components of lyrics and the same shadow roots: the 1,536 chords cost about 340 ms
between them. The time follows the shadow roots (one a song and one a section), and grows as their
square (twice the roots, four times the time); nearly all of it is before the first paint (the build
call itself is under 10 ms). The Android phone grew in step with the setlist (625 and 1,038 ms for real
at 16 and 32). **That it is the sections' shadow roots is a hypothesis**: the `light` way, added to test
it, has one root a song; compare it with `real` on the iPad. WebKit shares a style resolver between
shadow trees with the same styles (since 2021, bug 225187), so what costs is not known: a Web
Inspector timeline would say whether it is style recalculation.

(Since 30 December 2026 a chord is part of its section's template, `renderChord` in `src/components/chord-text.ts`, and not a component. In a
production build in Chromium, at a quarter of the processor's speed, eight songs on a phone's width took 562 ms to draw in place of 651, the
median of 21 runs. It was not run on the iPad.)

**It was not the shadow roots.** The `light` way ran on the iPad on 1 December (Low Power Mode off): 16 songs took
3,165 ms with 16 shadow roots, against `real`'s 3,162 ms with 80; 32 songs 11,277 ms with 32, against 11,538 ms with 160.
A fifth of the roots made no difference, so the sections keep theirs. What costs is in what the components render, and
with only the songs near the one in view drawn (`docs/LAZY_SONGS.md`), little of it is paid at once.

Tapping a song from the overview slid the row across every song before it (`behavior: 'smooth'`, and
the row's own `scroll-behavior`), drawing each as it went: a very jerky slide on that iPad. A move
to a neighbour is still slid to; a longer one is a jump (`js/setlist/scroll-distance.ts`).

## A trace of a slow iPad

A Web Inspector timeline from a person's iPad on iOS 17.7 (1 December 2026, 136 s): a sixteen-song
setlist played through, each song scrolled, which grew laggy on the later songs. The page's
`console.timeStamp` marks (`song N`, `draw N`, `drop N`) divide it by song. What it showed:

- Not style or layout: each song's drawing took 4 to 30 ms of style and about 10 of layout, and the
  time on a song (4 to 10 s) 20 to 60 ms of style. With only the songs near the one in view drawn,
  the shadow roots are about as many on every song, so their cost could not grow along the setlist.
- Painting: each song painted 1 to 2 gigapixels on a screen of 1.3 megapixels, about five screens'
  worth a frame as it was scrolled; one frame had 2,002 paints of the same 383 by 55 box, at dozens
  of heights in two columns. That is the size and place of a section's show controls
  (`.section-controls`, right-aligned, with a shadow), which were on every section of every song
  hidden only by `opacity: 0`.
- Compositing: on songs 11 and 12 a frame's composite went from a median of 0.1 ms to 3 and 8 (a 90th
  percentile of 22 and 31 ms), with 32 and 43 frames over 50 ms, whose main thread was nearly idle.
- Smaller: a sync every few songs (about 1,000 IndexedDB events, 200 ms of script), and garbage
  collections of up to 167 ms.

The show controls are now left out of the page outside edit mode (`display: none`). **That they were
the cost is a hypothesis**: a trace of the same kind on the same iPad should paint far less while a
song is scrolled, with no slower compositing on the later songs.

## Reading a report

Look first at the line for each pass. If the second pass has many more long frames than the first, the page slows down
the longer it runs: compare the elements, shadow roots and heap from song to song (does the page grow?), and look for
syncs. If both passes are slow on the same songs, it is those songs: how tall they are, a lead sheet, annotations. Then
the frames: a median near the refresh rate with a few long frames is a device that is mostly fine and sometimes drops
one; a median over 30 ms is a device that is throttled (Low Power Mode) or overloaded by what it has open. A long move
to a song is its drawing; a long scroll is its painting.
