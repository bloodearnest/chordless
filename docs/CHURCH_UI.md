# The church and teams screens, on the new storage

**Status (2026-11-29): a plan, for approval. Nothing here is built except what is marked "done".**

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

- No "Show on my home page": every team of every church you are in is listed.
- A **filter bar** over the setlists, as the library has one: **Personal** and one chip for each team, all on by default,
  remembered **on this device**. A shared device can show one team without changing anyone's account.

### The default

A person's choice of where new things go stays: the Personal library, or a team of a church (docs/DEVICE_LIBRARIES.md: "the
default stays"). It is made on the team row of the church page, and on the Personal card, and shown where a new setlist or
an import is made, with a way to pick another there. Where it is kept: this device, as `{ library, team? }`.

### Changes to a church are not made offline

Songs and setlists stay local-first. **Changes to a church, its teams, its people and its invites need the server** and are
refused when offline: the controls are disabled with one line saying so ("You need to be online to change the church"), not
queued. A change that could not be sent is never shown as made.

## What goes

Manage Users for church teams, a team's membership, licence and storage panels (done in #360 for the Drive ones), "Look for my
teams", "Make default" on a space card, the separate church console, and `/account/space/<id>` for a team (it goes to the
church page). The word **space** leaves the screens; **Personal Space** stays as a name.

## PRs, in order, each its own branch

1. **The home page's team filter bar,** and "following" no longer read (the field stays in the Cloudflare D1 database and
   the Worker's API until the D1 step). Small and independent, and what is missing now.
2. **The church page** at `/account/church/<id>` from the church console's parts, with the offline rule; `/account/churches`
   goes to it (or lists the churches if there are several).
3. **The Account page reshaped** as above: your churches as cards, no spaces list, no Make default (it moves to the team row
   and the Personal card), no Look for my teams. Old `/account/space/<team>` links go to the church page.
4. **The words:** "space" out of `src/text/en.ts` and the screens (the code's names go with step 3 of
   docs/DEVICE_LIBRARIES.md).

Between 3 and 4, and independent of them: the libraries flag turned on (docs/DEVICE_LIBRARIES.md), so that the screens run
on the libraries they describe.

## Decisions

1. **Following:** dropped completely (the plan above), or kept only to choose which filter chips start on, synced across
   devices?
2. **Filter memory:** per device (the plan), or per account?
3. **Teams** as rows on the church page only. A team page could come later for a CCLI report for one team.
4. **The default** stays, as the plan says (it was dropped in the first plan, and kept at your word since).
