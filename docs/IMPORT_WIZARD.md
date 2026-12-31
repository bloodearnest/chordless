# Importing a song: the queue and the steps

**Built** but for the last two slices ("Slices", below). What an import makes of a song is in SONG_VERSIONS.md ("Import") and DERIVED_CHARTS.md; this is what a person is shown first, and when it is saved.

## Why

What the page before this did:

- **An import is saved before anyone has checked it.** A new song is in the library as soon as it arrives, and the page then says what it did.
- **The song is never shown**, except to compare it with one the library has. Its structure is not shown at all.
- **A SongSelect song can come in without its lead sheet**, or with one in another key. What it lacks is then hard to notice, and to put right.

## What was decided (the owner, 2026-12-25)

1. **Nothing is in the library until the last step.** What has arrived waits in a queue on the server.
2. **A SongSelect song needs both its ChordPro and its lead sheet, in the same key**, to be saved. Both are always kept, with the PDF, as that
   leaves the most options for later. There is no "import without it for now".
3. **The one exception is a file SongSelect does not have**, and only where the bookmarklet has found that out. Files chosen by hand cannot
   show it: the app cannot tell a file that does not exist from one that was not downloaded.
4. **A song that is not from SongSelect is usually just a ChordPro**, and that is complete.
5. Where the ChordPro and the lead sheet differ, the person is asked **"Which should be the default?"**, with the lead sheet
   already chosen. Where they agree, nothing is asked. (Before this the lead sheet was the default with nothing asked: SONG_VERSIONS.md, "Decided", 2.)
6. **Import by email comes last, and may not be needed.** SongSelect emails only PDFs, and only to its account's own address, so each would be forwarded by hand.
   It is possible because a chord sheet's PDF counts as its ChordPro (7).
7. **A chord sheet's PDF from SongSelect counts as the song's ChordPro**, read back from it ("The chord sheet's PDF", below).

Of the 141 songs exported from SongSelect for the church, 137 have a ChordPro, and all 137 have a lead sheet in its key. The other 4 have no
ChordPro on SongSelect; whether they have a lead sheet is not known, as the export did not ask.

## The queue

Every way in puts what came into one list, "Songs waiting to import": the bookmarklet, files, pasted text, and what is shared to the app.

- **The page asks first which it is** (the owner, 2026-12-26): **From SongSelect** (the bookmarklet, or both files) or **Other ChordPro** (files, or pasted text). Files chosen
  under the first are said to be SongSelect's, whatever is in them. Under the second the Worker still goes by the file, so one with CCLI's wording in it goes on needing its lead
  sheet: the choice is no way round that. What the bookmarklet sends, and what is shared to the app, needs no choice.
- **"Open SongSelect"** (`<open-songselect>`), under the first, is for a song there is nothing of yet: every other link to SongSelect is for one song. It is in the add-song modal
  of a setlist too, where it looks for what was typed in the search. It opens in a new window; in the installed app on Android, one over the app that closes back to it. What is
  downloaded there cannot be read from the app: it is chosen here, or shared to Chordless.
- **A song from the bookmarklet goes straight to its steps**, as the person has just picked it. It stops at the list only where that has something to say: the song lacks a file,
  it could not be read, or the bookmark is an old one.
- **"Why both?"** (`<why-both>`) opens the reason in place, there and beside a SongSelect song that lacks one of its files.
- **It is the person's own**, whichever device they are on: sent from a computer, checked on a tablet. Nobody else sees it.
- **The parts of a song find each other**: a lead sheet joins the waiting ChordPro with its CCLI number, or else its title, and the
  other way round, whether they come together or days apart.
- **It needs a Chordless account**, since that is whose it is. Someone who has not signed in is asked to.
- **It is online only**, as importing is (DERIVED_CHARTS.md, "Who makes what").
- **A song waits for 30 days** after it was last touched, and then goes. It can be removed at any time.

Each song in it is one of these:

| | What it says | What the person can do |
|---|---|---|
| incomplete | "Needs its lead sheet", "Needs its ChordPro", or "The lead sheet is in A, and the ChordPro in G" | open its SongSelect page, add or replace a file |
| needs a decision | "Its sections have no names", "Some of its words may be wrong", "You have it, with other chords", "The two differ", "Is this order right?" | go through the steps |
| ready | new, the two agree, and the structure is sure | save it, alone or with every other that is ready, or look first |
| nothing to do | "The same as yours" | nothing: it leaves the list |

