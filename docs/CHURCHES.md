# Churches and teams

A **church** is one CCLI licence holder. It has one shared **library** of songs, a list of **people** with church-wide roles, and
one or more **teams**. A **team** is a name, the people on it, and its own setlists: it has no page and no library of its own.
Most churches have one team. A person can use Chordless without any church, in their Personal space.

This page is who may do what, the screens, what was decided and what is not built. Where each thing is stored is in
CENTRAL_STORAGE.md, what a space is on a device in SPACES.md, who controls a setlist in PERSONAL_LAYER.md. (It replaces
`CHURCH_UI.md` and `CHURCH_TEAM_DESIGN.md`, which are in the git history, with the migration of the first two Teams.)

## Roles

A role is for the whole church, not for a team (`church_members.role`; `src/js/spaces/team-roles.ts`). The code's names are older than
the app's:

| In the app | In the code | May |
|---|---|---|
| Team member | `reader` | read every team's setlists and the library; add pad sets; adapt what they see for themselves (PERSONAL_LAYER.md) |
| Worship leader | `writer` | also add songs and versions, change a song, and delete one version of several; make, change and delete the setlists of the teams they are on, and any they lead |
| Admin | `admin` | also change and delete any team's setlists; delete a whole song, and restore a song or an earlier chart; replace pads; manage people, teams, invitations and the church's details |

- "Team member" is the word everywhere in the app, never "church member" (user, 2026-12-25).
- **A worship leader may make an edited version the song's default**, as an admin may (the owner, 2026-12-26, in place of 2026-12-05, when it was to be an
  admin's alone). An edit of an import makes a version, and leaves the import as it was (CHART_EDITOR.md).
- `owner` is still in the type `TeamRole`, from before churches. A church has no owner, only admins.
- **There is always an admin.** The last one cannot leave, be removed or be demoted (`mutation` in `worker/src/church.ts`).
- The Worker checks the role when it writes, in the same SQL statement, so a person removed or demoted meanwhile is refused.
- `tests/church-rules-model.node.test.ts` holds these rules against random changes by four accounts.

**Being on a team.** Which teams a person is on is `followed_teams`: an admin sets it, and an invitation puts a person on the teams
it names. ("Follow" is an old word: people do not choose it for themselves.) It decides which teams' setlists are fetched to
their devices, and which setlists a worship leader may change. It does not limit what they may read: any member may open any
team's setlist from a link to it. An admin counts as being on every team.

## Making a church

`/account/churches` (`church-console.ts`). A name, country and city are required; the postcode and CCLI number are not, and only
the current values are kept. Making a church makes its library and its first team in one step, and the person is its first admin.

- **Without a CCLI number** nothing is blocked. An admin sees a quiet reminder on the church's page until there is one.
- **If another church has the number**, up to ten with it are named (name, city, country), with the advice to ask an admin there for an
  invitation. It never joins anyone or stops them carrying on: the number may be wrong.
- `churches.licences` is a JSON document for the licences a church holds, for the record and never enforced. Nothing fills it in:
  its form waits for research into what differs by country.

## Invites

An admin invites one address, with one role, onto one or more teams (`church_invites`). Chordless emails the link and shows it to
be sent another way too; the invitation is made whether or not the email goes. It works once, for a week.

- **The code** is 8 characters (`KXR7-M2QD`, `src/js/spaces/invite-code.ts`), in the link (`/join/<code>`) and typed at `/join`: on iOS a link
  opens in Safari, which shares nothing with the app on the Home Screen. Only its hash is kept, so a link cannot be shown again: make a
  new one. Looking codes up is rate limited.
- **Who may use it.** A team member's or worship leader's link works for whoever has it. An admin's works only for the address it
  was sent to.
- Joining puts the person on every team of the invitation that is still live. It never changes the role of someone already in the church.
- Emails are limited by address, by sender and in all (`worker/src/invite-email.ts`), as anyone who makes a church can point
  Chordless at any address.

## Leaving, and being removed

Access on the server stops at once. The church's teams leave each of the person's devices when it next checks its teams (`team-memberships.ts`:
at start, and after fifteen minutes away); a device that is offline cannot know until then. Their name stays on the setlists they led,
and they are no longer offered as a leader.

