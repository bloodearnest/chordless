# The shared setlist and the personal layer

Who may change what in a setlist, and what each person keeps for themselves. Written 2026-11-13 when
the app first had to be thought of for several people: until then it had one user, who was the leader,
the writer and the reader all at once, and the design mixed the three up. **Built** (updated 2026-12-03);
"Today", below, says what, and "Not decided" what is not.

The shared setlist is in D1 (docs/CENTRAL_STORAGE.md) and each person's overlay and settings sync privately
through their own account, to their other devices (`overlay-sync.ts`, "What syncs", below). Google Drive is no
longer part of any of it; where this page once spoke of Drive, it now speaks of the server.

The principle is in CLAUDE.md: *be permissive in the moment*. Nobody is stopped from adapting what they
see to how they play; rights only decide **what reaches the shared setlist**. This is the model that
makes both true.

## The model

A setlist has two layers.

- **The shared setlist** is on the server. It is the leader's plan for the day: which songs, in which order, in
  which key and at which tempo, the notes on them, and the annotations meant for everyone.
- **The personal layer** is on each device and synced only through the person's own account (`overlay-sync.ts`; never to anyone else): how this person plays it. It is kept in the
  setlist's local state (`setlist_local`), which a pull never touches.

Nothing needs merging between them. A person's changes are in the layer, the shared setlist is the
leader's, and the sync only ever sends the leader's.

## Who controls a setlist

The people who may change the shared setlist are:

- **its leader**: the setlist's `leaderId` is a person whose address is the signed-in account's;
- **an admin of the church**, for any setlist of any team. This covers the leader's device being broken: no new
  machinery;
- **a worship leader (`writer`) who is on the setlist's team** (`followed_teams`, which only an admin sets). A worship leader
  of the church who is not on the team cannot (user, 2026-12-24; from 2026-12-05 any could);
- **you, in a personal space, always**, whoever the setlist records as its leader.

Everyone else has the personal layer and nothing more. They see the setlist, play it, and fit it to themselves.

**Someone else's setlist is asked about first** (`edit-scope-dialog.ts`, `SetlistPage.askScope`). The worry is another
leader's setlist changed by accident, so whoever may change a setlist they do not lead, an admin too, is asked as they make a
change that everyone would have. **Turning on edit mode asks nothing** (user, 2026-12-25): much of it is for oneself (a capo,
the tuning, which sections show), and it offers the rest as it does to the leader. What asks:

- moving or removing a song, and changing its key, tempo, structure or version, and the setlist's details: these have no personal
  form, so the answer is **Change it for everyone** or to close the question, which changes nothing;
- adding a song, and putting a song back to its defaults: **Just for me** (the song is added for oneself; the key and tempo are
  left as they are) or **Change it for everyone**.

"Everyone" holds while the page is open; anything else is asked again the next time. The one who leads it is asked nothing, and
nobody is about a song they added for themselves. A **shared annotation** is not asked about either: it takes nothing away, and
"Everyone" is chosen for it in its editor, where "Just me" is the default.

The Worker refuses a change from anyone else (`worker/src/team-setlists.ts`); it cannot know whether the person was asked.
Adding a song to a setlist from Import Songs, or updating one from an email, is not asked about: the setlist is chosen by name there.

(What the **writer** role means follows from this: a writer makes setlists for their teams and leads them, and adds songs to
the library. A reader does neither (pads may be added by any member).)

## What is shared, and who changes it

Only the people above change these:

- the songs in the setlist, their order, and removing one;
- each song's **key** and **tempo**, and which **variant** of the song it uses;
- the setlist's details (date, type, name, leader);
- **shared annotations**: those made with "Everyone" (`SetlistEntry.annotations`).

The point is **protection against accidents**, not a question of trust: a key knocked while someone tries
to scroll should not reach the whole band. So the controls are not offered to anyone else, and those who may
change someone else's setlist are asked whether they mean to.

A last-minute change must still be possible for the leader, and for the person who has to cover for them
(an admin). For everyone else the personal layer is the way to adapt, which is why it has to be good.

## What is personal

Synced only through the person's own account (`overlay-sync.ts`), never to anyone else, and exported into the person's own export file, when they ask (see "Export"). All of it is the person's own and nobody else's business.

- **How I play it** (below): the tuning or pitch of my instrument, and a capo, so the chords shown fit
  how I play. Not the setlist's key, which is the leader's.
