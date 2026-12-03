/**
 * Accounts and the addresses they hold (migrations/0003_accounts.sql): a person's Chordless account holds the logins they sign
 * in with (a provider and its id for them: `identityKey`) and the addresses they are known by. A login is looked up to its
 * account; an address belongs to one account. (A team's people are a church's: church.ts.)
 */
import type { D1Db } from './d1.ts'
import { type Identity, SESSION_PROVIDER } from './identity.ts'

/** The live room of a space, which holds its sockets (team-room.ts): the part the state uses */
export interface LiveSockets {
  /** A device going live: the room's answer, a 101 with the socket */
  fetch(request: Request): Response | Promise<Response>
  /** Close the live sockets of this account (`provider:sub`), or all of them: the next connect is asked again */
  dropSockets(identity?: string): Promise<void>
}

/** The key for a new account: 128 random bits as hex, as the migration's backfill makes them */
function newAccountId(): string {
  return [...crypto.getRandomValues(new Uint8Array(16))]
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('')
}

/** The account that owns an address (docs/ACCOUNT.md: one account to an address), if any does */
export async function ownerOfAddress(db: D1Db, email: string): Promise<string | null> {
  const row = await db
    .prepare('SELECT account_id FROM account_emails WHERE email = ?')
    .bind(email.toLowerCase())
    .first<{ account_id: string }>()
  return row?.account_id ?? null
}

/**
 * Make an address the account's, unless another account has it already. Returns the account that has it:
 * the argument if the claim held (or it was theirs already), another if it was taken. The address must have
 * been vouched for (verified by its provider, or proved by a code).
 */
export async function claimAddress(
  db: D1Db,
  accountId: string,
  email: string,
  now: Date
): Promise<string> {
  const address = email.toLowerCase()
  await db
    .prepare(
      'INSERT OR IGNORE INTO account_emails (email, account_id, created_at) VALUES (?, ?, ?)'
    )
    .bind(address, accountId, now.toISOString())
    .run()
  return (await ownerOfAddress(db, address)) as string
}

/**
 * The account a login belongs to. With `create`, one is made (with the login) the first time a team
 * operation sees it (making a space, joining one), never by a bare request; the login's email and
 * `last_seen_at` are refreshed. Without it, null for a login nothing has made an account for. An
 * identity from a Chordless session already is the account (its `sub`): nothing to look up.
 *
 * With `claim` (the default: an `Identity`'s address is verified), the login's address is made the account's, and a
 * new login whose address another account owns joins that account instead of making one (the same mailbox is the
 * same person; an address belongs to one account).
 */
export async function accountOf(
  db: D1Db,
  identity: Identity,
  create: boolean,
  now: Date = new Date(),
  claim = true
): Promise<string | null> {
  if (identity.provider === SESSION_PROVIDER) return identity.sub
  const find = () =>
    db
      .prepare('SELECT account_id FROM account_identities WHERE provider = ? AND sub = ?')
      .bind(identity.provider, identity.sub)
      .first<{ account_id: string }>()
  const found = await find()
  const at = now.toISOString()
  const email = identity.email.toLowerCase()
  if (found) {
    if (create) {
      await db
        .prepare(
          'UPDATE account_identities SET email = ?, last_seen_at = ? WHERE provider = ? AND sub = ?'
        )
        .bind(email, at, identity.provider, identity.sub)
        .run()
      // (a changed address is added to the account unless another has it: nothing is merged here)
      if (claim) await claimAddress(db, found.account_id, email, now)
    }
    return found.account_id
  }
  if (!create) return null
  const insertLogin = (accountId: string) =>
    db
      .prepare(
        `INSERT OR IGNORE INTO account_identities (provider, sub, account_id, email, created_at, last_seen_at)
          VALUES (?, ?, ?, ?, ?, ?)`
      )
      .bind(identity.provider, identity.sub, accountId, email, at, at)
  const owner = claim ? await ownerOfAddress(db, email) : null
  if (owner) {
    await insertLogin(owner).run()
    return ((await find()) as { account_id: string }).account_id
  }
  const made = newAccountId()
  await db.batch([
    db.prepare('INSERT INTO accounts (account_id, created_at) VALUES (?, ?)').bind(made, at),
    insertLogin(made),
  ])
  const winner = ((await find()) as { account_id: string }).account_id
  // (two requests made the login's account at once: the one that lost leaves no orphan)
  if (winner !== made) {
    await db.prepare('DELETE FROM accounts WHERE account_id = ?').bind(made).run()
    return winner
  }
  if (!claim) return made
  // (the address is claimed after the account is made: if a login of another account got it first, in that
  // moment, this brand new account has nothing else yet, so its login moves to the account that has it)
  const holder = await claimAddress(db, made, email, now)
  if (holder === made) return made
  await db
    .prepare('UPDATE account_identities SET account_id = ? WHERE provider = ? AND sub = ?')
    .bind(holder, identity.provider, identity.sub)
    .run()
  await db.prepare('DELETE FROM accounts WHERE account_id = ?').bind(made).run()
  return holder
}
