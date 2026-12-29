# Transposing and chord conventions

How Chordless moves a chart to another key, and the music conventions it follows. The code is
`src/js/chart/transpose.ts`; `tests/transpose.node.test.ts` states these rules as properties, and
`tests/transpose.test.ts` holds the examples that pin a choice (see `docs/TESTING.md`).

## Keys

- A key is a name such as `G`, `Bb`, `F#m`. A minor key's **relative major** is three semitones up and
  two letters on: A minor's is C, F♯ minor's is A.
- **The keys on offer** (`getAvailableKeys`) are twelve, one for each note, in the current key's mode:
  C C♯ D E♭ E F F♯ G A♭ A B♭ B, or the same with `m`. There is no D♭, G♭ or C♭ (C♯, F♯ and B stand
  for them) and no D♯m, G♯m or A♯m. The current key is in the sixth place, so five are above it and six
  below, higher keys first. A key not on offer gets its twin's list (D♭ gets C♯'s).
- Moving a chord by nothing, or between the same key, leaves it exactly as written. Bar lines and
  `N.C.` are never changed; text that is not a chord is left and marked not valid.

## Key changes (a modulation)

A chart changes key with `{keychange: A}`: on a line of its own, or on the label's line before or after it
(`{keychange: A}{comment: Chorus 2}`, `{comment: Chorus 2} {keychange: A}`). The sections from there on are in
that key (`ChartSection.key`, set by the parser); a change just after a label, before any line, is that
section's.

- **Transposing moves a section in another key by as much as the song.** The song from G to F (down two)
  moves a chorus in B to A. Its chords are named for its own key moved, not the song's: that chorus's
  `D#m` becomes `C#m`, where F's flats would have made it `Dbm`. The section's key is moved with them.
- Nashville numbers in such a section count from its key, and so does a capo's shapes.
- The section shows the key it changes to beside its label ("Key: A"), as played.

## Naming notes

The same sound has two names (C♯ and D♭). Which is right depends on the key; this is notation
convention, not taste. A note is **named by its interval from the key**:

1. **Take the key's major scale.** A major key is its own scale; a minor key uses its relative major's.
2. **A note in that scale takes the letter of its degree.** Each letter A to G is used once, in order,
   so F♯ major is F♯ G♯ A♯ B C♯ D♯ **E♯**, and C♭ major is C♭ D♭ E♭ **F♭** G♭ A♭ B♭. No key on offer
   needs a double sharp or flat.
3. **A note not in the scale is a raised or lowered degree**, and takes that degree's letter, with the
   accidental that makes the sound. Each has a usual name and an alternative:

   | Above a major tonic | Usual | Alternative |
   | --- | --- | --- |
   | 1 semitone | ♯1 | ♭2 |
   | 3 | ♭3 | ♯2 |
   | 6 | ♯4 | ♭5 |
   | 8 | ♭6 | ♯5 |
   | 10 | ♭7 | ♯6 |

   In a minor key, the notes of the natural minor scale are rule 2. The rest are measured from the
   minor tonic: ♭2, ♯3, ♯4, ♯6 and ♯7 (G♯ in A minor, the leading tone; F♯, the raised sixth).
4. **No double sharps or flats.** If the usual name needs one, use the alternative (in F♯ major,
   G is ♭2, since ♯1 would be F𝄪). A theoretical key such as D♯ major, which would need them, falls back
   to naming by the key's sharps or flats.
5. **What the chart wrote picks between the two names of a note outside the scale, never a note in it.**
   Bb in C is ♭7, and moved to F it is Eb; A♯ in C moved to F is D♯ (♯6). A note in the scale takes the
   key's name whatever it was written as: Db in C, moved to A, is C♯.

Not decided: a chord's **function**. `F♯7` in C may be ♯4 or the dominant of V; only the key and the sound
are known, so it is ♯4.

**Plain names**, a preference (`note-names`: Preferences, Chords; it syncs with the person's other settings): correct naming
gives E♯ in F♯ major, B♯ in C♯, F♭ and C♭ in C♭, which some players do not read easily. With plain names they are shown as
the white notes they sound, F, C, E and B, in chords (`plainChord`, applied last in `chord-display`, after the capo) and in
ranges (`noteName(midi, key, 'plain')`). Nothing else changes: no other note has another name, a Nashville number is a
number, and what is kept stays by the scale (a chart's range directive, a lead sheet, whose staff needs no sign for E♯ in F♯
major where F would need a natural). `tests/transpose.node.test.ts`, `tests/pitch.node.test.ts` and
`tests/tuning.node.test.ts` check that a note or chord named plainly sounds the same, with all else as it was.

Notes on their own (a range, a lead sheet's notes: `noteName` in `pitch.ts`, through `noteInKey`) are named by the same
rule, with the octave of the letter: B♯3 is the C of octave 4 by its number. Before December 2026 they were named by the
key's side (sharps or flats), so F♯ major had F for E♯ and G♯ minor G♭ for F♯ (`tests/pitch.node.test.ts`).

## Nashville numbers

A number is a degree of the **major** scale, written `1` to `7` with `#` or `b` for the notes between
(`#4`, `b7`). It names the degree's letter directly (`4` in G is C; `b7` in C♭, which would need B𝄫, falls
back to A).

In a **minor** key the numbers can count from two places, and both are in use. It is a person's
preference (`nashville-minor`, in the preferences dialog), the relative major by default:

| | `6m` | `1m` | `1` in A minor | The minor scale is |
| --- | --- | --- | --- | --- |
| Relative major (original system, default) | the tonic | the sixth below | C | 6 7 1 2 3 4 5 |
| Minor tonic | | the tonic | A | 1 2 b3 4 5 b6 b7 |

The preference decides how numbers are shown, how a chart written in numbers is read (a chart read
earlier keeps the reading it was parsed with until it is parsed again), and the key it is moved from.
A major key counts from its tonic either way.

## What the tests check

Properties (`tests/transpose.node.test.ts`, 1000 cases each, seeded): a chord moved by n sounds n semitones
higher with its extension, bass and brackets kept; moves compose and round trip; 12 semitones changes
no sound; the notes of a key are named on seven letters in order; notes outside the key take the usual
name, or the written one; a note in the key takes the key's name; no double accidentals; a Nashville
number is a major-scale degree from the right place; a section in another key moves by as much as the song
and is named in its key moved; the keys on offer are as above; nothing typed into a
chart makes transposing throw.

Mutation testing over `transpose.ts` (Stryker, December 2026, a spike outside the repo): the old
examples killed 74% of mutants, the properties alone 63%, and the properties plus the examples that
pin a choice 81%.
