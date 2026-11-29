# The church and teams screens, on the new storage

**Status (2026-11-29): the plan, with its four decisions made. Built so far: what is marked "done", and the library filter and home tabs in the PRs named below.**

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
5. **This device:** storage, as now.

### `/account/church/<id>` (Church page; replaces the church console and a team's own page)

- **Details and licence:** name, country, town, postcode, CCLI number. Admins edit; others read. A quiet reminder to admins
  while there is no CCLI number.
- **Teams:** rows. Admins add, rename and archive; archived teams are in a collapsed group, restorable or deletable. Each row
  has **Default for new setlists** (see below).
- **People:** one list with church roles (Member, Worship leader, Admin) and who is on which team (an admin puts people on
  teams: #353), and pending invites. **Invite someone:** email, role, team; Chordless emails it, and the link can be copied.
  This is the only way to invite.
- **Data:** export, and remove this church from this device.
- **Leave this church.** The last admin cannot leave without appointing another.

### The home page

- No "Show on my home page": every team of every church you are in is there.
- **Tabs, one for each team and the Personal space** (`home-tabs.ts`), the **default** leftmost and shown when the page is
  made afresh. Only the tab's setlists are listed; going back to the page finds the tab as it was. Hidden with one place.
  A new setlist starts in the tab in view.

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

## PRs, in order, each its own branch

1. **The library's filter by church** (#382) and **the home page's tabs** (#383), with "following" no longer read.
2. **The church page** at `/account/church/<id>` (built from the church console's parts, with the offline rule and Leave; the
   Drive adoption section is gone); `/account/churches` is now the list of churches and where to make one, until the Account
   page's cards replace it. A member can leave a church themselves (the Worker, a PR of its own). Not yet: pending invites
   (the Worker does not list them), and the church's Data (export, remove from this device).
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
