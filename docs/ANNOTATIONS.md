# ANNOTATIONS

Typed annotations on a chart: dynamics, stops, "repeat 4 times", "drop out here". ("Note" is
confusing in a musical context, so these are annotations.) Status: built in #97, reworked since.

## What an annotation is

An annotation belongs to **one song in one setlist**: it is for a specific arrangement on a given
day, so it is never kept for the song as a whole or shown in another setlist. It has a body, an
anchor (where on the song it sits), and one choice: who sees it.

- **Just me** (the default): kept on this device, in the setlist's local state, and synced privately through the
  person's own account to their other devices (`overlay-sync.ts`: a moved Personal space's setlists and a church team's),
  so a device wiped and set up again gets them back.
- **Everyone**: kept in the setlist's entry for the song (`SetlistEntry.annotations`), so it syncs, is
  hashed and is exported with the setlist, and everyone who has the setlist sees it.

Anyone who can write the setlist can share one (`atLeast(role, 'writer') && !readOnly`); a reader, or
someone looking at a received share, can only keep their own. Private annotations are never blocked
by a role: a last-minute annotation must work for everyone. The display merges both, by id.
(`SetlistEntry.notes`, a string that already existed, is the older note of a song in a setlist.)

## Anchors

An annotation is attached to the song's *structure*, never to a pixel, so it lands in the right place on
any width, zoom or device.

- `song`: the whole song.
- `section`: a section title, by label and which occurrence of that label (`nth`), and the section's
  first line of lyrics (`sectionHead`).
- `text`: a spot in a lyric line: section, line index, character offset into the line's lyrics
  (chords stripped), about 12 characters of text either side, and a **snapshot** of the line: the whole
  line (`lineText`), the lines just above and below it (`prevLine`, `nextLine`), which of several
  identical lines it is (`occ`), and the section's first line. All are cut short and optional.

Anchors do not use chords, so transposing, Nashville numbers, a capo or hidden chords cannot move an
annotation. The snapshot holds a line of lyrics: it is kept only where the annotation is kept (the
user's browser, a setlist, a share link, and for the user's own the account's private overlays in the
Cloudflare D1 database).

## Following edits to the chart

A chart is **fixed in place** (`overwriteSong`, `VARIANTS.md`, "Editing a chart"), and the fix reaches other devices
by sync, with no record of what it was before; and a song's setlists each have their own annotations,
some shared and some on other devices. So an annotation cannot be moved by hooking the edit. It finds
its place again from what it keeps and the chart as it is (`annotations/anchor.ts`):

1. The line most like the kept `lineText`, in any section: exact, else by how alike the words are
   (a reworded line, a word added or taken away, a line moved, split or joined). Ties go to the one
   whose neighbours match `prevLine`/`nextLine`, then which of the identical lines it was (`occ`),
   then the nearest to where it was. A section renamed or renumbered is found by its lines.
2. Within the line: the same place if the line is unchanged; else the text either side of the spot; else
   the word it was at; else the same word by number.
3. If its line is gone, its section (a guess); if that is gone too, it is **orphaned** and shown in the
   strip of annotations with no place, marked. Never dropped.

**Healing.** When it is found for sure somewhere other than where it is kept, or is kept without a
snapshot (annotations made before they were kept), its anchor is rebuilt from the chart as it is, so
the next edit starts from here and a run of small edits does not wear the match away. A guess is
never kept: undoing the edit finds the line again.
- The user's own are healed when the setlist is drawn (this device only, so nothing is sent).
- Those shared with everyone are in the setlist, so they are healed by someone who can write it, when
  they finish editing, and not by every device that sees the fix; the others find their place the same
  way from what is kept, without writing. A reader never writes.
- The setlist page draws the setlist again when it loads and when a sync changes the setlist; it does
  not yet watch the chart for a fix made while it is open.

## A song drawn from its lead sheet

A song in its lead sheet's structure (docs/RECONCILE.md, "Drawing it") draws the sheet's parts, not the chart's sections, but its
annotations are still kept against the chart, under the chart's names, so they are there whichever way it is shown
(`annotations/drawn.ts`):

- Each part of the sheet that is a section of the chart stands in that section's place. A part the chart has not got goes by its own name.
- The section an annotation is of is known by name, so its line is looked for in the part drawn for that section and in no other. If the
  sheet has not that line, the annotation is on the part's title. (The rule above, the line most like it in any section, would put it on
  another section's words: it did for 62 of the 2,985 lines of the church's charts.)
- A section the sheet has as two parts has its annotations on both; one drawn twice has them in both places.
- **Nothing is healed** while a song is drawn so: an annotation put on a line of the sheet's is kept with that line.
- One on a section the structure leaves out is not shown, and is kept.

## Layout

Annotations are laid out with the chords, and spend no height where there are chords.

- A section annotation sits in the slot right of the section title; the row wraps rather than colliding
  with the show/hide controls.
