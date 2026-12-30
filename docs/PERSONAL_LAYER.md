# The shared setlist and the personal layer

Who may change what in a setlist, and what each person keeps for themselves. **Built**, but for "Not decided". The shared setlist is in the Cloudflare D1 database (CENTRAL_STORAGE.md), and each
person's own layer syncs privately through their account (`overlay-sync.ts`, "What syncs", below).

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

## Looking through the library

A song in the library is there to be looked at, mostly by a leader choosing songs for a setlist (decided 2026-12-27).

- **It is shown as a setlist's song is.** It starts as the person has every song (lyrics only, say: `startsAs`), and follows that when they change it; edit mode's bar has the
  whole song's choice of lyrics, chords, both or lead sheet; and the order it is sung in is beside it, the library's (`libraryStructure`). It is one component,
  `<song-content>`, which is given all of that and says what is pressed in it (the setlist page uses it too, and keeps what the library only tries).
- **What is changed on the open song is only tried**: its key, and how its sections are shown. It lasts for as long as the song is open, in edit mode or
  not, and none of it is saved. (Before, leaving edit mode saved the key to the library's song, for the whole church, and the sections as the
  person's own for the song, which every setlist started from. Sections saved then are ignored, and dropped from the device and the account at the next save or
  sync, as a song's own capo was: `withoutRetired`, `song-user-prefs.ts`.) `tests/library-tries-model.test.ts` holds this through random edits.
- **A section's controls do what they do in a setlist** (`section-rules.ts`), and there are no annotations: they are kept with a song in a setlist.
- **"Add to setlist" takes it as it was tried** (`add-to-setlist-dialog.ts`, `add-library-song.ts`; the plus in the header, in edit mode or not, as adding a song
  is never behind edit mode). It goes at the end, in the key it is in, which everyone has. The sections the person changed are kept as their own in that setlist, as they are
  when set there; the rest start there as they do here. Every setlist that reads the same library is offered, so any of a church's teams', with the next to come
  chosen, and a new one. Who it is for is asked, or not, as when a song is added in the setlist ("Who controls a setlist", below). The library stays open, for the next song.
  The lead sheet is not carried: a setlist does not keep which songs are shown as one.
- **A song that the setlist has already** can be gone to in place of being added again, which is what is offered first, here and in the setlist's Add Song (`songAlreadyIn`,
  `song-twice-dialog.ts`; the owner, 2026-12-30). It is asked and not refused: two versions of a song can both be meant. A reprise goes back to the song that is there. Times Played counts
  a setlist once, however often it has the song (`usageOfShown`), and so must any report. Songs just imported say so too, and are not ticked, where there are several.
- **What is wrong is put right in the song's details**, and that is saved, for everyone with the library. Its structure, its variants and its melody
  range (while it is being set) say so in a church's library, to whoever may change it (`library-change.ts`). The structure saves with
  "Save to library", and has Undo while the details are open (`song-structures.ts`).

## Who controls a setlist

The people who may change the shared setlist are:

- **its leader**: the setlist's `leaderId` is a person whose address is the signed-in account's;
- **an admin of the church**, for any setlist of any team. This covers the leader's device being broken: no new
  machinery;
- **a worship leader (`writer`) who is on the setlist's team** (`followed_teams`, which only an admin sets). A worship leader
  of the church who is not on the team cannot (user, 2026-12-24; from 2026-12-05 any could);
- **you, in a personal space, always**, whoever the setlist records as its leader.

Everyone else has the personal layer and nothing more. They see the setlist, play it, and fit it to themselves.

**A control that changes the shared setlist is marked** by a warm edge (THEME_SYSTEM.md, "Who a change is for").

**Someone else's setlist is asked about first** (`edit-scope-dialog.ts`, `AccessController.ask`). The worry is another
leader's setlist changed by accident, so whoever may change a setlist they do not lead, an admin too, is asked as they make a
change that everyone would have. **Turning on edit mode asks nothing** (user, 2026-12-25): much of it is for oneself (a capo,
the tuning, which sections show), and it offers the rest as it does to the leader. What asks:

- moving or removing a song, and changing its key, tempo, structure or version, and the setlist's details: these have no personal
  form, so the answer is **Change it for everyone** or to close the question, which changes nothing;
- adding a song (in the setlist, or to it from the library), and putting a song back to its defaults: **Just for me** (the song is added for oneself; the key and tempo are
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
- **Section display**, as now: which sections show chords or lyrics, which are hidden or collapsed, and which of those a leader's structure leaves out are shown anyway.
  A section a person folds opens again to what it showed, and stays folded when they show the whole song another way (it then opens
  to that). An instrumental has nothing to show as lyrics, so it folds itself for "Lyrics" and opens for the others, unless the person folded it.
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

A setlist keeps no text of a chart of its own. How a chart will be changed, by whom and for whom, is CHART_EDITOR.md (a plan).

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

Choosing a type sets the switches; Custom shows them to change one by one. The switches are the truth, and a type only a
preset over them. A person with the capo on becomes a guitarist, one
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
tuning or pitch is changed on the **setlist overview** in edit mode, in the bar under the header (`<setlist-bar>`), by people who have
that control. Out of edit mode it is in the line above the songs, only where it is not standard or concert. A song's capo or pitch is
in the same place on the song (`<song-bar>`).

**Not covered:** only offsets, so drop D and other tunings that change the shapes and not the key are not.
Working names:
"Tuning", "Instrument", "Capo" and "Pitch"; "My key" was considered and is a letter, not an offset.

## Not decided

- **Other writers changing the core properties.** A worship leader who is not on the setlist's team cannot. If teams
  want it, the options are, in the order I would try them: **suggestions** (a writer proposes, the leader
  accepts each change) and an **editors list** the leader chooses.
- **Hiding a shared song for oneself** (skipping one that does not apply to them). Not designed.
- **A personal variant** of a chart (CHART_EDITOR.md, "The last slice: Just me").

## Where it is kept

Who controls a setlist is worked out in `src/js/setlist/setlist-control.ts`, for the page, and checked by the Worker. A song someone adds for themselves is an entry marked `local`. The rest:

| What | Kept as | Notes |
|---|---|---|
| Start with lyrics only | `section_defaults` | the switch |
| Capo and tuning controls on | `enable_capo` | the switch (off, what was set is kept, and not shown) |
| Instrument pitch controls on | `enable_pitch` | the switch |
| The type | `musician_type`: `singer`, `guitarist`, `transposing`, `general` (shown as Other), `custom` | `drummer` is read as `singer`; changing a switch by hand makes it `custom` (or the preset it now matches) |
| Tuning, device default | `tuning` (semitones the shapes go up) | |
| Tuning, this setlist | `setlist/local-state.ts`: `tuning`, null for the device's | |
| Capo, a song | per setlist, per song | added to the tuning |
| Pitch, device default | `pitch` (`concert`, `bb`, `eb`, `f`) | stored as the choice; the offset is derived |
| Pitch, this setlist | `local-state.ts`: `pitch`, null for the device's | |
| Pitch, a song | `local-state.ts`: by song, replaces the others | |

For a song the chords move by **tuning (setlist's, else the device's) + pitch offset (song's, else the
setlist's, else the device's) − capo**, each only if its switch is on. The page works this out and
gives the song display one number; a view with no setlist (the library) uses the device defaults. The
chord display is given the one capo that does the same (`shapesFor`, `tuning.ts`), and Nashville numbers ignore it.

The lead sheet's notes move by the pitch alone, not by the tuning or the capo, which are about shapes.
