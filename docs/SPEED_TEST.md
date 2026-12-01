# The speed test

`/speed-test` times made-up songs on the device it is opened on, and gives a report to copy or send. It
is for a device that feels slow, which only the device can describe: an old iPad is the case it was
made for (iOS 17 has no `content-visibility`, so every song of a setlist is laid out at once).

It is linked from the Contact page, and is a page of the app like any other (`docs/ROUTING.md`).

## What it does

It draws a setlist of made-up songs (`js/speed-test/chart.ts`: four sections of six lines, eight
words to a line and a chord over every other word, the same on every device and every run) in a
scrolling stage on the page, four ways (`js/speed-test/variants.ts`), at 5, 16 and 32 songs:

| Way | What it is | What comparing it shows |
| --- | --- | --- |
| `real` | `song-display`, `song-section` and `chord-display`, as a setlist is drawn | the whole cost |
| `lyrics` | the same components, with no chords | what the chords cost: each chord is a component of its own |
| `light` | the real components, with each `song-section` in its song's shadow root and none of its own | what a shadow root for each section costs (one root a song, not one a section) |
| `plain` | the same words and chords as ordinary elements, with no custom element or shadow root | what the text costs by itself, with none of the components' |

Real against plain says whether the components are the cost; real against lyrics says whether it is
the chords; real against light says whether it is the sections' shadow roots. (`light` turns on
`SongSection.renderInLightDom` while its songs make their sections, and gives each song's root the
sections' styles with `:host` as the section element; the app never sets it. Report version 2 has it.) If plain is as slow, the answer is to draw less (only the songs near the one in view),
not to change how a song is built.

Each timing (`js/speed-test/runner.ts`, `measure.ts`) gives:

- `buildMs`: the call that puts the songs in the page.
- `firstPaintMs`: until the browser had painted after it. The page's own report has the same measure
  for a real setlist (`chordless.setlist.first_paint_ms`, `docs/OBSERVABILITY.md`).
- `settledMs`: until every component under the page had rendered (a song makes its sections, a
  section its chords: each is waited for), and the browser had painted after that.
- the size of the page: elements, shadow roots and components, counted inside every shadow root.
  (The page's `chordless.setlist.dom_elements` counts the page and each song's shadow root and no
  deeper, so it is smaller than the page is.)
- how smoothly it scrolls: the stage is scrolled at a flick's speed (1200 px a second) for 2.5 s, and
  the gaps between `requestAnimationFrame` callbacks are summarised: frames, long ones (50 ms or
  more, as `js/telemetry/frames.ts` counts them), the worst, the median and the 95th percentile. The
  median shows the device's refresh rate (8 ms at 120 Hz; 33 ms under Low Power Mode).

A first drawing of one song is not timed (the first is slower than the rest for reasons that are not
the page's). The songs are made before the clock starts, and the page says what is next before each
timing begins, so neither is in a timing. The run takes about a minute on a slow device; it can be
stopped, and gives what it had. Leaving the page ends it.

If the page is hidden while it runs (the screen locks, another app comes in front) a browser makes
no frames, and the numbers are wrong: the report says so.

## What it says

`js/speed-test/report.ts` makes plain text: the Contact page's details (the Support ID, the version,
the device, the browser, the user agent: `js/contact.ts`), then the cores, reduced motion, whether
there is a service worker and the theme, when it ran and for how long, what the person wrote about the device
(a box for anything else, and a choice for Low Power Mode, which a page cannot see), and a line for each timing.
The wording of the report is in code, as the Contact page's is: it is for us to read. A line is
for a timing, so a report that stopped early is shorter.

The person can send it by copying it or by starting an email (`emailBody`, `emailLink`: the same as the
Contact page).

## What goes to Honeycomb

When a test ends, each timing is sent as a span, `chordless.speedtest.run` (`js/speed-test/telemetry.ts`,
through `recordSpan`), with the numbers as attributes. They go with the app's other usage reports and
by the same switch: **with usage reports off nothing is sent**, the page says so before the test and
after it, and the report is still there to copy or email. Reports are on unless a person turns them
off (`docs/OBSERVABILITY.md`, Identity), so by default the timings reach us without anyone sending
anything, under the device's id: that is what makes "how does this run on an old iPad?" a query across
every device that has run it, rather than a message from each.

