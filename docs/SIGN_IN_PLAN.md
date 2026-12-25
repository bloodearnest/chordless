# Signing in with ChurchSuite and others, and teams from ChurchSuite

**Status (2026-12-25): a plan. Nothing is built, and the tables below are proposals: they are drawn and approved
(`docs/SCHEMA_RULES.md`) before any code depends on them.** It starts with one check in ChurchSuite ("Before building").

## What it is for

1. **ChurchSuite says who is on a team.** A church that keeps its worship team in ChurchSuite Rotas should not have to
   keep the same list again in Chordless.
2. **Young people who use a parent's email address get an account of their own.** Today an address belongs to one account
   (`account_emails`), so a teenager who signs in with a code sent to a parent's address is signed in as the parent.
3. **Room for other common sign-ins**, joined to the account a person already has where that is safe. Apple is the likely
   next one, but is put off for now (see "Later").
4. **A setlist shows who is playing**, from the ChurchSuite rota for that date, and its leader can send it to them.

Not in this plan: importing plans from Planning Center, writing anything back to ChurchSuite.

## The main decisions

- **People are matched by ChurchSuite's record number, never by email.** ChurchSuite gives each contact and each child a
  number, and reports it both at sign-in and in its lists of ministry members.
- **An address counts only when it is proved.** The one ChurchSuite reports is not, and is never used to say who someone is.
- **A ChurchSuite sign-in has a made-up address of ours**, `<ChurchSuite login id>@churchsuite.chordless.app`, which is never
  mailed. Where to send things is a separate **contact email**.
- **ChurchSuite adds people and removes them again**, by a check each night. It only ever removes people it added, and never
  an admin.
- **Roles stay in Chordless.** Someone who joins through ChurchSuite is a Member (`reader`); an admin promotes them.
- **Invites, emailed codes and Google carry on as they are.** A church that does not connect ChurchSuite sees no change.
- **Designed for several church apps, built for one.** Records say which app they came from, so Planning Center would be
  another connector. It waits for a church that uses it and can test it.

## Before building: one check in ChurchSuite

**Can a parent and a teenager each have a My ChurchSuite login on the same address?** The musicians have logins already, and
use them to give their unavailability, so ask a teenager on a parent's address whether they log in themselves, and with which
address. (A parent can give it for them, which would not answer it.) If nobody does, try it with one family who agree to it: a
child needs a date of birth and must be over the church's "age of consent" setting.

Known (2026-12-25): worship is one ministry in Rotas, and each band is a team inside it.

**Goal 2 depends on this check**, since a teenager on a parent's address signs in with ChurchSuite and no other way. If
ChurchSuite refuses, they need an address of their own, or a plus-address (`parent+sam@gmail.com`), which Chordless already
treats as a different person. The fallback to design then is an emailed code to the shared address followed by "Who is signing
in?". The other goals stand either way.

## Addresses

| Sign-in | Joins an existing account by email? |
|---|---|
| Emailed code | Yes, as today: the code proves the address |
| Google | Yes, as today, when Google says the address is verified |
| Apple | Yes, when Apple says it is verified. With Hide My Email the address is a made-up one, so nothing matches |
| Microsoft | Only when Microsoft marks the address's domain as verified. It warns against trusting it otherwise |
| ChurchSuite | **Never.** It reports addresses as unverified, and families share them |

Where a sign-in cannot join by itself, the person signs in the way they already do and chooses **Connect** on the Account
page. That is how **Connect Google account** (`POST /oauth/link`) works today, including its refusal of a login another account has.

### The address of a ChurchSuite sign-in

The Worker expects every session and login to have an address (`sessions.email` and `account_identities.email` are
`NOT NULL`). Putting the parent's address there for a teenager would do harm in two places:

- **Admin invites.** `joinChurch` (`church.ts`) accepts an admin invite when its address is the session's. A teenager
  whose session carried the parent's address could accept the parent's invite.
- **Library summary emails**, which only a church's admins can ask for. `activity-digest.ts` sends to the newest address in
  `account_identities`, proved or not, so an admin who signs in with ChurchSuite would have theirs sent to an unproved one.

