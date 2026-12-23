# The church and teams screens, on the new storage

**Status (2026-12-03): the plan, with its decisions made (the first four on 2026-11-29, the church page's on 2026-12-03). Built so far: what is marked "done", and the library filter and home tabs in the PRs named below.**

Everything is kept on Chordless now (docs/CENTRAL_STORAGE.md), so the screens can say what is true: you have **one
Personal library**, and you are a member of **churches**. A church has one library, one list of people with church-wide
roles, one licence number, and one or more **teams**. A team is a name and its setlists; it has no page of its own.

## Where it stands

Done:

- The Drive screens are gone (#360), and the Drive sync with them (#361).
- A church team's old "Manage Users" page links to its church (#360).
- An invite has a short code and its own page: what it is for, sign in, join (#372, #374). The church page emails an
  invite and offers the link to copy.
- A signed-in Personal space moves to Chordless by itself, with no Move button (#377); Google sign-in asks for who you are
  and no files (#378).
- The libraries move is built, behind a flag (docs/DEVICE_LIBRARIES.md).

Still as it was, and what this plan changes:

- `/account` still lists **spaces** (Sync, Manage Users, Manage Data, Make default) and a separate list of church forms is at
  `/account/churches` (`church-console.ts`, one long template).
- The home page cannot filter by team. "Show on my home page" (`followed`) only hides a team altogether, takes effect only at
  the next membership check, and has no use now that the home page lists every team.
- "Look for my teams" does nothing a person needs: it happens by itself.
- Changes to a church, its teams and its people are made as if offline were fine.

## The screens

### `/account` (Account)

1. **You:** name, email addresses, how you sign in.
2. **Your library** (Personal): songs and setlists, last sync, and Data (export, import, remove from this device).
3. **Your churches:** a card for each: its name, your role, its teams with their counts, sync status. **Open** goes to the
   church page. **Create a church** makes the church and its first team (replaces "Create a new Team").
4. **Joining:** "To join a church, open the invite link you were sent, or type its code." (`/join`)
5. **This device:** a link to the This device page (`/device`), which says what is kept here and how much room it takes.

### `/account/church/<id>` (Church page; replaces the church console and a team's own page)

The page is about **who is in the church and which teams they are on**, and nothing else (built: `church-page.ts` and the parts
it is made of). It is made to be used on a narrow phone (320px), a phone, and a tablet either way up: each part lays itself
out by its own width (a container query), so nothing runs off the side and every control is at least 44px.

- **Heading:** the church's name and the person's role, with the place and CCLI number under it. An admin has **Edit details**,
  which opens a dialog (it is not a common thing to do), and a quiet reminder while there is no CCLI number.
- **Teams:** a row for each, with how many people are on it and a dot of its colour if it has one. Admins add teams, and a
  team's **Edit** opens its dialog (`church-team-dialog.ts`): **rename** (`PUT /api/churches/<id>/teams/<team>/name`; each device
  takes the new name at its next check of the teams), the colour of its setlists, and **Archive** (after asking). Archived teams
  are in a collapsed group, restorable or deletable (after asking). There is no default control here: the default is on the
  Account page's cards.
- **Activity:** a row between Teams and People, for every member, that opens `/account/church/<id>/activity`: what changed in the church's library, newest first (`docs/LIBRARY_HISTORY.md`), with "N new since you last looked".
- **People:** one table of name, church role (Member, Worship leader, Admin) and the teams each is on. Narrow, it is a card for
  each person. An admin's **Edit** opens a dialog for the person's role and teams, with Remove from church (after asking), and
  **Invite someone** opens a dialog for the address, the role and **one or more teams**. The invitations that have not been
  accepted are rows of the table too, below the people, marked **Invited** with when they run out and the teams they are onto,
  each with **Cancel** (after asking: its link stops working). Only an admin sees them.
- **Leave this church.** The last admin cannot leave without appointing another.

There is nothing about the device on this page: a church's teams are all on every device, and what is stored here, and how to
export it, import it or take it off, is on the This device page (by Personal and by church, not by team).

### The home page

- No "Show on my home page": every team of every church you are in is there.
- **One list of every place's setlists** (`setlist-group.ts`), newest first, each tagged with its team (or the Personal space, or
  Shared with me) in that place's colour. The name is always text; the colour is the tag's one colour, never the only
  sign. Today's and future setlists come first, then the past **by month**: this month and the last are open, the earlier
  months are closed and load as the list is scrolled to its end. Setlists with no usable date come last.
- **Chips over the list** (`home-filter.ts`): All, then one for each team and the Personal space (the default first), and
  Shared with me when there is any. A chip narrows the list to that place; a second tap goes back to All. Going back to the
  page finds the chip and how many months were loaded as they were. Hidden with one place, with no tags.
- **A team's colour** is chosen by a **church admin**, on the church page, in the team's dialog (`church-team-dialog.ts`): **any
  colour**, from the browser's own colour picker (`<input type="color">`), set as it is let go, with the tag as it will look and
  "Use the default" to take the choice back. The palette (`TEAM_COLOURS` in `colour.ts`) is not offered to choose from: it is
  where a **new team's first colour** comes from. The Worker gives a team made in a church (and a church's first team) the
  palette's next colour that none of the church's teams has (`nextTeamColour`), so teams start apart; an admin may then choose
  one that is like another's, which does no harm, as the tag always says the team's name. It is `teams.colour` in the Cloudflare
  D1 database (`PUT /api/churches/<id>/teams/<team>/colour`, admins only, not for an archived team), the same on every
  device: the Worker's list of teams carries it, and each device keeps it as `Space.colour` in the local IndexedDB database at
  the next check of the teams. The tag's text is black or white, whichever reads on the colour (`readableOn`). The church teams
  made before there was a colour were given one by `0030_team_colour_backfill.sql` (numbered by when they were made, within
  their church, taking the palette in turn; one already chosen is kept), so they are the same colour on every device. The
  Personal space, and a Drive team not yet moved into a church, have none stored: each device takes the next colour of the
  palette in the order its spaces were made. A new setlist starts in the place chosen by the chip.

### The song library

Its filter bar is by **church** (and Personal), not by team: a church's songs are the church's, whichever of its teams they come
through. All on by default; what is left out is kept **on this device**.

### The default

The default says **which tab is shown first and leftmost** on the home page, **which team a song is imported to**, and **which
team a new setlist is created in**, each with a way to pick another where it is made. It is a choice of this device, made on the
team row of the church page and on the Personal card, as `{ library, team? }` (docs/DEVICE_LIBRARIES.md).

### Changes to a church are not made offline

Songs and setlists stay local-first. **Changes to a church, its teams, its people and its invites need the server** and are
refused when offline: the controls are disabled with one line saying so ("You need to be online to change the church"), not
queued. A change that could not be sent is never shown as made.

## What goes

Manage Users for church teams, a team's membership, licence and storage panels (done in #360 for the Drive ones), "Look for my
teams", "Make default" on a space card, the separate church console, and `/account/space/<id>` for a team (it goes to the
church page). The word **space** leaves the screens; **Personal Space** stays as a name.
Every team a person is on is on every device they use: there is no taking one off a device on purpose, so the list of teams "declined" on a device (`declineTeam` and its kin in `team-memberships.ts`) is gone too.

## PRs, in order, each its own branch

1. **The library's filter by church** (#382) and **the home page's tabs** (#383, since replaced by one list with chips), with "following" no longer read.
2. **The church page** at `/account/church/<id>` (built twice: from the church console's parts, with the offline rule and Leave; and
   then laid out around people, as above, in its own components). `/account/churches` is the list of churches and where
   to make one. A member can leave a church themselves (the Worker, a PR of its own). Then, each its own PR:
   - **An invitation to several teams** (built: one invitation holds its teams as a JSON document on its row, docs/SCHEMA_RULES.md,
     in `church_invites`, migration `0029`; docs/SPACES.md, "An invitation to several teams"). The invite dialog's team
     checklist makes one invitation and shows its one link. Pending invitations are listed in the people table and can be
     cancelled (`GET /api/churches/<id>/invites`, `DELETE /api/churches/<id>/invites/<invite>`, admins only).
   - **Data on the This device page** (`/device`; it was on About until 2026-12-23). Built: the section "Your data on this device" (`device-data.ts`, `device-data.ts` in the
     components): the browser's total for the site, the app's own files and the pads and media (counted apart, as the bulky part:
     the Cache Storage caches, the pads' being `padsets-cache-v1`), the databases together where the browser says (Chrome and
     Edge), and for Personal and each church how many songs the library holds (once), how many setlists (all its teams') and about
     how big that is, worked out from the text of its charts and its setlists because a browser reports no size for each local
     IndexedDB database. Each library has **Export** and **Import** (`library-export.ts`, `library-import.ts`), which are for a person's own
     Personal library and, for a church, for its **admins** only.
     - **A church's export is the whole church**, in the format of a space's export (a zip): every song and lead sheet, the setlists of
       all its teams (each saying which team it was of), and `church.json` (`church-data.ts`): the church's details, its teams with their
       colours and who is on each, and its **people with their roles and email addresses**. The people are the server's, which tells
       only an admin, so a church's export needs the network, and the page says to keep the file as carefully as the list itself.
       A Personal library's export is its songs and setlists.
     - **Import** reads the file first and says where it is from, what it holds and what it would do, and adds what the library lacks on a
       click: a chart it has is not added twice, a setlist whose id it has is left as it is, nothing is deleted. A church's setlists go to
       **the team of that name** in this church (matched without regard to case); a team the file has that the church lacks is
       **added**, with its colour, as an admin may (it needs the network, and nothing is imported if it cannot be added); a setlist of a
       team that is archived in the file, or of none, or from an export that holds no church, goes to the church's default team (the
       one this device chose on the Account page, else the church's first team on it). The library is read whole to see what it
       has, so a setlist of another team is never taken for a missing one and moved. The church's details are not changed.
     - **The people in the file** are not made members (a member is a sign-in account). After the import, those the church lacks (their
       address is not a member's, nor their id) are **listed**, each with the role they had and the teams they were on (that are teams
       here; else the default team), and an **Invite** button for each: nothing is emailed until it is pressed. It makes the same
       invitation as the church page's (`POST /api/churches/<id>/invites`), so it is emailed if it can be, else the link is shown to copy
       and pass on. If the church's own people could not be read (offline), none are listed and the page says so.
     - Not built, on purpose: *Remove from this device* (every team is on every device and syncs, so a copy removed would come back at
       the next check: it is no use).
3. **The Account page reshaped** (built: a card for each church with its teams, setlists, Sync and Open; no "Look for my teams"; the default on a team row and on the Personal card) as above: your churches as cards, no spaces list, no Make default (it moves to the team row
   and the Personal card), no Look for my teams. Old `/account/space/<team>` links go to the church page.
4. **The words:** "space" out of `src/text/en.ts` and the screens (the code's names go with step 3 of
   docs/DEVICE_LIBRARIES.md).

Between 3 and 4, and independent of them: the libraries flag turned on (docs/DEVICE_LIBRARIES.md), so that the screens run
on the libraries they describe.

## Decided (2026-11-29)

1. **Following** is dropped: a team is a tab, and the library filters by church.
2. **The filter's memory** is per device.
3. **Teams** are rows on the church page; there is no team page for now (a team is its members and its setlists).
4. **The default stays**, with the meaning above.