Each span has the same attribute names, so that Honeycomb can break down by them (an id, or a
variant or a size, is a value, never part of a name): `chordless.speedtest.id` (one per test, shared
by its spans), `.variant`, `.songs`, `.order` (its place in the run: a device that gets hot is slower
later), `.build_ms`, `.first_paint_ms`, `.settled_ms` (both left off if no frame came), `.elements`,
`.shadow_roots`, `.components`, `.scroll_frames`, `.scroll_long_frames`, `.scroll_worst_ms`,
`.scroll_median_ms`, `.scroll_p95_ms`, `.hidden`, `.stopped`, `.total_ms`, `.cores`,
`.reduced_motion`, `.controlled` (a service worker has the page), `.theme` (`light`, `dark` or
`unknown`: the theme the page was drawn in), `.low_power` (`on`, `off` or
`unknown`: what the person said, as a page cannot see it), `.outcome` and `.report_version`. The
browser, OS, screen, pixel ratio, display mode and device id are on every span already
(`baseline.ts`). A test that cannot finish is one span with `.outcome` `error`, and the error's class
and message (`.error`, `.error_message`), as the app's other errors are.

- "Where does the time go on an iPad?" is `P50(chordless.speedtest.settled_ms)` and
  `P95(chordless.speedtest.scroll_long_frames)` by `chordless.speedtest.variant` and
  `chordless.speedtest.songs`, where `os.name` is `iPadOS`.
- "Is it the components?" is the same for `real` against `plain`. "Is it the chords?" is `real`
  against `lyrics`.
- A device's own tests are `device.id` (the Support ID is its first eight characters).

**What is not sent:** what the person writes in the note box (it could say anything: it is only in the
report they copy or email), and anything of a song. The songs are made up, so no title, lyric or
chord of anyone's has been in the test. The Support ID is in the report, and the device id is on
every span, as it is for every report.

## Where it is

| | |
| --- | --- |
| `src/js/speed-test/chart.ts` | the made-up songs |
| `src/js/speed-test/variants.ts` | the four ways of drawing them |
| `src/js/speed-test/measure.ts` | counting a page, waiting for its components, timing a drawing, scrolling, summarising frames |
| `src/js/speed-test/runner.ts` | running every size and way, in order, with progress and stopping |
| `src/js/speed-test/report.ts` | the report, and what the device says of itself |
| `src/js/speed-test/telemetry.ts` | the spans sent to Honeycomb |
| `src/components/app-speed-test.ts`, `src/js/views/speed-test-view.ts` | the page |
| `tests/speed-test.test.ts`, `tests/speed-test-telemetry.test.ts`, `tests/app-speed-test.test.ts` | tests (small sizes: a setlist of one or two songs) |

## What it found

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

`chord-display` is a Lit component with no shadow root (it renders into its section's), so real has
twenty times the components of lyrics and the same shadow roots: the 1,536 chords cost about 340 ms
between them. The time follows the shadow roots (one a song and one a section), and grows as their
square (twice the roots, four times the time); nearly all of it is before the first paint (the build
call itself is under 10 ms). The Android phone grew in step with the setlist (625 and 1,038 ms for real
at 16 and 32). **That it is the sections' shadow roots is a hypothesis**: the `light` way, added to test
it, has one root a song; compare it with `real` on the iPad. WebKit shares a style resolver between
shadow trees with the same styles (since 2021, bug 225187), so what costs is not known: a Web
Inspector timeline would say whether it is style recalculation.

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

On a device that is slow, look first at `real` against `plain` at the same size, then `real` against
`lyrics`. Then the page's size (`elements`, `shadow roots`, `components`), and the scrolling: a high
share of long frames with a median near the refresh rate is a device that is mostly fine and
sometimes drops frames; a median over 30 ms is a device that is throttled (Low Power Mode) or
overloaded by everything it has open or by browser extensions that run on every page.
