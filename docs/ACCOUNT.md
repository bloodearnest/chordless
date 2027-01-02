# Account

Who is signed in, the pages under `/account`, and what is held about a person. Churches, teams and invitations are in CHURCHES.md.

## The account

An account is a person, not an address (`accounts`). It has a name, the ways they sign in (`account_identities`: Google's id, or an address proved
with a code) and the addresses it owns (`account_emails`, **one account to an address**). The Account page shows the name, with Edit, and every address
(`account-card.ts`; `GET` and `PUT /api/v2/account`, `worker/src/account.ts`). The device keeps a copy to show offline (`account-info.ts`).

- **The name** is the same in every church. Google's is taken at a first Google sign-in and never replaces one the person gave. Someone
  signed in with none is asked once a visit (`name-prompt.ts`), but not on the join page, where they are in the middle of something.
- **Log out** ends the session on this device. The songs and setlists stay.
- **A device signed in as someone else.** A Personal space belongs to the account it was moved with. Signed in as another, the person
  chooses: start an empty one, or leave it and sign in as the first (`lost-library.ts`). Nothing of one account's is sent to another unasked.
- **One Personal space to an account.** Someone who signs in with songs on this device, to an account that has some already, is asked before the two are combined
  (`space-move.ts`): nothing on the server is removed, and songs that differ are kept as versions.

## Signing in

One form everywhere (`sign-in-form.ts`): an emailed code or link, or Continue with Google. Nobody needs to sign in to use a Personal space.

- **Google** is asked only who the person is (`openid email profile`), never for Drive or files.
- **An emailed code** (`worker/src/email-login.ts`): six digits and a link (`/sign-in/<id>`), which work once, for three days, for five tries. Five an hour go
  to an address. The answer is the same whether or not there is an account.
- **The two join up.** A proved address that is also the address of a Google login belongs to the same account: the same mailbox is the same
  person. An invitation's address never joins accounts, as it is not proof. **Connect Google account** adds Google to an account made by
  email (`POST /oauth/link`), and is refused if that Google login has an account already.
- **The session** is an `HttpOnly`, `SameSite=Strict` cookie (`worker/src/session-cookie.ts`) that lasts 400 days from its last use, the longest a browser keeps one.
  The server keeps a hash of its secret (`session-tokens.ts`). The secret is **not** replaced when used: it once was, and a device that
  lost the answer was signed out.
- **On iOS and on a Mac**, an installed app shares nothing with Safari, so it needs its own sign-in.

## The page

`/account` (`account-page.ts`; `/storage` still opens it). The account's card, then the Personal space (`space-card.ts`: how much it holds, when
it last synced, Sync, its colour, whether it is the default), then a card for each church (`church-card.ts`), with ways to make or join one.
Signed out, everything that works without an account still does.

**Manage Data** opens a dialog (`space-manager.ts`): export and import, and for a church's team **Reset from Chordless**, which fetches it afresh after asking.
There is no "clear everything on this device".

## The space page

`/account/space/<id>` (`space-page.ts`), from **Manage Users** on the Personal card: the people who lead its setlists (IDENTITIES.md). For a team it
links to the church's page, where its people are. The id is this device's own, so the link works only here.

## Deleting an account

**Not built**: the privacy page promises it on request, and it is done by hand, after `just db-backup`. Deleting the row in `accounts` takes with it
(`ON DELETE CASCADE`) their logins, addresses, sessions, church memberships, teams they are on, overlays, share links they made, and their
Personal library and setlists. In the history their name becomes "a former member". The rest needs doing first:

| Where | What to do |
|---|---|
| `church_members` | if they are a church's **last admin**, someone else must be made one first |
| `setlists.leader_id` | the database **refuses** the deletion while they lead a church's setlist (`RESTRICT`): set it to NULL, with their name in `leader_name` |
| `setlists.created_by` | an address or id of who made a church's setlist: clear it |
| `teams.owner_email` | the address of who made a team: replace it |
| `church_invites` | delete those to their address (`email`) or made by them (`created_by`, an address) |
| `activity.summary` | holds an invited address for 30 days, then the daily run removes it |
| `email_imports`, `login_codes` | delete by address, or leave: a week, and three days |
| the `chordless-songs` bucket | their library's objects (`library/<library id>/…`): deleting the row does not delete them |

Decided for when it is built: a button that asks for the address typed, offers an export, and refuses for a church's last admin; 30 days in which it can
be undone. A test that every table with an address or an account is on this list would keep it true.

## Pad sets and the media player

Their settings (`media-player-settings.ts`) are a dialog over the page being shown, so that a setlist is not left to change them. The menu opens it, always,
so that the player can be found and turned on, and so does the player's own settings button. `/media` (`media-page.ts`) is the same settings as a page, for
an address typed or kept. Everything about the player is there and nothing in Preferences: the switch, then the settings (pads, metronome, stereo split) and
the pad sets, with uploading one. Pads are off the Account page
because they are the biggest thing on a device and only matter with the player.

A pad set belongs to a library (`libraries.pad_sets`), so a church's teams share them and a person's own are in their Personal library. **Any member may add
one; only an admin replaces or removes one** (`worker/src/team-pads.ts`), so nobody wipes the church's pads by mistake. How they are stored: STORAGE_API.md.
