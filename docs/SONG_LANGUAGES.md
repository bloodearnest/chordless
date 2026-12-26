# Songs in more than one language

Status: **a proposal, nothing built** (2026-12-26). "Questions", at the end, is what the owner is to decide.

## What it is for (the owner, 2026-12-26)

A chorus or a verse is sung in another language: the same melody and chords, other words. It is **not sung every time**: a leader
chooses it for a setlist. It is usually sung as **a section of its own in the order, after the English**: the chorus in English, then the
chorus in Spanish. It can be chosen **for each section**.

## The model

- **A translation belongs to a section of the song.** It has a language and its own words. It has no chords of its own: they are the
  section's, so a reharmonised chorus is reharmonised in every language, and so are a key, a capo and Nashville numbers.
- **It is a part of that section**, as "Chorus 1b" is, with a lasting id. A structure's steps are the ids of parts (RECONCILE.md, "Structures"), so
  a setlist chooses a translation by having it as a step, once for each time it is sung:

      V1  C  C (es)  V2  C  C (es)  B

- **It is not a variant.** A variant is chosen for the whole song, and the leader would need one for each mix of languages and sections.
- **A song's own structures never have one.** So a song is as it was, everywhere, until a leader adds a translation to a setlist's structure.

## What people see

**In a setlist that uses one**, the translated section is drawn once, straight after the section it translates, named "Chorus (Español)". The list beside the
song says when it is sung ("C", "C es"), and a tap goes to its words. This adds to the page and moves nothing: the rule that a structure
never moves, repeats or leaves out a section (the owner, 2026-12-24) stays, but for this: **a translation is drawn only where the setlist uses it.**

**In any other setlist**, nothing: no words, no button.

**In the library**, the song's details list its languages, and a translation's words can be read and changed there.

**On the lead sheet**, the music is as printed, in English. The list says where the other language is sung. Its words are not put under the notes:
see "Not in the first version".

**In print**, it is as on the page.

## How a leader chooses it

In the setlist's edit mode, the "Song structure" dialog offers each section's translations where it offers the sections to add. Beside a section that
has a translation there is a quicker way: **"+ Español"**, which adds the translation as the next step.

A song with no structure in the setlist is given a copy of the library's default first, as setting a structure does now.

## How the words are put in

From the song's details, "Add a language": choose the language, then the section, and paste or type the words **a line for each line of the
section**, with that line shown above it. The chords are then placed on the new words:

- **To start with**, each at about the same place along the line, on the start of a word.
- **Then by a person**: press a chord, then the word it belongs on. Languages differ in the order and length of their words, so some will always need this.

A line with no translation is left empty. A section with more or fewer lines than the English is refused, and says which line is over.

## How it is kept

In the song's bundle in R2, beside the ChordPro and the MusicXML, as it is words:

```
"languages": [
  { "id": "<ULID>", "language": "es", "section": "<the id, in the form, of the section it translates>", "name": "Chorus 1",
    "lines": [ { "text": "Cuán grande es Él", "chords": [0, 11] } ] }
]
```

- `chords` is where each chord of the English line falls in this one, in the order they come: a place in the text. **The chords' names are
  not kept.** If the English line has gained a chord since, that one is placed as at the start, until a person moves it.
- `name` finds the section again if the form is worked out afresh and its ids are lost.
- **No change to the Cloudflare D1 database.** The Worker keeps a bundle's fields that it does not know, and a setlist's structure already holds ids.
- **An app from before this must not lose it.** One that changes a song sends the bundle it knows, without `languages`. So the first
  release only reads and keeps the field, and writing comes in a later one, once the older clients are retired (MIGRATIONS.md, "Changing a stored format and its API").
- An import of the same song again keeps it. Making a variant of a song copies it.
- A share link sends no structure, so the Worker is to send the translated sections the setlist uses, placed and ready to draw.
- The history has every change, as the bundle's hash changes.

## The licence

**Not settled, and to be asked of CCLI.** A translation is a work of its own. `docs/CCLI.md` says nothing of them yet. Until it does, the page that adds one asks where the
words are from (a published translation, or the church's own), and keeps the answer with them.

## Not in the first version

- **Words under the notes of the lead sheet.** A lead sheet has a row of words for each verse, so there is room for a language. But each word has to be cut
  into syllables, one to a note, and languages differ in how many there are: a person would do it, note by note.
- Showing two languages side by side, line under line.
- A whole song in another language, chosen at once: it is every section's translation, and can be a button later.
- The app's own words in another language (TODO, "localisation"): that is another thing.

## Slices

| # | Slice | Done when |
|---|---|---|
| 1 | The app and the Worker read and keep `languages` | an older song, an import made again and a variant all keep it |
| 2 | A translation is drawn, listed, printed and shared where a structure has it | a setlist with one, put in by hand, is right on the page, in print and by a link |
| 3 | Adding and changing one in the song's details | a chorus is added from pasted words, and its chords are moved |
| 4 | Choosing it in a setlist's structure | "+ Español" adds it after its section |

There is no translated song in the church's library to try this on (looked for in the backup of 2026-12-22), so slice 2 needs one or two real ones.

## Questions

1. **Is a translation drawn straight after its English section**, once, as above? The other way is at the end of the song, all together.
2. **Who may add one to the library?** Proposed: a worship leader or an admin, as for a variant.