So the Worker makes one: `<ChurchSuite login id>@churchsuite.chordless.app`. It fills the columns, so neither table is rebuilt
and a Worker rolled back to an earlier version still works. It is a label: the login is found by provider and login id, as a
Google one is. The login id (`sub`) is used rather than the record number, because contacts and children are numbered
separately, each church has its own numbers, and a child's changes when they become a contact.

Its rules:

- **Never proved, never mailed.** It does not go in `account_emails`, and once summaries are sent only to addresses in there
  (step 1), nothing sends to it. The subdomain receives no mail.
- **Cannot be typed in.** Emailed codes, invites and contact emails refuse any address at `churchsuite.chordless.app`.
- **Never shown.** Where a page falls back to an address for want of a name (`team-setlists.ts`), it uses the name from
  ChurchSuite. The Account page says "Signed in with ChurchSuite".
- **Not enough to own a church.** Creating a church or team keeps the owner's address (`teams.owner_email`), so it asks for a
  proved one first, with an emailed code there and then. An admin invite needs a proved one, as now.

### Contact email

Where Chordless sends things for a person, if not to their own proved address. For a teenager it is usually a parent's.

- It is only for sending. It never signs anyone in, joins accounts or accepts an invite.
- Several people can have the same one. An email says who it is for ("For Sam"), and people sharing an address get one email
  between them.
- It is used only once confirmed, by a link sent to it, so that the parent has agreed and a mistyped address does not send
  a child's rota to a stranger. The email says how to stop it.
- The address ChurchSuite reports may be offered to fill the box in, and is not kept unless the person chooses it.
- Anyone can set one: there is no separate kind of account for young people.

## Signing in with ChurchSuite

ChurchSuite is a standard OpenID Connect provider with one set of addresses for every church (`login.churchsuite.com`).
The Worker already has the libraries for this (`oauth4webapi`, `jose`). The app asks for `openid profile email
resource_id`: who the person is and their record number, and no access to the address book.

1. The church's admin shares a sign-in link for the church. The sign-in page shows **Continue with ChurchSuite** on that
   link, and afterwards on a device that has used it. Nobody else sees the button.
2. The page goes to ChurchSuite and comes back to a page of the app with a code, which it posts to the Worker. Posting it
   from the page matters: the session cookie is `SameSite=Strict`, so it would not come with the redirect itself, and
   **Connect** needs it. `state` and PKCE are both checked.