- **Songs added locally.** Anyone may add a song to a setlist for themselves, which is the congregation
  member starting a song a cappella, offline. It is kept in the layer, shown after the song it was added
  after, and never sent. Its key and tempo are the person's own. They can remove it, and only
  what they added: the shared songs are not theirs to remove.
- **Private annotations** ("Just me"), as now (`annotations/store.ts`). Only the people who control a
  setlist can make one "Everyone".
- **Section display**, as now: which sections show chords or lyrics, which are hidden or collapsed.
- **The device's own preferences**: pads, the click, the theme.

## What syncs between a person's devices, and what does not

Through the account (`overlay-sync.ts`, the Worker's `/api/account/overlays`, one document the account owns; a deletion is said in
it, as `{}` or a setting's `null`, docs/SYNC_ARCHITECTURE.md):

- the **overlay of each setlist**: its local state (sections shown, tuning, pitch, capos, private annotations) and the
  songs added for oneself. A church team's space syncs these and nothing else of the layer;
- the **overlay of each song**: the sections and pad set chosen for it. Synced from the Personal space, as a church's
  songs are shared by its teams and would be sent by each;
- the **settings that describe the person**, not the device (`PERSONAL_PREFERENCE_KEYS`): what they play (`musician_type`,
  the section defaults, the capo and pitch switches, `tuning`, `pitch`), the chart's colours, and how it is written
  (Nashville numbers, where they count from in a minor key, unicode accidentals, plain note names, the Real Book lead sheet
  style).

Kept on the device, whoever signs in: fonts and sizes, the theme, keeping the screen awake, how far ahead songs are drawn,
whether songs have their structure beside them (docs/RECONCILE.md),
the media player's settings and state (pads, the click), the default space and the person's id in each space. A person
reads a phone and a tablet at different distances, and plays pads and a click through different speakers.

Each sync compares what this device keeps with what it last sent or took, sends what changed here and takes what
changed elsewhere; an item changed in both keeps this device's, the person's latest act here. What a person has left
(a church) is kept here and left alone.

## Export

The personal layer syncs between a person's devices; an export is the other way to keep it (a backup), or to carry it to a
device that is not signed in. It is the space's export (docs/SPACES.md, "Export and import"). The export zip holds a `personal.json` when the
person leaves "Include my own settings and annotations" ticked: for each exported setlist what the device
keeps (capo, sections shown, tuning, pitch, private annotations) and the songs added for the person alone,
the per-song settings of the space, and the settings that describe the person and not the device (what they
play, the chart's colours and how it is written: `PERSONAL_PREFERENCE_KEYS`). The theme, text size, screen and media settings
and the choice of spaces are the device's, and stay out. It is private: leave it off for a file to share.
Importing puts it back **only where this device keeps nothing** (it never overwrites), setlist by setlist
for those the space has, and the songs a person added are added again if the setlist lacks them.

## Editing songs

**Superseded by `docs/CHART_EDITOR.md` (2026-12-05).** A chart is changed in four reaches: the song fixed in place (an admin), a
new version (a worship leader), this setlist only (a hidden variant, for those who control the setlist), and, undecided, just
me. A setlist still keeps no text of a chart of its own (`chordproEdits`, which nothing wrote, was removed): a setlist-only
edit is a hidden variant of the song that the entry names. A reader's change still stays on the device and is held back from
sync. "A personal variant of a chart" (below) is the last slice of that design.

## How I play it

One question, asked at first use and in Preferences, **"What do you play?"**, decides which of a few
independent controls are on. It is a set of presets over switches, so that a person can also set each
switch themselves (**Custom**). These settings describe the person, so they sync through their account.

| Type | Lyrics only to start | Capo and tuning | Instrument pitch |
|---|---|---|---|
| Singer or drummer | yes | no | no |
| Guitarist | no | yes | no |
| Transposing instrument | no | no | yes |
| Other (keys, bass, anything at concert pitch) | no | no | no |
| **Custom** | the person's choice | the person's choice | the person's choice |

Choosing a type sets the switches; Custom shows them to change one by one. (They are already separate
settings today: the musician type, the sections' defaults, and whether the capo control shows. A type is a
preset that sets them, not a fact kept beside them.) A person with the capo on becomes a guitarist, one
who chose lyrics only a singer, anyone else "Other".

**Guitarist.** Two things move the shapes, and they add:
- **Tuning**, for a guitar tuned down: standard, or down from E♭ standard (-1) to B standard (-5). A device default
  ("I always tune down"), and one for **this setlist** ("tuned down tonight") that wins over it.
- **Capo**, for a song in a setlist, 0 to 11. It is added to the tuning, and the song's header shows the total, so
  it is clear what is being applied: tuned to E♭ standard with a capo 2 plays as a capo 1. A capo belongs to
  the song in that setlist only, never to the song: the next time it is played (another setlist, another key)
  it may need none, so a capo chosen in one setlist is never used in another. On a song opened from the
  library a capo is a try-out, gone when the song is closed. (Until 2026-12 a song had a capo of its own,
  used in any setlist; one kept then is ignored, and dropped from the device and the server at the next
  save or sync.)

**Transposing instrument.** The **instrument pitch**: Concert, B♭, E♭ or F (for the chords: a B♭ horn
reads up a whole step, an E♭ up a sixth, an F up a fifth). A device default ("I play alto sax"), one for
**this setlist** ("B♭ sax this week") that wins over it, and one for **a song** that replaces both for
that song (the song where the horn is swapped). The key shown is the shared key plus the offset.

**Singer, and Other:** none of this, and nothing in the header for it.

**Where each is set.** The type, the switches and the device defaults are in **Preferences**. The setlist's
tuning or pitch is a row on the **setlist overview**, shown to people who have that control and editable
in edit mode, as the rest of the setlist's settings are. A song's capo or pitch is in the song's header,
as the capo is now.

**Not covered:** only offsets, so drop D and other tunings that change the shapes and not the key are not.
Working names:
"Tuning", "Instrument", "Capo" and "Pitch"; "My key" was considered and is a letter, not an offset.

## What goes away, and what changes

- **A writer's change of key or tempo on someone else's setlist** is no longer offered. Today any writer
  can. The person's way to a different key is how they play it (above).
- **The read-only reset path** (a reader's changes replaced by the leader's, the "differs from official"
  button, the revert) is gone (step 6): non-owners have no shared edits, a person's changes are in the
  layer, and nothing is replaced. Changes a device made before stay until the leader next changes
  the setlist, which replaces them as any pull does, without a notice.
- **Conflicts become rare**: only the leader and someone covering for them can write the setlist's file.
  The server's version wins, and the Worker's 409 on a write over a change made since the pull (built)
  guards it. What is missing is telling the person whose change lost; a small notice, later.
- **A merge for a setlist changed on both sides** (a leader's version as the base, the other's songs and
  annotations added) was built as a pull request and **not merged**: with this model there is nothing
  for it to do.

## Not decided

- **Other writers changing the core properties.** The simple version above says they cannot. If teams
  want it, the options are, in the order I would try them: **suggestions** (a writer proposes, the leader
  accepts each change: designed in SYNC_ARCHITECTURE.md), a **stand-in** (a writer confirms they are
  changing it for the leader), and an **editors list** the leader chooses. None before the simple version
  has been used by several people.
- **Hiding a shared song for oneself** (skipping one that does not apply to them). Not designed.
- **A personal variant** of a chart.

## Today

What is built and will change:

- Who controls a setlist is built (`src/js/setlist-control.ts`): key, tempo, order, removal and the
  setlist's details are offered only to them, and non-owners' Add Song makes a local addition (`local`
  on the entry: never sent to the shared setlist, a share or an export; it syncs only as the person's own overlay). A setlist whose leader
  cannot be found is its creator's (`createdBy`), here and in the Worker's delete rule.
  The read-only reset path (toast, "differs from official" button, revert) is removed.
- Capo (for a song in a setlist, 0 to 11), the guitar tuning (device default, and per setlist), section display and
  private annotations are in the personal layer. The first-use setup and Preferences ask "What do you
  play?" (#193). The transposing instrument's pitch moves the chords and the lead sheet's notes.
- "Everyone" annotations are for those who control the setlist; the rest have "Just me".
- The overlays and the person's settings sync between their devices (`overlay-sync.ts`).
- Shared annotations, the delete rule (whoever controls a setlist may delete it) and the
  Worker's check of it, the 409 on a stale write, and the default space are built.

## Implementation plan

What is kept, and where (on the device, and synced as above except where the notes say; the types are presets over the switches, so the switches are
the truth):

| What | Kept as | Notes |
|---|---|---|
| Start with lyrics only | `section_defaults` (as now) | the switch; `setMusicianType` sets it today |
| Capo and tuning controls on | `enable_capo` (as now) | the switch; renamed in the UI |
| Instrument pitch controls on | `enable_pitch` (new) | the switch |
| The type | `musician_type`: `singer`, `guitarist`, `transposing`, `general` (shown as Other), `custom` | `drummer` is read as `singer`; changing a switch by hand makes it `custom` (or the preset it now matches) |
| Tuning, device default | `tuning` (semitones the shapes go up: 0, 1, 2) | |
| Tuning, this setlist | `setlist/local-state.ts`: `tuning`, null for the device's | |
| Capo, a song | as now: per setlist, per song | added to the tuning |
| Pitch, device default | `pitch` (`concert`, `bb`, `eb`, `f`) | stored as the choice; the offset is derived |
| Pitch, this setlist | `local-state.ts`: `pitch`, null for the device's | |
| Pitch, a song | `local-state.ts`: by song, replaces the others | |

For a song the chords move by **tuning (setlist's, else the device's) + pitch offset (song's, else the
setlist's, else the device's) − capo**, each only if its switch is on. The page works this out and
gives the song display one number; a view with no setlist (the library) uses the device defaults. The
chord display is not changed: the number is given to it as the one capo that does the same (`shapesFor`
in the open #191), and Nashville numbers ignore it.

Pull requests, in order, each building on `main` as it is:

1. **"What do you play?"** (#193): the switches, the presets, Custom; the first-use setup and
   Preferences (replacing the lyrics-only radios and the capo toggle); existing settings carried over;
   no change to what is drawn. Header controls show or hide by the switches (the capo already does).
   It has the types that have something to give, singer or drummer, guitarist, other and Custom; the
   transposing instrument, and its switch, come with its pitch controls in step 3.
2. **Guitarist** (built): tuning, the device default in Preferences and one per setlist in a row on the
   overview, editable in edit mode (and shown out of it only when it is not standard), with the capo
   added to it. The chords move up by the tuning and down
   by the capo, given to the existing chord display as the one capo that does the same (`tuning.ts`:
   `shapesFor`). The song's header says "Tuning: ..." when it is not standard, and the capo picker shows
   the keys the shapes are played in, from the tuning. A setlist's tuning is in its local state
   (`setlist/local-state.ts`), the device's in the `tuning` preference; with the capo and tuning
   controls off there is no tuning at all. It replaces #191's single offset.
3. **Transposing instrument** (built, the chords and the lead sheet's notes): the pitch (Concert, B♭,
   E♭, F) as a device default in Preferences (when the pitch controls are on), one per setlist in a row on
   the overview (editable in edit mode; shown out of it only when not concert pitch), and one per song
   in a picker in the song's settings (replacing the other two). The chords move up by the pitch
   (`instrument-pitch.ts`), with the tuning, and down by the capo, as the one capo that does the same
   (`shapesFor`). The song's header says "Instrument: ..." when it is not concert pitch. The setlist's
   pitch and each song's are in the setlist's local state, the device's in the `pitch` preference, the
   switch in `enable_pitch`; the first-use setup and Preferences have the type "I play a B♭, E♭ or F
   instrument". The lead sheet's notes, a horn player's too, are moved by the pitch alone (not the
   tuning or the capo, which are about shapes): the whole sheet, in the setlist (`applyMelodyMode`) and in
   the library (the device's pitch), and the notes shown in the chart's instrumental parts
   (`song-section`'s `pitchUp`). A shown sheet is engraved again when the pitch changes.
4. **Who controls a setlist** (built): the controls for key, tempo, order, removal and "Everyone"
   annotations offered only to them. The page decides it once per setlist (`_controls`); the overview
   shows plain text, no drag handles or delete buttons; the song's key picker and BPM steppers are
   locked; the info dialog says who can change it. The Worker enforces who may since
   2026-12-24, and a setlist someone else leads is asked about first.
5. **Songs added locally** (built, with 4): someone who does not control the setlist adds a song as an
   entry flagged `local` in their own copy; it is marked "Just me" in the overview and can be removed
   and changed by them alone.
6. **Remove the read-only reset path** (built): the toast with Undo, `resetSetlists`, the "differs from
   official" button and dialog, and `sync/revert.ts`.

Tests, as for any preference: the arithmetic in node, each control's setting and its being kept, storage
blocked, the carry-over, and the setlist page following a change.
