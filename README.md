# Chordless

Chordless is a web app for running a worship band's setlist: the lyrics and chords
for each song, laid out to be read from a device like a phone or tablet, prepared
and shared in advance, and controlled with one touch while you're playing.

It is built for live use. Everything you'd want to do mid-song (change song, scroll,
hide the chords on a verse you know) is a swipe or a tap. Everything that could go
wrong on stage (deleting a song, reordering the set) is behind an explicit edit mode,
and nothing is ever *forbidden*: a late song or a last-minute key change is always
possible.

## Who made it

Chordless is designed and built by an experienced software engineer who is also
an experienced church worship leader, so it is shaped by what is actually needed
week to week. It is built with the help of AI coding assistants (Claude Code,
mostly): they write a great deal of the code, but under human direction and
review, and the design, the priorities and the decisions are the author's.

The tests, the docs and the checks in CI are what keep that honest. There are
6000+ automated tests, and they run on Linux and Windows, in the engines of
Chrome, Edge and Safari, on every change, and on a Mac every day.

## Why Chordless?

Existing apps didn't meet the needs of the author and his worship team: patchy
cross platform support, awkward patterns for live use, poor use of screen space,
lack of shared song libraries, and little help with prep, planning and keeping
track of what was played.

Chordless has a few high level design goals that drive its features, listed
below. Most are already implemented. Some are planned, and marked as such.

### Making the most of your digital screen

We're still copying printed paper layouts onto screens, which wastes space.
Chordless embraces the fact that it's a digital screen, and tries UI patterns
that make use of it.

- **Smart layout:** the text is sized to be as large as the screen allows, in as many
  columns as fit, so you can read it from further back, on any size of device.
- **Show and hide, per section:** hide the chords on the chorus, because you
  know them. Or hide the whole chorus, because you know the lyrics too. But you
  really need that 3rd verse! Each section is separate, so the page shows
  only what you need. That saves space and means less poking at your device
  mid song. For most songs on a tablet, it removes any need to scroll during
  a song.
- **Lead sheets too.** Import a song with its SongSelect lead sheet, and you can
  switch to the notation, in whatever key you're playing.
- **Light and dark themes**. Table stakes, but also important so your device
  does not cause glare on stage.

### Built for live use

Apps used at live events need to be reliable and avoid disasters.

- **Stays awake** while you're live, so the screen doesn't dim mid-song.
- **One-touch control:** left/right changes song, up/down scrolls. Keyboard, touch and
  foot pedals that send arrow keys all work.
- **Edit mode for changes** cuts the chance of an accidental change while live.
  But changes are still possible when you need them.
- **Live updates**: changes other people make to a setlist you have open arrive in
  seconds, in a service or in rehearsal, with nothing to switch on.
- **Modal UI patterns** for most things, so you don't have to navigate away from
  the current song.
- **Fully offline capable.** All data is stored on your device, and synced when
  you have internet.

### Customisable to the musician

We're all special in our own way.

- **Singer?** Only show lyrics by default.
- **Guitarist?** Enable capo and tuning controls, separately from
  transpose.
- **Not a concert pitch instrument?** Set your instrument's pitch (B♭, E♭
  or F), and every song is transposed for you.
- **I know this song backwards!** Even the 3rd verse? Hide the sections you
  don't need to spend screen space on.
- **Make notes** on a chart to remind you of key information ("drop out here").
  These can be personal, or shared with the team.
- **Personal sync.** Use multiple devices, and your data and preferences sync
  between them. Fonts and theme are set on each device, because you read a phone
  and a tablet differently.

### Setlist creation

You know, the basics.

- **Add songs** from your library, or import from SongSelect or other ChordPro.
  Have variant versions of songs with alternate chords or lyrics.
- **Find songs fast.** Search by title, artist or any line of the lyrics. It
  finds other forms of a word ("praises" finds "praise"), poetic spellings
  ("ev'ry" is "every"), words in any order, and copes with a slip of the
  fingers. It keeps up as you type, puts the best match first and marks the
  words it found.
