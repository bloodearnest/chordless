# How notes are spelled

When a chart is moved to another key, every chord root and bass note gets a new name. The same sound
has two names (C# and Db); the name that is right depends on the key. This is notation convention,
not taste, and `src/js/transpose.ts` follows it. The properties in `tests/transpose.node.test.ts`
state it.

## The rule: spell a note by its interval from the key

1. **Take the key's major scale.** A major key is its own scale. A minor key uses its relative major's
   (three semitones up, two letters on): A minor is C major's scale, F♯ minor is A major's.
2. **A note in that scale takes the letter of its degree.** Each letter A to G is used once, in order, so
   in F♯ major the notes are F♯ G♯ A♯ B C♯ D♯ **E♯**, and in C♭ major they are C♭ D♭ E♭ **F♭** G♭ A♭ B♭.
   A key with seven sharps or flats has no note that needs two.
3. **A note not in the scale is a raised or lowered degree**, and takes the letter of that degree, with
   the accidental that makes the sound. Each has a usual name (a table below) and an alternative:

   | Above a major tonic | Usual | Alternative |
   | --- | --- | --- |
   | 1 semitone | ♯1 | ♭2 |
   | 3 | ♭3 | ♯2 |
   | 6 | ♯4 | ♭5 |
   | 8 | ♭6 | ♯5 |
   | 10 | ♭7 | ♯6 |

   In a minor key the notes of the natural minor scale are rule 2. The others are measured from the
   minor tonic: ♭2, ♯3, ♯4, ♯6 and ♯7 (G♯ in A minor, the leading tone; F♯, the raised sixth).
4. **No double sharps or flats.** If the usual name would need one, use the alternative (in F♯ major,
   G is ♭2, since ♯1 would be F𝄪).
5. **What was written picks between the two names of a note outside the scale, never a note in it.**
   A chord written with a sharp or a flat that is outside the scale keeps that kind where it can: Bb in C
   is ♭7, and moved to F it is Eb; A♯ in C moved to F is D♯ (♯6). A note in the scale takes the key's name
   whatever it was written as: Db in C, moved to A, is C♯.

## What is not decided here

- **A chord's function.** `F♯7` in C may be ♯4 or the dominant of V; only the key and the sound are
  known, so it is ♯4.
- **Showing E♯ as F.** Correct spelling gives E♯ in F♯ major, B♯ in C♯, F♭ and C♭ in C♭. A person who
  would rather read F or C or E or B instead may want to say so: planned as a preference, not built.
- **Instrument pitch names** (`pitch.ts`) use the older rule (sharps or flats by the key's side).

## Nashville numbers to letters

A number is a degree, so it takes the letter of that degree directly (`4` in G is C; `♯4` is C♯;
`♭7` in Cb would need B𝄫 and so falls back to the key's sharps or flats). See `docs/` on where a minor
key's numbers count from (a preference: the relative major, the default, or the minor tonic).