3. The Worker exchanges the code and checks the ID token (signature, issuer, expiry, and that it was made for *this
   church's* app), then reads the record number.
4. A login seen before opens its account. A new one:
   - **a child's record:** makes a new account, with no offer to join another. A code sent to the parent's address would
     otherwise put the teenager in the parent's account.
   - **an adult's record:** asks "Do you already use Chordless?" before making one. "Yes" leads to their usual sign-in and
     then connects ChurchSuite.
5. If the person is in a ministry matched to a team, they join the church and that team. If not, they are told so, and that
   an admin can add them. They still have their account and Personal library.

Someone with no proved address can add one later on the Account page, with a code, and then has another way to sign in.

## Connecting a church

An admin does this once, on the church page, online only like the rest of church administration. ChurchSuite needs two
sets of credentials, because a member's sign-in cannot read rotas:

| For | Made in ChurchSuite as | Can do |
|---|---|---|
| Sign-in | An OAuth App for My ChurchSuite members, with our redirect address | Say who someone is |
| Team lists | A dedicated user with API access and as few permissions as possible | Read Rotas (`rotas.read`) |

The page walks through both, tests them, and then lists ChurchSuite's ministries and their teams so that each can be
matched to a Chordless team. Team lists are optional: a church may want only the sign-in.

Secrets are encrypted before they are stored in the Cloudflare D1 database, with a key of their own kept as a Worker
secret, and are never sent back to a page. The addresses the Worker calls are fixed in the code, never typed by an admin.

## Keeping teams up to date

The Worker checks at each ChurchSuite sign-in, in the nightly job that already runs (03:17 UTC), and when an admin presses
**Check now**. For each person who has signed in with ChurchSuite:

- **Newly in a matched ministry:** put on the team, and recorded in the church's activity.
- **No longer in it:** taken off the team, once two nightly checks in a row have found them gone (see "Removing people").
- **Back in it later:** put on the team again.
- **Taken off a team by an admin in Chordless:** not put back. The record keeps which teams ChurchSuite put them on.
- **Put on a team by invite or by hand:** never touched.

If ChurchSuite cannot be reached, refuses, or no longer has a matched ministry, nothing changes and an admin sees when the
last good check was. Signing in and everything offline carry on as normal.

### Removing people

Being taken off a team does not by itself end someone's access: membership of the church is what opens its library. So when
a removal leaves someone on no team, and it was ChurchSuite that brought them into the church, they are removed from the church
as well. Their account and Personal library stay, and they rejoin at the next check if they return to the ministry.

What keeps a mistake in ChurchSuite from emptying a team before a service:

- **A night's warning.** The first check that misses someone marks them on the church page: "Not in Worship in ChurchSuite:
  will be removed tonight", with **Keep** and **Remove now**. The next one removes them. Keep makes it a place given by hand,
  which ChurchSuite no longer decides.
- **A limit.** If a check would take three or more people, and over a quarter of those ChurchSuite put there, off one team,
  it takes off none and asks an admin to confirm. A ministry that had people and now has none is never
  acted on without an admin, however few they were.
- **Admins are never removed by it**, only pointed out, so a church cannot lose its last admin.
- **It is written down.** Each removal is in the church's activity as made by ChurchSuite, and an admin can put the person
  back in one step.

**Check now** shows what it would add and remove, and does it when the admin confirms, without waiting for a second night.

Someone in the ministry who has never signed in is not stored. An admin can see who they are on the church page, read from
ChurchSuite at that moment.

## Who is playing

ChurchSuite gives the rotas, their dates, and who is serving on each date with their roles and, if the rota uses
accept/decline, their answer. `rotas.read` covers all of it. The church's bands are teams inside
one ministry, so the ministry is matched to one Chordless team, and the rota says who is on for a date.

- **Matching:** by the setlist's date, among the rotas of the ministry its team is matched to; by time as well if there are
  two that day. If it is still not clear, the leader picks, and the choice is kept.
- **On the setlist:** each person's name and role ("Sam, bass"), and who has declined. A draft rota is ignored. It is read
  only: swaps are made in ChurchSuite.
- **The band's name:** a rota date lists people and not a band, but each member of the ministry has their team. If more than
  half of those on for the date are in one band, the setlist shows its name, and marks the others as standing in. If not,
  it shows the people only.
- **On the home page:** the setlists you are playing on are marked.
- **Fresh and offline:** the Worker reads coming dates in the nightly job and when a setlist is opened online, and the device
  keeps the last it was given. It is kept beside the setlist, not in it, so a rota change is never a clash with an edit.
- **Who sees it:** the people of that team, signed in. It is **not** in a share link, which anyone holding it can open.

## Send to team

The leader presses **Send to team** on a setlist, sees who will get it and who will not, may add a note, and confirms. The
email has the songs, their keys, the note and a link. Nothing is ever sent without someone pressing the button.

Chordless sends it itself (decided 2026-12-25). The church uses ChurchSuite for scheduling and not to write to its bands, and
ChurchSuite's API has no way to send a message, so a message to paste into ChurchSuite was considered and is not wanted.

| Who is playing | How they get it |
|---|---|
| Has a confirmed contact email | Email there |
| Has only a proved address | Email there |
| Has an account but neither | Sees it in the app; listed for the leader as not emailed |
| Has not joined Chordless | Listed by name, so that the leader can send the link another way, as the Share dialog does now |

ChurchSuite's rota has no addresses. Its address book does, but permission to read that brings dates of birth and home
addresses, and the children's module medical notes, so we do not ask for either. Sending needs a limit of its own by
church, as sign-in codes and invites have. Phone notifications would suit the teenagers best and are a later piece of work.

## Proposed data (Cloudflare D1 database)

The local IndexedDB database changes only for who is playing, which a device keeps for use offline.

**`church_connections`** (new), one for each church and app:

| Column | |
|---|---|
| `connection_id` | ULID, primary key |
| `church_id` | → `churches`, `CASCADE`; unique with `provider` |
| `provider` | `churchsuite`; checked in the Worker, not by a `CHECK`, as the set will grow |
| `sign_in_client_id`, `sign_in_secret` | The secret encrypted; both NULL if not set up |
| `api_client_id`, `api_secret` | The same, for team lists |
| `teams` | JSON: which ministry or team matches which Chordless team. Read whole, so a document, as `church_invites.teams` is |
| `checked_at`, `failed_at` | The last good check and the last failure; NULL until there is one |
| `created_at` | |

**`church_connection_people`** (new), only people who have signed in with ChurchSuite:

| Column | |
|---|---|
| `connection_id`, `person_key` | Primary key. `person_key` is `contact:<id>` or `child:<id>`: the numbers are ChurchSuite's own, for that church |
| `account_id` | → `accounts`, `CASCADE`, indexed. One account can have two keys: a child becomes a contact on growing up |
| `placed_on` | JSON: the teams this connection put them on, and for each when a check first found them gone, if one has |
| `added_to_church` | 1 if this connection made them a member of the church, else 0: only then may it end that membership |
| `created_at` | |

**`accounts`** gains `contact_email` (lower case, or NULL) and `contact_confirmed_at` (NULL until it is confirmed). Neither is
unique or used to find an account.

**Who is playing** needs a place for each setlist's rota date and the last list read for it: one row for each setlist, the
list a JSON document. It is drawn with step 6.

All of this only adds, so an earlier Worker carries on against it.

The TODO asks whether `account_identities` and `account_emails` should become one table "when the auth tables are next
touched". **Recommendation: keep them apart.** A login and a proved address are now plainly different things.

## Joining two accounts

More ways to sign in means more people with two accounts by accident, and Apple's Hide My Email would add to them; today two
accounts cannot be joined. **These are both me** on the Account page would do it: the person proves both, by signing in to
the second while signed in to the first, sees what will happen, and confirms.

| What | Afterwards |
|---|---|
| Logins and addresses | All on the kept account |
| Churches and teams | Both sets. In the same church, the higher role and the earlier joining date |
| ChurchSuite record | Moves to the kept account |
| Setlists they lead, share links, activity | Point at the kept account |
| Personal library and setlists | One library: see below |
| Preferences and personal notes on charts | The kept account's win; the other's fill the gaps |
| Sessions of the other account | Ended, so those devices sign in again |

An account can have only one personal library. Usually one of the two is empty and there is nothing to decide. When both
have songs, the second's are added to the first, and songs that differ are kept as versions, as happens when a device's
Personal space is combined with an account's (`docs/ACCOUNT.md`, `space-move.ts`). It runs as
one D1 batch, so it happens wholly or not at all, and a device's unsent changes must be sent first. It cannot be undone,
so it says so before it starts.

Showing **"You used Google last time"** on the sign-in page, remembered on the device, prevents many of these. It is small
and could go in at any time.

## Later: Apple and Microsoft

- **Apple** is put off (decided 2026-12-25): it needs a paid Apple Developer membership, which is not worth it for a
  sign-in button alone. The time for it is when the limits of a web app on iPhones and iPads lead to an App Store app: the
  same membership covers both, and Apple's review rules (guideline 4.8, to be read again then) ask an app that offers
  Google sign-in to offer a more private one too. It also needs a signing key, from which the Worker makes the client
  secret and has to keep renewing it. Email to a Hide My Email address arrives only if our sending domain is registered with Apple.
  It must be tried in an app installed on the iPhone Home Screen, where sign-in windows behave differently.
- **Microsoft** waits until a church asks. Its accounts are identified by tenant and object id, never by email.
- **Facebook** is not planned. Every button added makes "which one did I use?" harder, and an emailed code already works
  for anyone with an address.

## Privacy

- We keep a record number, a name, and which teams ChurchSuite put someone on. We do not keep dates of birth, parents,
  phone numbers, or (unless the person chooses it as their contact email) the address ChurchSuite reports.
- Who is playing, and when, is kept for coming dates and deleted soon after the service.
- Some of these people are children. The church's data protection lead should agree before it is switched on, and the
  privacy copy is updated in the same pull request as the sign-in.
- Disconnecting deletes the credentials and the records of who matched whom. People keep their accounts and teams, as places
  given by hand. Anyone whose only sign-in is ChurchSuite would be locked out, so the page counts them first and asks them
  to add another way.
- Telemetry records the provider and the outcome, never a name, record number, address or ministry.

## Order of work

Each step is a pull request of its own, and useful or harmless without the next.

1. **Send summary emails only to proved addresses.** Independent of everything else.
2. **Connect a church:** `church_connections`, the admin's pages, the test of the credentials. *Schema approval first.*
3. **Sign in with ChurchSuite,** with its made-up address, and Connect on the Account page, for our church only.
4. **Teams from ChurchSuite:** matching, joining at sign-in, the nightly check. It only marks who it would remove.
5. **Contact email,** and its confirmation. *Schema approval first.*
6. **Who is playing.** *Schema approval first.*
7. **Send to team.**
8. **Remove people who have left,** once step 4 has been seen to be right for a few weeks.
9. **Join two accounts,** and "You used Google last time".

Apple is not in this list: see "Later".

Steps 2 to 4 and 6 to 8 stay out of sight until a church is connected. The tests use a fake ChurchSuite, as
`fake-auth-worker.ts` does for Google, and must cover a parent and child with one address, an admin invite to that address,
a token made for another church's app, an empty or failed member list, the limit on removals, and that nobody added by hand
or by invite is removed. Dev and prod each need their own redirect address in ChurchSuite (`docs/ENVIRONMENTS.md`). Before
step 3 is called done, a family with a shared address tries it for real.

## Decisions made (2026-12-25)

1. Everyone from a matched ministry joins as a Member; an admin promotes leaders.
2. People who leave a ministry are removed by the nightly check, with the safeguards above.
3. When two accounts that both have songs are joined, so are their libraries.
4. Apple is put off.
5. A ChurchSuite sign-in has an address made from its login id, at `churchsuite.chordless.app`, and a separate contact email
   is where things are sent.
6. Send to team is sent by Chordless, not through ChurchSuite, which is used for scheduling only.

Still to come: the check in ChurchSuite, and approval of each schema when it is drawn.

## What is known, and what is not

Checked on 2026-12-25:

- [ChurchSuite's OpenID configuration](https://login.churchsuite.com/.well-known/openid-configuration): the endpoints,
  the scopes, PKCE, and the `contact_id`, `child_id` and `email_verified` claims.
- [ChurchSuite's API spec](https://github.com/ChurchSuite/churchsuite-api): `rotas.read`, and that a ministry member is "a
  contact or child". Rota dates and servings (since 2026-11-20), with roles and accept/decline, and no way to send a message.
- [Planning Center's OpenID configuration](https://api.planningcenteronline.com/.well-known/openid-configuration): sign-in,
  the person's organisation, and a `services` scope.

From other people's code, not tried by us:

- That members and API access need separate apps, that a member's token cannot read the API, and that addresses come back
  unverified ([prayer-room-api #9](https://github.com/thec3uk/prayer-room-api/pull/9), which says it was tried against the
  live service).
- That any My ChurchSuite member, children included, has been able to sign in this way since August 2026
  ([destinychurch #203](https://github.com/SquareMediaGroup/destinychurch/pull/203), which says it was not).

Not known:

- Whether two people can have logins on one address (the check above).
- Whether an app made in one church's ChurchSuite works for another's. The plan assumes not, and has each church make its
  own. ChurchSuite also advertises client ID metadata documents, which might remove that step.
- Whether a rota date's time is in UTC or the church's own time: check it against a summer date.
- Whether the login id stays the same when a child becomes a contact. If not, they connect again.
- Whether the redirect comes back properly to an app installed on an iPhone's Home Screen. Try this early in step 3.
- ChurchSuite's own help pages refuse automated reading, so an admin should check the setup steps against them.