- **Start from an email.** Does your leader email the songs round? Forward it to
  Chordless, and it makes a setlist for you to check, with the songs and keys
  filled in.
- **Transpose** to your preferred key. If the song has a lead sheet, each key
  shows whether the melody goes too high or too low to sing.
- **Order songs** as you like.
- **Define song structure.** How many times are we doing the bridge? Or: we're
  only doing the chorus of this song.
- **Setlist metadata.** Date, time, leader, service type.
- **See song history.** When did we last do this song?
- **Track prepared vs played.** We often prepare more songs than we play. Tools
  to track what you *actually* played, rather than what you prepared, to help
  with planning. *Coming soon.*
- **Print it.** We'd rather you used a screen, but some people like paper. Choose
  lyrics, chords or lead sheets.

### Built for teams

- **Create your church.** Add one or more worship teams, and invite people to
  join as a team member, worship leader or admin.
- **Shared songs.** A synchronised song database for the whole church, so
  everyone is singing from the same literal hymn sheet.
- **Shared setlists.** Each team has its own. All current and past setlists,
  available to everyone on the team.
- **Undo mistakes.** Chordless keeps every version of a church's songs, so you
  can see who changed what, and an admin can put an earlier one back.
- **Share with guests.** Anonymously and temporarily share a setlist with
  anyone, even outside your team.

### Built in media player

Use it for home practice, team rehearsal, or live.

- **Metronome.** Plays at the song's BPM and time signature.
- **Tonic pads.** Upload your pad sounds and play the tonic. Fades and
  transitions between songs.

### Accessibility

- **Any device with a browser:** phones, tablets and laptops, iOS, Android, Windows, macOS,
  Linux and ChromeOS. There's nothing to install from an app store (though you can add it to
  your home screen and it behaves like an app).
- **Older hardware is a goal, not an afterthought.** Churches don't replace their iPads every
  two years. Chordless runs on devices up to about five years old (iOS and iPadOS 17,
  Chrome and Edge 120), which can all update to that for free.
- **Your own chart colours.** The colour of the lyrics, the chords and annotations, and a
  highlight behind chords or annotations (not the lyrics), to help with dyslexia or visual
  stress: each theme keeps its own. The highlight is yellow (pale in the light theme, deep in the
  dark) or your own colour. Preferences shows a verse as you change them, and says when a colour
  you choose is hard to read.
- **Annotations you can tell apart without colour.** Your own notes and the team's differ in weight,
  underline and a bullet, not only in colour.
- **Fonts.** A typeface for the app, the lyrics, the chords and annotations, each on its own
  (fonts your device already has, so they work offline), set beside their colours.

### Your songs stay yours

Song lyrics and chords are copyrighted, so Chordless keeps them private. They live on
your devices and, once you sign in, in Chordless's own storage: your personal songs are
for you alone, and a church's songs are for its members. The one exception is a share
link, which lets anyone who has it read that setlist, until it expires or you stop it.
Churches are expected to hold a CCLI licence. See [docs/SHARING.md](docs/SHARING.md) and
[docs/SPACES.md](docs/SPACES.md) for the thinking behind this.

## How it's built