Decided, not built: a person who joins again is asked whether to send the overlays this device kept, as different devices may hold different ones.

## Teams

Only admins add, rename, colour, archive, restore and delete teams. **Archiving comes first**: it takes the team out of use and
keeps its setlists, for the church's history and for reporting to CCLI, and it can be restored. An archived team can then be
deleted for good, setlists included; the church's songs stay.

**A deleted song** leaves the library at once and stays, marked Deleted, in the setlists that have it. An admin can restore it at any time: its chart and
history are kept for ever (LIBRARY_HISTORY.md). A deleted *church* is different: see "Decided, and not built".

## The screens

- **Account** (`/account`): ACCOUNT.md. A card for each church, with its teams.
- **The church's page** (`/account/church/<id>`, `church-page.ts`) is about who is in the church and which teams they are on, and nothing
  else. Teams; a row to its activity (LIBRARY_HISTORY.md); its people, with invitations not yet accepted below them for admins; and Leave. Changes open in
  dialogs. Each part lays itself out by its own width (a container query), down to 320px, with controls of at least 44px.
- There is nothing about the device on it: what is stored here, export and import are on the This device page.

### Changes to a church are not made offline

Setlists are offline first. Changes to a church, its teams, people and invitations need the server, and are refused offline, not
queued: the controls are disabled, with a line that says why. A change that could not be sent is never shown as made.

### The home page

One list of every setlist from every place, each tagged with its team (or Personal, or Shared with me) in that place's colour. The name is
always there, so colour is never the only sign. What is coming is first, then the past by month: this month and the last are
open, and earlier ones load as the list is scrolled.

**Chips** over the list (`home-filter.ts`) narrow it to one place, the default first; a second tap goes back to all. With one place there
are no chips or tags. A new setlist starts in the place chosen.

**A team's colour** (`teams.colour`) is any colour an admin picks. A new team is given the next colour of the palette that its church does
not use (`nextTeamColour`, `src/js/spaces/colour.ts`), so teams start apart. Two alike do no harm. The tag's text is black or white, whichever reads
(`readableOn`). A Personal space's colour is chosen on its card, for this device.

### The library

It filters by church and Personal, not by team: a church's songs are the church's, whichever team they are reached through. What is left
out is remembered on this device.

### The default

One place on this device (`src/js/spaces/default-space.ts`) is first in the home page's chips, and is where a new setlist or an imported song goes unless
another is chosen at the time. It is a choice for the device, made on the Account page. With none chosen it is the first team, else the
Personal space.

### Data on the This device page

`/device` (`src/components/device-data.ts`, `src/js/app/device-data.ts`) says how much the browser holds, and for Personal and each church how many songs and setlists
and about how big (worked out from the text: a browser gives no size for one database).

- **Export** (`library-export.ts`): a Personal library is its songs and setlists. A church's is all of it, for **admins** only: songs, lead sheets,
  every team's setlists, the teams, and the people with their roles and addresses (`church.json`). The people come from the server, so it
  needs a connection, and the page says to look after the file.
- **Import** (`library-import.ts`) says first what it would do, then adds what is missing and deletes nothing. A church's setlists go to the team of the
  same name, which is added if there is none; those of an archived team, or no team, go to the default one. The church's details are
  not changed. **People are never added**: those the church lacks are listed, each with an Invite button.
- There is no "remove from this device": every team a person is on syncs, so it would come back.

## Decided, and not built

- **Deleting a church** (`churches.ended_at` is read everywhere and set by nothing). For 30 days nobody can use it, devices drop
  what they hold when they learn of it, and an admin can restore it. After that its content, people and history go. What stays is a
  register: name, country, city and current licence details.
- **Promoting a Personal space to a church**: CENTRAL_STORAGE.md, "Promote a personal space to a church".
- **A CCLI usage report** across a church's teams, archived ones too: the last 12 months, with a choice of dates.
- **Following the terms**: songs are never copied between churches or into another library, except by that promotion (CCLI.md).
- **An operator's console** for the whole service, apart from a church's own page.
