# Derived charts: throwaway scripts (not code of the app)

Kept so the measurements in `docs/DERIVED_CHARTS.md` can be repeated. **Not tested, not linted, paths hard-coded** (the
worktree root, `/home/wavy/chordless/export` for the SongSelect exports, `/tmp/jz/...` for output). They need the exports
(charts and lead sheet PDFs), which are copyrighted and are never committed. To be replaced by a tested script and module
(`docs/DERIVED_CHARTS.md`, the plan).

- `reconcile4.ts`: the prototype of a chart made from the lead sheet that takes its layout from the authored chart (joins split
  words, spelling, line ends by aligning with the authored section, section names, near-miss words), and the measurements of each
  step over all the songs (authored lines reproduced exactly, line-end F1, section names found, the causes of what is left).
- `cover2.ts`: how much of the authored chart's word pairs a folder of generated charts has. `tune.ts`: the line-break weights
  scored against the authored line ends. `worst.ts`: the authored lines a generated chart lacks, per song.
- `all-new.ts`, `gen-new.ts`: generate a chart from every lead sheet, or from a few, with `src/js/derive-chordpro.ts`.
  `port.ts`: run the detector (`src/js/chart-diff.ts`) over those. `meas.ts`, `syl2.ts`: dump the reader's measures and syllables.
- `gen.html`, `gen-shot.cjs`: a page that shows the SongSelect chart and a generated chart side by side in the app's own
  `<song-display>` (served by a Vite root at `/tmp/jz/site`), and a Playwright script to take screenshots of it.
