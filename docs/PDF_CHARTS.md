# Charts from PDFs

Reading the chart in a PDF as ChordPro, for songs that are not on SongSelect and for a leader's own chart of one that is. **Built**, for what is
brought to Import Songs and for the charts of an emailed setlist.

## What was decided (the owner, 2026-12-30)

1. **A PDF's chart is for what the library lacks.** Until now a PDF was never imported as a chart. It can be, but:
   - **The library has the song from SongSelect, and the PDF says the same**: the PDF is dropped, and nothing is offered.
   - **The library does not have the song**: its chart is offered, and is imported as a ChordPro alone.
   - **The library has it, and the PDF is significantly different**: it is offered as a version.
2. **It never takes the place of a song's default** when it is imported.
3. **Only the ChordPro read from a PDF is kept**, never the PDF, whichever way it came. A lead sheet's PDF is kept, as reading its music is hard and the reader has been put right many times since: songs are read again
   from their PDFs. A chart is much simpler to read, and is not the usual way in. If one was read wrong, its ChordPro can be edited, or the PDF brought again. (EMAIL_IMPORT.md, "Privacy", says where an emailed one's is.)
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
the reader gets right, not its faults. It does not say how many chords the reader missed, as OnSong charts often leave out the chords of later verses. The comparison was a throwaway script. The app's own is `chordDifferences`, below.

No PDF from any other program has been tried.

## Slices

| # | Slice | State |
|---|---|---|
| 1 | The reader, and its measurement | built |
| 2 | **PDFs in the import queue (built).** "In the import queue", below | built |
| 3 | **Emailed charts (built).** Held with the setlist, compared with the versions of each song, and imported from there as a song or a version: EMAIL_IMPORT.md, "The chart of a song" | built |

## In the import queue (built)

- **A PDF that is no lead sheet is read as a chart by the Worker**, and from then on it is a ChordPro that waits like any other (`readChartOfPdf`, `worker/src/song-imports.ts`). The PDF is not kept, from here either. That it came from
  one, and which lines are not sure, are written in the waiting chart as directives of our own (`src/js/import/pdf-chart.ts`), and taken out before it is saved.
- **A chart that prints no title or key** is given those of its file's name (`Living Hope-chords-Bb.pdf`).
- **It is SongSelect's if SongSelect printed it** ("For use solely with the SongSelect® Terms of Use"). A church's licence number at the foot is no sign of that: OnSong prints it on any chart.
- **SongSelect's needs its lead sheet**, as its ChordPro does, unless the library has the song with it already. Its own ChordPro takes the PDF's place if it comes, and the PDF never takes the ChordPro's.
- **The library's song is looked for by its words too** (`closestByWords`): a leader's PDF is often named by its first line. It is the song where half the lines of either are in the other. Of 454 real PDFs none came near that for another song. (Any other import is looked for so too: SONG_VERSIONS.md, "A song the library has under another name".)

### How different

**The person always decides, and is only given a suggestion** (the owner, 2026-12-30). A PDF of a song the library has is always asked about, with every choice open. What is chosen to begin with
goes by how many of its chords are others (`chordDifferences`, `src/js/chart/chord-differences.ts`; `suggestedFor`, `save-waiting.ts`), which the page lists. It is a count and not a share: one is fine, two or three may be, and four is
probably another arrangement, however long the song.

| | suggested |
|---|---|
| fewer than 4 others | use the library's song. The PDF is dropped, and the next page offers to put the song in a setlist, in the PDF's key |
| 4 or more, or fewer than half its lines are the library's | keep both, as a version |

- Only lines with the same words are compared, in whatever key each is, and a line that is sung again counts once.
- Chords are compared by their order in the line, so one that is typed a syllable or two late is no difference, over the end of the line either.
- A chord on the same bass is no difference (F#m for D/F#), and a relative minor or major is half of one. What the PDF leaves out is none.

Of the 295 OnSong charts in the emails whose song is in the church's export, 261 have at most one other chord, 26 have two or three, and 8 (4 songs) have more. All 83 of SongSelect's have at most one.
Under half the lines were found for 76 of the 454, which are songs the export does not have.

Tried from start to finish on 2026-12-30 with six real PDFs, against the Worker on a computer.
