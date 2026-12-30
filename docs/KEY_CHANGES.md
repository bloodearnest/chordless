# Key changes in a song

**A design, not built. For the owner to approve.** A leader says that a song goes up a tone for its last chorus, this Sunday; and the key changes that are written in a chart are seen in the
order the song is sung in.

What the owner has decided (2026-12-30): a key change belongs in the song's structure for the setlist (RECONCILE.md, "Structures"), and not in a second copy of the song; a section that is written once
is **shown again in its new key** where the key changes; and those written in charts and lead sheets come into the structure.

## What there is already

- **A key change written in a chart works** (`{keychange: D}`): the section says its new key, and its chords, its numbers and the shapes for a capo are in it, whatever key the song is moved to
  (`ChartSection.key`, `transposeSong`). The chart made from a lead sheet has it where the sheet changes key.
- **The order says nothing of it**, and nobody can add one but by editing the chart.
- In the library (backup of 2026-12-29) four songs change key, each once and at the start of a section, and none goes back: All Glory Be To Christ (E, F♯), Holy Holy Holy (B, D), Joy To The World (G, A)
  and More Precious Than Silver (C, D).
- **No leader has set a structure for a song yet**: none of the 817 songs in the church's setlists has one. So a key change must not be something found only by who knows that editor.

## What a person sees

The order beside the song has the change where it is, with the key it goes to:

    V1  C  V2  C  B  ↑D  C×2

- **The song is read straight down.** Sections come in the order sung, each once **for each key it is sung in**: V1, C, V2, B, and then C again under "Key change: D", with its chords in D.
  This is the one case where a section is on the page twice (RECONCILE.md says "no section is ever repeated on the page", which stays the rule for a song in one key).
- **Everything after a change is in the new key**, up to the next change or the end, whichever sections they are.
- **The four songs above look as they do now**, but for the mark in the order: their sections in the new key are written out already, so nothing is repeated.
- What a person set for a section (hidden, folded, lyrics only) and the annotations on it are the section's, so both of its places have them.
- A tap on a step in the order goes to the place in that key.
- The overview's card says "C → D" for the song's key.

## Setting one

- **From the key**: the song's settings, where a leader changes the key, have "Add a key change". It asks two things: before which section, from the order the song has, and to what (up a semitone, up a
  tone, or a key). That is all there is to do, and nothing need be known of structures.
- **In the structure's editor**, each step has the same choice, where one that is there can be moved or taken off.
- It is a change to the setlist, as a key is: whoever may change the key may add one, live or not, and a song that someone added for themselves is theirs to change.
- **A key change alone hides nothing.** Editing the order hides the sections that are not sung; adding a change does not, and any that the order leaves out come last, as they are.
- One that is written in the chart can be moved or taken off for the setlist too. The section is then drawn in the key it is sung in, whatever is written.

## How it is kept

In the setlist entry's `structure`, beside its steps:

```
"structure": { "steps": ["a", "b", "a", "c", "b"], "from": "sheet", "edited": false,
               "keys": [{ "at": 4, "step": "b", "by": 2 }] }
```

- **`by` is semitones from the song's own key**, not from the key before. So the changes stay as they are when the song's key is changed, and taking one off does not move the next ("then to E" is still E).
- **`keys` left out** is as the chart is written: what every setlist has now. **`[]`** is no change at all, where a leader took off the one that is written.
- **`step` is the step it was put on.** An older app keeps `keys` as it came, but can change the steps without knowing of it. Where the step at `at` is not that one, the change is not made, and
  the editor says that it has to be put on again: a key change in the wrong place is worse than none.
- **No table, no API and no Worker route changes**: the structure is in the entry's `extra`, which is kept as it comes. Apps out now keep what they do not know in it (`readStructure`).

**Those written in charts are not stored.** They are read from the chart's sections as the order is shown: a step has the key its section is written in, and one that is on the lead sheet only has that of the
step before. Tried on all seven versions of the four songs, the order comes out right for each. So there is nothing to work out again for the library, and nothing to write to the live database, as was first
thought. A setlist gets `keys` of its own when a leader changes them.

## Everything else that knows the key

| | |
|---|---|
| **Capo** | Stays on its fret, and the shapes for the new key are shown, as for a written change now |
| **Printing** | The same order, the section again in its new key, and "↑D" in the line of codes |
| **Lead sheet** | As it is printed, with the change in the order beside it. Drawing it in two keys is not in this |
| **Pads** | See the question below: a pad in the old key clashes with the new one |
| **Range** | The key picker's colours are for the song's key. "Add a key change" says where the melody goes too high (RANGE.md) |
| **Share links** | A received song has a chart and no structure, so whoever plays from a link would be **in the wrong key**. The Worker sends the structure and the form with a shared song, before a change can be set |
| **Another variant** | Its structure is taken off, as now, and the change with it. The person is told |
| **Reports** | A song once, in the key it starts in |

## To be decided by the owner

1. **Pads.** The app does not know which section is being sung, so it cannot change the pad by itself. Recommended: while a pad plays in a song that changes key, the player has a button with the
   next key ("D"), which fades across to that pad (it can do that already, between two songs). The other choice is to leave pads out at first: whoever plays one stops it.
2. **Only at the start of a section.** Recommended: every key change in the library is, and one in the middle of a section would need the place in its words. A section can be split in the chart where it is needed.

## In what order

Each is a pull request of its own, and is of use alone.

1. **Written changes in the order**: "↑D" in the list, on paper and on the overview's card. Nothing is stored.
2. **`keys` is read and drawn**: a section again in its new key, going to it from the list, printing. Nothing writes it yet, so every app out can read it first (FORWARD_COMPATIBILITY.md).
3. **Share links** carry it.
4. **Setting one**: "Add a key change", and the structure's editor.
5. **The pad's button**, if that is wanted.

Property tests hold these through random orders, keys and edits: every step is on the page in the key it is sung in, once for each key; moving the song moves all of it; and a change is never at a step it was not put on.