So an import of 140 songs is one press for those that are ready, and the steps only for the others.

## The steps, for one song

Only those that apply are shown. A new song from the bookmarklet has two: how it looks, and its order.

1. **What came.** This is on the list and not a step: the files, each with its key, and what the song still needs. A chart that names no key, or is written in numbers, is given one in step 3.
   The last step says the key a SongSelect song is saved in, and to get both files again if that is not its original one, since two that match can both be in a key somebody picked.
   A chart that names no section has them named next, before any other step ("A chart with no sections", below).
2. **You already have this song.** Shown where the library has it with other words or chords (`compareCharts`). The two side by side, and three choices: **keep both** (which is the default, and a name for the other), **replace yours**, or **don't import it**. These do what the four choices of today do.
   One that was found by its words alone, under another title, is asked about too, whatever its chords (SONG_VERSIONS.md, "A song the library has under another name").
   One with another CCLI number has a fourth, **it's a different song** (SONG_VERSIONS.md, "Two songs of one title"), though keeping both is still what is suggested.
   A song it has with the same words and chords is not asked about, and is brought up to date. The next step says so first: that they have it already, whether it lacked its lead
   sheet, and which key its chart goes to. Without that it looked as if the app had not known it (the owner, 2026-12-26, "Holy Forever (Christmas)").
3. **Check the song.** The song as a setlist draws it: the lead sheet's words and chords, its sheet music, and the ChordPro. Sections where the
   two differ are marked, and here it asks which should be the default.
   **Words that may have been misread from the lead sheet** are listed there too, and each has a note on its section (`likelyFaults`, `src/js/chart/chart-audit.ts`; the owner, 2026-12-31): a word or a few that the ChordPro
   starts or ends a section with, and the section beside it has; a part of a word; a bracket on its own. It is the short list of the audit (DERIVED_CHARTS.md): it speaks of 5 of the 137 songs, and would have of 22 before the
   converter was put right. It stops nothing. The person can have SongSelect's ChordPro as the default, and "Save them all" leaves such a song on the list and says why.
4. **Check the structure.** The order it is sung in, which can be changed in the editor there is (`<structure-editor>`). An order from a lead sheet is only looked at.
   One from a ChordPro alone is a guess, and says so. It is open to be put right, with nothing to press first: "Looks right" keeps it as the checked one, which is what
   lists it beside the song in a setlist (RECONCILE.md, "Not a guess").
   The guess is close (2026-12-26, the 137 songs, the sections with words, repeats in a row counted once): 57 need nothing put right, 32 one thing, 22 two, and 83% of the steps are right. In 64 it is too short, so mostly a section is to be added.
5. **Save.** To the library, and only that. It is a step of its own only where the person has more than one library to choose from, or has this very song already. Otherwise the step before it says the
   key, and its button is "Save".

**"Skip the checks"** goes from any step to Save, with what is suggested; where Save is no step, it is "Save without checking", and does. It does not skip what a SongSelect song needs.

### Then, a setlist

Decided by the owner, 2026-12-26: saving a song and adding it to a setlist are two things. Once songs are safe in the library a page of its own asks **"Do you want to
add them to a setlist?"** (`<saved-songs>`), after one song's steps and after "Save them all" alike.

- It lists what was saved. Of several, each has a tick, and all are ticked but those the chosen setlist has already, which say so.
- Each has its key, starting from the one picked on SongSelect.
- One choice of setlist for all: the next one to come, any other, or a new one (`<new-setlist-dialog>`). They are all added or none.
- **"Not now"** goes back to the list while songs wait there, and otherwise to the song, or the library.
- What it asks about is in the address (`saved-songs.ts`), so it is asked still if a phone starts the app again. Back does not come to it once it is answered.

**Is it SongSelect's?** The app takes a chart with CCLI's wording in it for SongSelect's (`originOfChart`), and an arrangement
somebody made from one can still have that wording. So a song that waits for its lead sheet has **"It's our own arrangement"** on the list, which records it as not SongSelect's (`own`), and it then needs none.