Chordless is deliberately plain: TypeScript modules and [Lit](https://lit.dev/) web
components, no framework on top, and native browser features wherever possible.

- **Offline-first PWA:** a service worker precaches the whole app, and data is kept in
  IndexedDB. Pages have real URLs and survive a reload.
- **[Vite](https://vite.dev/)** serves the modules as they are in development (no build step
  there) and bundles them for production. The types are erasable syntax only, so Node can run
  the same files.
- **Cloudflare Worker:** serves the files, handles sign-in (with Google, or a code sent by
  email), syncs each device's songs and setlists, and runs the church and share-link services.
  Infrastructure that rarely changes is Terraform in [`infra/`](infra/README.md); deploys are
  wrangler's.
- **Cloudflare D1 and R2** are the remote storage. D1, a database, keeps accounts, churches and
  setlists. R2, a file store, keeps song charts, lead sheets and pad audio. Both are private, and
  only reached through the Worker, which checks who may read what.
- **Tested at three levels** (Node, browser unit tests, Playwright end to end), with CI,
  linting, type checks and a dependency audit on every pull request. Changes reach `main`
  only through reviewed pull requests.

## Documentation

**Working on Chordless**

- [DEVELOPERS.md](DEVELOPERS.md): running it locally, and the checks to run before a commit
- [docs/TESTING.md](docs/TESTING.md): how the tests are organised and written
- [docs/CI.md](docs/CI.md): the checks CI runs, and how changes are merged and deployed
- [docs/BUILD.md](docs/BUILD.md): the Vite build, the service worker and its precache
- [docs/PREVIEWS.md](docs/PREVIEWS.md): trying a branch on a phone or tablet
- [docs/COPY.md](docs/COPY.md): the words the app says, and how to change them

**Songs and setlists**

- [docs/SONG_VERSIONS.md](docs/SONG_VERSIONS.md): versions of a song
- [docs/TRANSPOSING.md](docs/TRANSPOSING.md): changing key, and the conventions for writing chords
- [docs/LEAD_SHEETS.md](docs/LEAD_SHEETS.md) and [docs/RANGE.md](docs/RANGE.md): lead sheets kept as music, and the range of a song
- [docs/ANNOTATIONS.md](docs/ANNOTATIONS.md): notes on a chart
- [docs/SEARCH.md](docs/SEARCH.md): finding a song
- [docs/EMAIL_IMPORT.md](docs/EMAIL_IMPORT.md): making a setlist from an email
- [docs/PRINTING.md](docs/PRINTING.md): printing a setlist
- [docs/CCLI.md](docs/CCLI.md): what CCLI's and SongSelect's terms mean for the app

**Teams and sharing**

- [docs/CHURCHES.md](docs/CHURCHES.md): churches, teams, roles and invitations
- [docs/SPACES.md](docs/SPACES.md): personal and team spaces on a device
- [docs/PERSONAL_LAYER.md](docs/PERSONAL_LAYER.md): who can change a setlist, and what each person keeps for themselves
- [docs/LIVE_SYNC.md](docs/LIVE_SYNC.md): how changes reach an open setlist in seconds
- [docs/SHARING.md](docs/SHARING.md): share links
- [docs/LIBRARY_HISTORY.md](docs/LIBRARY_HISTORY.md): who changed a song, and putting it back

**Data and storage**

- [docs/DATA_MODEL.md](docs/DATA_MODEL.md): songs, setlists and spaces
- [docs/CENTRAL_STORAGE.md](docs/CENTRAL_STORAGE.md): what is kept in D1 and R2
- [docs/SYNC_ARCHITECTURE.md](docs/SYNC_ARCHITECTURE.md): how devices sync with Chordless
- [docs/MIGRATIONS.md](docs/MIGRATIONS.md) and [docs/SCHEMA_RULES.md](docs/SCHEMA_RULES.md): changing stored data, and how the D1 schema is written
- [docs/BACKUP.md](docs/BACKUP.md): backing up what Chordless holds
- [docs/DATA_FOLDER.md](docs/DATA_FOLDER.md): the folder for backups and test data that all the worktrees share

**How the app works**

- [docs/ROUTING.md](docs/ROUTING.md) and [docs/STATE.md](docs/STATE.md): navigation and state
- [docs/THEME_SYSTEM.md](docs/THEME_SYSTEM.md): colours, type and scale
- [docs/API.md](docs/API.md): the Worker's internal API
- [docs/RECOVERY.md](docs/RECOVERY.md): when the app does not start
- [docs/OBSERVABILITY.md](docs/OBSERVABILITY.md) and [docs/ENVIRONMENTS.md](docs/ENVIRONMENTS.md): traces, and dev and prod
