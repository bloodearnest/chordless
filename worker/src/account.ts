/**
 * The signed-in person's own account (docs/ACCOUNT.md, "The account"): the name they gave, and every address they sign in
 * with. `GET /api/v2/account` says them; `PUT /api/v2/account {name}` sets the name. Both need a Chordless session.
 */
import type { Env } from './env.ts'
import { query, sql } from './sql.ts'

export interface AccountInfo {
  /** The name they gave, or Google gave when they first signed in with it; null if they have none yet */
  name: string | null
  /** Every address they sign in with, with how: `google` (the address of their Google account) or `email` (an emailed code) */
  emails: { email: string; provider: string }[]
  /** The address of the Google account joined to this account, if one is: what syncs their Personal space */
  googleEmail: string | null
}

/** What this account holds about its person */
export async function accountInfo(env: Env, accountId: string): Promise<AccountInfo> {
  const db = env.DB as NonNullable<Env['DB']>
  const account = await query(
    db,
    sql`SELECT name FROM accounts WHERE account_id = ${accountId}`
  ).first<{ name: string | null }>()
  // (the addresses the account owns; and a login's own, if another account has its address, so it still shows)
  const { results: owned } = await query(
    db,
    sql`SELECT email FROM account_emails WHERE account_id = ${accountId} ORDER BY created_at, email`
  ).all<{ email: string }>()
  const { results: logins } = await query(
    db,
    sql`SELECT provider, email
      FROM account_identities
      WHERE account_id = ${accountId}
      ORDER BY created_at, provider`
  ).all<{ provider: string; email: string }>()
  const googleEmail = logins.find(row => row.provider === 'google')?.email || null
  const addresses = [
    ...new Set([...owned.map(row => row.email), ...logins.map(row => row.email)]),
  ].filter(Boolean)
  return {
    name: account?.name ?? null,
    emails: addresses.map(email => ({
      email,
      provider: email === googleEmail ? 'google' : 'email',
    })),
    googleEmail,
  }
}
