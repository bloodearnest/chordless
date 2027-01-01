# CUES

**A cue is on a line, a bar or a section. The one on the whole song is called a note** (the owner, 2027-01-01). They are one kind of record (`ChartCue`), so where this page or
the code says "cue" of both, a note is a cue whose anchor is the song; what is only of a note is named so (`hasSongNote`, `isSongNote`).

They were "annotations" until then, and what is synced, shared, backed up or kept in local storage still says so (DATA_MODEL.md, "Names"): `annotations` in a setlist's entry, in a share and in a person's overlay, `annotation_private`,
`annotation_shared` and `annotation_tint` among the chart colours, `font_annotations`, and `annotations` in what the Worker is sent to print (`setlist/print-wire.ts`).

Cues are typed on a chart: dynamics, stops, "drums in", "drop out here". (How many times a section is repeated is the song's structure, and is not suggested as a cue: the owner, 2026-12-28.) Status: built in #97, reworked since.

## What a cue is

A cue belongs to **one song in one setlist**: it is for a specific arrangement on a given
day, so it is never kept for the song as a whole or shown in another setlist. It has a body, an
anchor (where on the song it sits), and one choice: who sees it.

- **Just me** (the default): kept on this device, in the setlist's local state, and synced privately through the
  person's own account to their other devices (`overlay-sync.ts`: a moved Personal space's setlists and a church team's),
  so a device wiped and set up again gets them back.
- **Everyone**: kept in the setlist's entry for the song (`SetlistEntry.cues`), so it syncs, is
  hashed and is exported with the setlist, and everyone who has the setlist sees it.

Anyone who can write the setlist can share one (`atLeast(role, 'writer') && !readOnly`); a reader, or
someone looking at a received share, can only keep their own. Private cues are never blocked
by a role: a last-minute cue must work for everyone. The display merges both, by id.

**A song's note from an email** (`SetlistEntry.notes`, EMAIL_IMPORT.md, "A song's note") is shown as a cue on the whole song, for everyone
(`sharedCues`). It stays a note until someone who controls the setlist changes any of the song's shared cues: then it is
written as one of them and `notes` is emptied (`withCues`). So notes from imports before this show too, and nothing had to be migrated.

## A note on the whole setlist

Not a cue: it is on no song and has no anchor. A setlist has at most one, plain text (`Setlist.note`, read with `setlistNote`), for
everyone who has the setlist. It is shown above the songs on the overview, and written there in edit mode by whoever controls the setlist, who is asked
first if it is someone else's. It syncs in the setlist's `body` in the Cloudflare D1 database and merges as a field of its own. A share link carries it, and the
dialog says so. It is not printed. An older version of the app does not show it, and sends it back as it came.

## Anchors

A cue is attached to the song's *structure*, never to a pixel, so it lands in the right place on
any width, zoom or device.

- `song`: the whole song.
- `section`: a section title, by label and which occurrence of that label (`nth`), and the section's
  first line of lyrics (`sectionHead`).
- `text`: a line of a section: which it is, and a **snapshot** of it: the whole line (`lineText`), the lines just above and below it (`prevLine`,
  `nextLine`), which of several identical lines it is (`occ`), and the section's first line. All are cut short and optional. Until 2026-12-28 an
  cue could be on a word (`offset`, and the text either side): one that is there keeps it as long as its line says the same, and it is drawn on
  its line. New ones have the start of the line.
- `bar`: a bar of a section, for the grid of bars: how many bars of the lead sheet it is from the first of the section's part of it (a pickup is -1). So
  neither chords that are changed nor bars written out before the section move it.

**Lines and bars, not words** (the owner, 2026-12-28): a line is as exact as a band needs, a press on the words can mean the line, and there is no word to
find again after an edit. A version of the app from before bars shows one on a bar with the song's own, as it does any place it does not know.

Anchors do not use the names of chords, so transposing, Nashville numbers, a capo or hidden chords cannot move an
cue. The snapshot holds a line of lyrics: it is kept only where the cue is kept (the
user's browser, a setlist, a share link, and for the user's own the account's private overlays in the
Cloudflare D1 database).

## Following edits to the chart

A chart is **fixed in place** (`overwriteSong`), and the fix reaches other devices
by sync, with no record of what it was before; and a song's setlists each have their own cues,
some shared and some on other devices. So a cue cannot be moved by hooking the edit. It finds
its place again from what it keeps and the chart as it is (`cues/anchor.ts`):

1. The line most like the kept `lineText`, in any section: exact, else by how alike the words are
   (a reworded line, a word added or taken away, a line moved, split or joined). Ties go to the one
   whose neighbours match `prevLine`/`nextLine`, then which of the identical lines it was (`occ`),
   then the nearest to where it was. A section renamed or renumbered is found by its lines.
2. If its line is gone, its section (a guess); if that is gone too, it is **orphaned** and shown in the
   strip of cues with no place, marked. Never dropped.

**Healing.** When it is found for sure somewhere other than where it is kept, or is kept without a
snapshot (cues made before they were kept), its anchor is rebuilt from the chart as it is, so
the next edit starts from here and a run of small edits does not wear the match away. A guess is
never kept: undoing the edit finds the line again.
- The user's own are healed when the setlist is drawn (this device only, so nothing is sent).
- Those shared with everyone are in the setlist, so they are healed by someone who can write it, when
  they finish editing, and not by every device that sees the fix; the others find their place the same
  way from what is kept, without writing. A reader never writes.
- The setlist page draws the setlist again when it loads and when a sync changes the setlist; it does
  not yet watch the chart for a fix made while it is open.

## Layout

- A section cue sits in the slot right of the section title; the row wraps rather than colliding
  with the show/hide controls.
- **A line's are at the end of its first row, level with the chords**, so that they take no height: past the end of the words, or, where there is no room there,
  past the last chord, over the words. The first row, as what is at the end of the last is read after the line is sung. Too long for either, they have a
  row above the line, and wrap in it. Where no chords are shown they come after the words, or above.
- Nothing on the line is moved for them. They are measured once the line is laid out, and again on resize, font scale, hide mode, transposition and when the font
  loads (`cues/line-cue.ts`), and are not seen until they have their place.
- **A bar's are in a row over its line of bars**, starting at the bar, with the room as far as the next that has one. One too long for that gets a row of its
  own. They are never in the bar: where a chord is in it says which beat it is on.

### Lines and bars

Which of the two a section is shown as is each person's, so a cue is shown in both (`cues/views.ts`): one on a line is over the bar the line starts in, and one on a bar
is on the line that bar is in. The chords of the line and of the bars are taken together in order. On the 145 lead sheets of the backup of 2026-12-27, of 3,582
lines of words, 3,472 were put on the bar that their first chord is of, and 7 on another; the rest have no chord, or start in a pickup that the grid leaves out. One that has no place in a
view is on the section's title: it is never left out. (Before this, those on a line were not shown at all in the grid.)

- Hidden and collapsed sections hide their cues. Cues are shown in lyrics-only and chords-only modes, and on the title of a section shown as its melody.

Typed cues use a bundled handwriting font. Private cues are in a pencil colour, shared ones in a
warm ink. The two never differ by colour alone (colour blindness, and a reader may choose their own colours for
each, `docs/THEME_SYSTEM.md`): a shared one is heavier (600), underlined and has a bullet; a private one is
lighter (400) and a little spaced. Italic is not used for either: it means an orphan. A tint the reader
chooses goes behind both, as the chord highlight does (`cueStyles` in `chart-cue.ts`).

## One that cannot be read

A setlist can hold a cue that this version of the app did not make (decided 2026-12-27; `isCue`, `cues/validate.ts`):

- **Of a kind it does not know**, in a newer version's: it is a cue, and is kept and sent back as it came. A body it does not know is not shown. A place it does not know is
  shown as one that is gone: the text, with the song's.
- **Broken** (a part of it missing, or something else in its place, which is a bug somewhere): it is passed over by all that uses cues, so that the song and its other
  cues are there, and it stays in its list. That there are any is reported, by how many, once for each time the setlist is opened.
- **The Worker goes by the same rule** (`parseSetlist`, `worker/src/space-data.ts`), so that a broken one gets no further than the device it was made on: it refuses the setlist,
  naming the song and the way out (take it out and add it again, as its cues go with its place in the setlist). One of a kind it does not know it keeps as it is. It
  refuses a drawing, which is never shared.

## Making cues

Cues are made and edited in **edit mode** only, with no separate mode. **Pressing and holding** (half a second, or a right click; `src/js/long-press.ts`) the words of a line, a bar, or a section's title opens the
cue editor (the arrow beside a title folds the section; the song itself is changed in its own editor, CHART_EDITOR.md); on the keyboard, Enter on a line or a bar, and
the context-menu key on a title. Holding a cue opens it. A tap does nothing (the owner, 2026-12-28, having tried it for a day: swipes and stray taps
opened the editor). In the editor: text, who sees it
(Just me or Everyone), delete. Changing who sees it keeps the cue's id. Outside edit mode cues are shown,
not edited. Deleting shows a toast with Undo. **A note on the whole song is the leader's, for everyone** (the owner, 2027-01-01): it is made with the Note button
(a speech bubble with +) in the bar under the song's header in edit mode, among what is everyone's, by whoever controls the setlist, and the editor does not ask who sees it. It is shown with the cues whose place is
gone, above the sections (nothing is added above them in edit mode, so the song does not move). One is enough: once the song has one
for everyone, the button stays and opens that one (the owner, 2027-01-01: a button that went away was confusing). Anyone else writes theirs on a line, a bar or a section. Someone's own on the whole song, from before this,
stays theirs, and can still be changed, deleted or shared. Cues are always shown:
there is no preference to hide them.

## Handwriting

Words are always typed. Handwriting (finger or pen) is for diagrams: a staff with a few musical notes to
record a line of music, an underline, a circle, an arrow.

**Ink is never shared.** It is always private to the musician who drew it, so Chordless never has
to serialise and re-render arbitrary vectors or bitmaps across devices and screen sizes. The types
and the stores enforce it: an `ink` body is accepted only by the private stores, and
`SetlistEntry.cues`, share bundles and the export zip cannot carry one. Ink is not built
yet; it will reuse the same anchors, live in IndexedDB (strokes are larger than
localStorage should hold), and be drawn in a box sized in `em` relative to the anchor line, so it
scales with the font on that musician's own devices.

## Sync, sharing, export

- Shared cues are part of the setlist file, so they sync, hash and go over live sync exactly as the
  rest of the setlist does. The Worker checks that each is one ("One that cannot be read", above).
- A reader whose setlist is reset to the leader's is told "<song>: cues changed" (`describeSetlistChange`).
- Share links carry the shared cues (`ShareSong.annotations`, only when a song has some, so older shares
  keep their hash). A receiver keeps the well formed text cues (`cues/validate.ts`) and leaves out
  the rest. Private cues go to no one else: they sync only to the person's own devices, through their
  account (`overlay-sync.ts`). A device that has never synced a setlist's overlay, and has some of its own (set up
  again, and written before the first sync), keeps both: the cues of each, by id, the later where both have one.
- The export zip carries shared cues (they are in the setlist JSON). Private ones are in it only when the
  person leaves "Include my own settings and cues" ticked (docs/PERSONAL_LAYER.md, "Export").
- Two people can change shared cues at once only if both control the setlist (docs/PERSONAL_LAYER.md), so
  it is rare; it is merged as any field of an entry is (`SYNC_ARCHITECTURE.md`). Every cue keeps an id and a
  `modified` stamp. Private cues are never in the setlist, so a conflict cannot touch them.

## Not built yet

Lines of bars that a chart types itself (`[|]`, drawn as aligned measures) are one place: a cue on any of them is above them all. Ink; exporting private cues.