- **A line annotation is in the chord row**, level with the chords, starting at its word. If the word has
  a chord it starts just after that chord; if an earlier chord's text reaches over the word, after that.
  It never overlaps a chord or another annotation. The row is as tall as the taller of a chord and an
  annotation (a few pixels), so a line with annotations is about as tall as one without.
- If it would run into the next chord, that chord and everything after it on the row are **pushed right
  by just the shortfall** (extra width after the piece before the chord). Nothing is pushed when there
  is room (over chordless words, or at the end of the line). A push can change where the line wraps,
  so the row is measured again, up to six times, until nothing needs pushing.
- Where there is no chord row (chords hidden, or a line with no chords), an annotation has a row of
  its own above the lyrics: the only place height is spent.
- A last resort, rare: one that cannot fit the row (wider than the line, no room left at its end, or a
  push of more than 40% of the line) goes in a row above, or wraps if wider than the line.
- Done with `annotations/pack.ts` (pure: `placeOnChordRow`, and `packAnnotations` for a row of its
  own) and `annotations/nudge.ts` (measures, writes, repeats), after layout and again on resize, font
  scale, hide mode, transposition and when the font loads. The floor is Safari 17.4 / Chrome 120, so
  there is no CSS anchor positioning.
- Hidden and collapsed sections hide their annotations. Annotations are shown in lyrics-only and chords-only modes.

Typed annotations use a bundled handwriting font. Private annotations are in a pencil colour, shared ones in a
warm ink. The two never differ by colour alone (colour blindness, and a reader may choose their own colours for
each, `docs/THEME_SYSTEM.md`): a shared one is heavier (600), underlined and has a bullet; a private one is
lighter (400) and a little spaced. Italic is not used for either: it means an orphan. A tint the reader
chooses goes behind both, as the chord highlight does (`annotationStyles` in `chart-annotation.ts`).

## Making annotations

Annotations are made and edited in **edit mode** only, with no separate mode. Long-press (about half a
second; mouse: long-press or right-click; keyboard: Enter or the context-menu key on a focused
target) on a section title, a word or a chord opens the annotation editor: text, who sees it
(Just me or Everyone), delete. Changing who sees it keeps the annotation's id. Outside edit mode annotations are shown,
not edited. Deleting shows a toast with Undo. An annotation for the whole song is made with the annotation button
(a speech bubble with +) in the bar under the song's header in edit mode, and shown with the annotations whose place is
gone, above the sections (nothing is added above them in edit mode, so the song does not move). They are always shown:
there is no preference to hide them.

Where in a line a press lands is worked out from the lyrics as they are drawn, which with chords
hidden are tidied (hyphens, spaces); `snapOffset` moves it to the nearest start of a word or
segment of the chart's own lyrics, so the anchor is exact.

## Handwriting

Words are always typed. Handwriting (finger or pen) is for diagrams: a staff with a few musical notes to
record a line of music, an underline, a circle, an arrow.

**Ink is never shared.** It is always private to the musician who drew it, so Chordless never has
to serialise and re-render arbitrary vectors or bitmaps across devices and screen sizes. The types
and the stores enforce it: an `ink` body is accepted only by the private stores, and
`SetlistEntry.annotations`, share bundles and the export zip cannot carry one. Ink is not built
yet; it will reuse the same anchors, live in IndexedDB (strokes are larger than
localStorage should hold), and be drawn in a box sized in `em` relative to the anchor line, so it
scales with the font on that musician's own devices.

## Sync, sharing, export

- Shared annotations are part of the setlist file, so they sync, hash and go over live sync exactly as the
  rest of the setlist does. The Worker sees nothing new.
- A reader whose setlist is reset to the leader's is told "<song>: annotations changed" (`describeSetlistChange`).
- Share links carry the shared annotations (`ShareSong.annotations`, only when a song has some, so older shares
  keep their hash). A receiver keeps the well formed text annotations (`annotations/validate.ts`) and leaves out
  the rest. Private annotations go to no one else: they sync only to the person's own devices, through their
  account (`overlay-sync.ts`). A device that has never synced a setlist's overlay, and has some of its own (set up
  again, and written before the first sync), keeps both: the annotations of each, by id, the later where both have one.
- The export zip carries shared annotations (they are in the setlist JSON); private annotations are not
  exported, like section visibility.
- A setlist is one file and a conflict is "Drive wins" (`SYNC_ARCHITECTURE.md`). Only the people who
  control a setlist change it (docs/PERSONAL_LAYER.md), so two people editing shared annotations at once
  is rare. Every annotation keeps an id and a `modified` stamp. Private annotations are never in the
  file, so a conflict cannot touch them.

## Not built yet

`SetlistEntry.notes`, the older plain-text note of a song in a setlist, is kept and synced but not
drawn or edited. A line of bars only (drawn as aligned measures) cannot be pressed for an annotation; an annotation
attached to one is drawn on the line as chords. Ink; exporting private annotations.
