# Charts from PDFs

Reading the chart in a PDF as ChordPro, for songs that are not on SongSelect and for a leader's own chart of one that is. **The reader is built and not used yet**
("Slices", below).

## What was decided (the owner, 2026-12-30)

1. **A PDF's chart is for what the library lacks.** Until now a PDF was never imported as a chart. It can be, but:
   - **The library has the song from SongSelect, and the PDF says the same**: the PDF is dropped, and nothing is offered.
   - **The library does not have the song**: its chart is offered, and is imported as a ChordPro alone.
   - **The library has it, and the PDF is significantly different**: it is offered as a variant.
2. **It never takes the place of a song's default** when it is imported.
3. **Of an emailed PDF only the ChordPro read from it is kept**, never the PDF. (`src/privacy.html` and EMAIL_IMPORT.md, "Privacy", change with the slice that does so.)
4. **It is best effort.** A PDF with no text to read (a scan, or letters drawn as shapes) is refused, and so is one with no chords.

SongSelect's own chord sheet PDFs count as the song's ChordPro, as decided before (IMPORT_WIZARD.md, "The chord sheet's PDF").

## The reader

`readChartPdf` (`src/js/import/chart-pdf.ts`) takes every character and where it is drawn (`readPages`, `src/js/score/score-pdfjs.ts`, which the lead sheet reader uses too).
`readChartLayout` (`src/js/import/chart-layout.ts`) makes the ChordPro of them. It is one reader for all programs, and goes by place: a chord is put before the letter it stands over. What it has to allow for:

- **Two columns** are found where no row crosses, and several rows begin.
- **A font can say that its letters are wider than they are drawn** (SongSelect's since 2024). Their widths are measured from where the next letters are.
- **Raised parts of a chord** (`Eb²`) are put in its row, and **chords that touch** (`EmD`) are parted.
- **SongSelect's joined letters** ("fi", "fl") have no letters in the PDF. Their numbers in the font are the same in every PDF there is, and are looked up.
- **Notes stuck on a chart in OnSong** are the person's and are left out.
- **What could be read in two ways is kept as it is printed and listed** (`unsure`), for the step where a person checks the song.

A chord is where the PDF has it, right or wrong: many OnSong charts were typed with the chord a letter late (`w[D]orthy`), and that is not put right.

## Measured (2026-12-30)

`scripts/pdf-charts-report.ts` reads real PDFs, which are not committed. In the 61 emails kept for testing there are 456 different ones: 362 from OnSong, 92 from SongSelect and 2 older ones.

| | |
|---|---|
| refused | 2 (the older ones, whose words and chords are drawn as shapes) |
| lines that could be read in two ways | 8 |
| charts that name no section, which a person has to name | 32 |

33 of SongSelect's could be compared with SongSelect's own ChordPro, in any key:

| | found |
|---|---|
| section names | 213 of 217 |
| charts with every word the same | 25 of 33 |
| chords | 2384 of 2413 |
| chords on the very same letters | 2329 of 2413 |

**OnSong's have nothing to be compared with**, so how right their chords are has only been looked at by eye, in a few. No PDF from any other program has been tried.

## Slices

| # | Slice | State |
|---|---|---|
| 1 | The reader, and its measurement | built |
| 2 | A chord sheet's PDF in the import queue: SongSelect's as the ChordPro of its song (IMPORT_WIZARD.md, slice 5), any other as a chart of its own. The lines it was unsure of are marked where the song is checked | |
| 3 | An emailed PDF's ChordPro is held with the setlist, and compared with the variants of the song it is matched with: the closest is suggested | |
| 4 | From an email: import the song the library lacks, or a chart that is significantly different as a variant, through the same steps | |

**To be settled in slice 3**: how different "significantly" is. `compareCharts` (`library-repair.ts`) says whether the words or the chords differ, but an OnSong chart often has a section fewer, or a chord
simplified, and is not another arrangement for that. It is to be measured on the emails' charts of songs the library has.