**What cannot be put right here** is a wrong word or chord: the chart editor is not built (CHART_EDITOR.md). The person can replace the file, or save the song and correct it when there is an editor.

## A chart with no sections

A section is `{comment: Verse 1}` and the lines after it. A chart that marks its sections any other way was read as one section with no name: nothing in it could be hidden or
folded, and it had no order. Four of the library's songs were so (found 2026-12-27): one pasted with "Verse 1" as a line of words, one with no names at all, and two short ones that SongSelect itself
gives no names. So **a song is saved only with at least one section that has a name**, and the names it has are marked (`src/js/chart/mark-sections.ts`, before a song is previewed):

- **A line that is the name of a section and nothing more** ("Verse 1", "CHORUS:", "[Bridge 2]", "Chorus x2") is made a section (`titleOf`). It is strict: a line that could be sung stays words. Chords
  on the same line ("Intro: [G] [D]") go to the line after it.
- **ChordPro's own** `{start_of_verse}`, `{soc}`, `{start_of_bridge: Bridge 2}` and `{c: Verse 1}` are made sections too: a chart from another program is right, only not as this app reads it.
- **A chart with no names, whose lead sheet has one section** with words, is that section: by the sheet's name, or "Verse" where the sheet has none either, as the lead sheet's own chart says.
- **Any other is named by the person**, in a step before all the others that cannot be skipped (`<name-sections>`): each part between blank lines is a verse, a chorus and so on, or more of the one above. Nothing is chosen to
  begin with, since which part is the chorus is not in the chart. "Save them all" leaves such a song on the list, and says why. It is asked and not refused, as such a chart can be SongSelect's own.
- **A chart with no words or chords at all** is refused by the Worker.

Tried on the 453 charts of the library and the export: only those that lacked sections are changed. The songs saved before this are put right with `scripts/mark-chart-sections.ts`: importing them again
does so only for a song's default variant, as that is what an import is compared with.

## The chord sheet's PDF

SongSelect's PDF of a chord sheet can be read back into a ChordPro. **Tried on 2026-12-25** with a throwaway parser, on the 12 songs there were such PDFs of,
against SongSelect's own ChordPro of each (six of the PDFs were in another key, and were compared in that key):

| | found |
|---|---|
| section names | 97 of 97 |
| lines with the same words (or, with no words, the same chords) | 357 of 360 |
| chords, the same and in the same place | 952 of 968 |
| differences, by the detector (DERIVED_CHARTS.md) | none, in any song |

The three lines missed have no words (an intro's or an instrumental's chords). Upper and lower case, spaces, bar lines and bracketed directions ("(To Ch.)") were left out of the comparison.

- **How it is laid out**: a chord starts exactly where its word does, on a row of its own above the line. Section names are in bold at the left margin, a chord's small letters are
  raised, and directions are in italics. The key, tempo and time are in the heading, and the CCLI number and licence at the foot. Sizes differ from PDF to PDF, so all are read against the size of the section names.
- **Joined letters ("fi", "ff", "fl") come out as one unknown character**, 9 of them in 12 songs, and the comparison took them all as the same. The reader built since looks them up by their number in the font (PDF_CHARTS.md).
- **The heading may say "original key"**. It is not always the key SongSelect's ChordPro is in (Holy Forever: Db, and Bb), so it is something to show in step 1, not to act on.

**Decided**: such a PDF counts as the song's ChordPro, whichever way it came. Only the ChordPro read from it is kept (the owner, 2026-12-30; the PDF was to be kept before that). SongSelect's own ChordPro takes its place, with nothing asked, if it comes later.

## Seeing what was downloaded: a trial

