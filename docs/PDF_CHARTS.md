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

**OnSong's were compared with SongSelect's ChordPro of the same song** (the owner's idea): 297 of the 362 are of 82 songs in the export, found by CCLI number (75) or by their words (222). They are other
people's transcriptions, so only the lines with the very same words were compared (4652 of 5674), in whatever key each is, and a chord counts as the same by its root and whether it is minor:

| of the 7916 chords on those lines | |
|---|---|
| SongSelect has the same chord on that word or the one beside it | 7431 (94%) |
| on that word | 7087 (90%) |
| on the very same letter | 6132 (77%) |

Of those on the word but not the letter, most are one letter late (531) or two (244), as they were typed. In the charts that agree least, the differences looked at were other arrangements and not misread. So these are the least
the reader gets right, not its faults. It does not say how many chords the reader missed, as OnSong charts often leave out the chords of later verses. The comparison was a throwaway script: slice 3 needs it again, and is to keep it.

No PDF from any other program has been tried.

## Slices

| # | Slice | State |
|---|---|---|
| 1 | The reader, and its measurement | built |
| 2 | A chord sheet's PDF in the import queue: SongSelect's as the ChordPro of its song (IMPORT_WIZARD.md, slice 5), any other as a chart of its own. The lines it was unsure of are marked where the song is checked | |
| 3 | An emailed PDF's ChordPro is held with the setlist, and compared with the variants of the song it is matched with: the closest is suggested | |
| 4 | From an email: import the song the library lacks, or a chart that is significantly different as a variant, through the same steps | |

**To be settled in slice 3**: how different "significantly" is. `compareCharts` (`library-repair.ts`) says whether the words or the chords differ, but an OnSong chart often has a section fewer, or a chord
simplified, and is not another arrangement for that. It is to be measured on the emails' charts of songs the library has. To begin from: of the 287 of those charts with 8 chords
or more to compare, 225 agree with SongSelect's on 90% of them, 48 on 70 to 90%, and 14 (7 songs) on fewer.
