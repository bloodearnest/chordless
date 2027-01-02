# Who leads a setlist

A setlist's leader is a **person**, not a name typed on it (`leaderId`), so one human is not "Tom", "Tom S." and "tom smith". Who the people
are depends on the space.

| | A church's team | A Personal space |
|---|---|---|
| The people | the church's members, who are accounts | a list kept with the space (the `people` store of the local IndexedDB database) |
| Who can lead | worship leaders and admins (`leaderEligible`) | anyone on the list |
| Who changes them | the person their own name (ACCOUNT.md), an admin their role (CHURCHES.md) | you |
| On the server | `setlists.leader_id`, an account | `setlists.leader_name`, words: the list itself stays on the device |

**A name in words** (`leaderName`) is a leader with no account: a visiting leader from an email import, or someone who led before the team moved to
Chordless. A setlist has `leaderId` or `leaderName`, never both. The details form offers the name as a choice of its own ("Visiting Vic (name only)"): choosing a person replaces it, "No leader" takes it off, and changing anything else leaves it. A share link carries the leader's name only.

## A church's people are only read

The Worker sends them with a team's setlists (`worker/src/team-setlists.ts`): every member, and any account that leads one of its setlists. A device never
writes them: the database refuses (`ChordlessDB.churchAdmin`), and anything waiting to be sent is dropped (`SpaceDataStore.tidyForChurch`). That also turns a
leader the server would refuse into a name in words, so a setlist edited offline can always sync. Each person sees their own address there and nobody
else's: an admin finds the others' on the church's page.

## A Personal space's people

`Person` is in `data-types.ts`, and what is done with them in `leaders.ts` (pure) and `people.ts`. A person has a name and any number of addresses.

- **A deleted or merged person stays**, marked `deleted` or `mergedInto`: otherwise another device's copy would bring them back, or a setlist would point at nobody.
- **A new person's id is a ULID, not made from their address**, which can be taken off one person and given to another. Two devices can so make the same person
  twice: `dedupePeople` joins people who share an address, choosing the same one everywhere.
- A setlist whose person is not found shows no leader. It does not fail.

### Which person is me

`getSpacePeople` works it out: the person chosen on this device (`chordless:me:<space>` in local storage), else the one with the signed-in address, else one of the
same name with no address, else a new one. If someone of that name has *other* addresses it does not guess: the form asks "Which of these is you?".

### People page

`people-list.ts` on the space's page (ACCOUNT.md), and `space-people.ts` for one person: rename, add and remove addresses, merge and delete.

- An address that another person has is refused, with the advice to merge the two.
- **Merging** gives the other person the addresses and the setlists. This is how a bad name from an import is put right.
- **Deleting** is only for someone who leads nothing and is not you.

## Matching a name or an address

For the email import (`resolveLeader`, `leaders.ts`), in order: the same address; the same name, ignoring case, accents and punctuation; then guesses
(`suggestPeople`: the same words in another order, a first name, or initials). The first two are used as they are. Guesses are shown for the person to settle, and in
a Personal space the address is then added to the one chosen, so that the next email matches. A church's device does not hold other people's addresses, so there the Worker is
asked who has it (`/api/v2/email-imports/<id>/leader`).

Copying a setlist to another space finds its leader there by address, then by name, and otherwise makes a person (`space-transfer.ts`). An id is never carried across.

## Not used

`Person.teamMember` was kept for linking a person to a member by something other than an address. Nothing reads it.