A page cannot see what another site downloads. The owner asked (2026-12-26) whether Chordless could be given the Downloads folder instead, and look in it. The page
`/downloads-test` (linked from the speed test's) tries that by hand on a real phone. It imports nothing and sends nothing: its report is on the page, to copy. It is to answer:

- whether Chrome on Android gives an app the Downloads folder at all, or refuses that one;
- whether files downloaded on SongSelect are there on coming back, with their names and times;
- whether the permission lasts when the app is closed, or is asked for each time (which would be little better than choosing the files);
- whether a look is quick enough with a full folder.

**If it works**, the app looks only while importing, never all the time: when the person comes back from a SongSelect link, at PDFs and ChordPro files that came since, for an
hour at most. It says which it found, and adds them to the queue at a press. The folder has private files in it, so what is a song is told on the device, and nothing is sent before
that press. **If it does not**, the idea is dropped. Either way this page and its route are removed. Browsers with no folder picker (iPhone and iPad) go on choosing files.

## Where it is kept

**The Cloudflare D1 database** has a row for each song that waits, `account_song_imports` (`migrations/0039_account_song_imports.sql`):

- It is a table, not a document on the account, since two tabs or devices add to it at once, and old ones are swept by date.
- `body` is JSON, read and written whole: the title and CCLI number, which files it has with the key and SHA-256 of each, what the bookmarklet found SongSelect
  not to have, and the key picked. (The library it goes to and what was decided so far are added with the steps that ask.) The Worker makes it, from what the files say of themselves, cut short.
- `version` refuses a stale write, as elsewhere, so a lead sheet that arrives in one tab is not lost to a decision made in another.
- **No chart is in it.** The database keeps references (CENTRAL_STORAGE.md).

**R2** has the files, under the account: `account/<account id>/imports/<import id>/`. They are not under a library, as staged PDFs are now, because the person can still
change which one the song goes to. Every read and write is checked against the account, and saving against the library, as it is today.

The daily job (`runDaily`) removes the rows that have expired, and files with no row (once they are a day old).

**The Worker reads each file as it comes** and puts it with the song that waits for it, so that every device sees one answer:

- A file is of a waiting song with **the same CCLI number**, or, where either has none, **the same title**.
- It **replaces** one the song has already only if it is the same file, or both are SongSelect's own of one CCLI number. Otherwise it is a song of its own: two people's charts of one
  song are two charts, and neither is lost. A person can put a file in a song themselves (`?import=<id>`), which replaces what is there.
- A PDF in which no lead sheet can be read is read as a chart (PDF_CHARTS.md), and is refused if it has none.

**"Save them all"** (built, `src/js/import/save-ready.ts`) saves every ready song that nothing has to be asked of, in one press: new, or the same song as the library's, its two files agreeing and its order sure (`lookAt`). The others stay, and say
why: the library has another chart, the two differ, or the order may be wrong. A song with no lead sheet is saved with its order as the guess it is. They are sent twenty at a time, so what is sent is done with if the page is closed.

- A lead sheet's title and key are read as its music is (`readScorePdf`), not from the PDF's text, whose first words are the first ones sung and which does not say the key. The key is
  the major one of its signature, so a sheet in B minor says D.
- An account can have 500 songs waiting.

Tried on 2026-12-26 with the church's export, its 278 files one at a time in a random order: 141 songs, with all 137 pairs found and in one key.

### Saved whole

**The library on this device has all of an import, or none of it.** Nothing is written in it before Save is pressed. Then the ChordPro, the lead sheet, the default, the order, and the
keys of the setlists that would have changed with it, are written in one IndexedDB transaction (`saveTogether`, `library-draft.ts`; `saveChanges`, `db.ts`). What saves a song works on a
draft of the library, as its steps are many and slow; a write the draft does not know of is refused. If anything fails, or the app is closed, the library is as it was and the song
is still on the list. **A lead sheet that cannot be kept fails the whole save**, and it says so.

It was not so at first (found by review, 2026-12-26). A save was about ten writes, and the ChordPro was the first: broken off after it, the library had the song without its lead sheet. Worse, a lead
sheet that failed by itself was only written to the console: the page said that the song was saved, and took it off the list. "Saving it again is the same song" was thought to be enough, and is
not: nobody knows to. `tests/save-whole.test.ts` breaks off every write of every way to save, and compares the library record for record. Any new way to save a song has to be added to it.

**Then the server**: the device syncs the song's rows, the Worker moves the PDF to the song, and the row of the queue is deleted last. If something fails between, the song is whole on this
device, is still on the list, and saving it again is the same song. The versions of a song are sent as records of their own, so another device can for a moment have one without the other.

## Slices

Each is its own branch and pull request.

| # | Slice | Done when |
|---|---|---|
| 1 | **Read, then save (built).** What an import reads and works out is a plain module that writes nothing (`src/js/import/read-import.ts`), and saving is another (`src/js/import/save-import.ts`). The page looks as it does, and still saves a song as soon as it is read | the page's tests pass, and reading writes nothing |
| 2a | **The queue on the server (built, not used yet).** The table's routes, the files in R2 and the daily sweep (`worker/src/song-imports.ts`) | the files of a song find each other, from two devices at once, and nobody else sees them |
| 2b | **The queue in the app (built).** `/import-song` (`src/components/import-queue.ts`): the list, what each song needs (`needOf`, `src/js/import/waiting-song.ts`) and every way in | a song sent from one device is listed on another, and a closed tab loses nothing |
| 3 | **What you have, check, structure, save (built).** Steps 2 to 5, at `/import-song/<id>` (`src/components/import-steps.ts`): what the song will be is worked out by `src/js/import/preview-import.ts`, with the functions that save it, and saved by `src/js/import/save-waiting.ts` | a new song goes through them on a 320px screen, and nothing is written before the last |
| 4a | **The rest of what the import page does (built).** Saving every song that is ready at once; a new setlist from the last step (`<new-setlist-dialog>`); the key of a chart that names none; "This is our own arrangement"; the church's licence number noted from a chart; a word about an old bookmark; and the song of a PDF chart somebody sent, found in the library (`<chart-match>`, EMAIL_IMPORT.md) | the new page does all that the old one does |
| 4b | **Taking the import page's place (built).** The menu, the bookmarklet, what is shared to the app and the help all come here, and the page before it is taken out. An account is needed | nobody meets the old page |
| 5 | **The chord sheet's PDF (built).** PDF_CHARTS.md, which also takes any other chart's | a PDF of each kind makes a song |
| 6 | **Tidying.** "Add lead sheet" goes through the same steps, and the staging under a library is taken away | one way to read a PDF |

Songs already in the library are not affected: "Add lead sheet" completes one with none (SONG_VERSIONS.md, "Songs with no lead sheet").

**Saving works out the order a song is sung in** (`library_songs.form`), for both its versions. The page before this did not, so a song imported with it has no structure until
`scripts/backfill-song-forms.ts` is run.

**The whole export was imported with one press on 2026-12-26**, against a real Worker on a computer: 278 files taken in 16 s, and 135 of 141 songs saved in 64 s, with the order of all 266 versions and all the PDFs. The six left were the three that differ and the three whose order may be
wrong. (Four of those saved were the files above that say there is no ChordPro, which are refused since.)

**Tried from start to finish on 2026-12-26**, with real SongSelect files, against the Worker and a database of its own (`just db-local`, then the dev server on a port of its own, signed in with the code it
prints): four songs uploaded and paired, three saved, both versions of each on the server with their orders and the PDF, and the fourth still there to a second device. It found what stand-ins for the
Worker and made-up songs had not: where the two files agree, the chart's own row becomes its lead sheet's version, so the versions have to be looked up again after saving (`pairOf`). Do it again before the page takes the other's place.

Tried on the same day with the 137 songs of the export: every one could be previewed (17 ms in the middle, 75 ms at most, on a computer), 3 have a lead sheet that differs from the ChordPro, and 3 an order that may be
wrong (`ending-mark`).

## To check while building

- **Downloading both files on an iPhone, an iPad and an Android tablet**, and choosing them in Chordless. It is the way in where the bookmarklet is awkward, and it has not been tried (TODO). If it is easy, import by email is not needed.
- **What SongSelect answers for a song with no lead sheet is not known.** The bookmarklet takes a 404, or a sentence like the one for a song with no ChordPro ("no … for this song"), for a song that has none (`lacks`), and anything else for a download that failed: the
  song then waits, which is the safe way to be wrong. Try it on such a song, and put right what it looks for.
- **SongSelect's answer for a song with no ChordPro can be saved as a file** ("no chordPro for this song", 4 in the export). Such a file is refused, with that reason.
- **A bookmark keeps the code it was made with**, so an old one says nothing of what SongSelect lacks. Such a song waits, and the page asks for the bookmark to be set up again.
