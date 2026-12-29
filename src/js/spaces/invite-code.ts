/**
 * An invite's code, as a person can read it out and type it: 8 characters from an alphabet with no 0/O or 1/I, shown as
 * `KXR7-M2QD` (docs/CHURCHES.md, "Invites"). The same secret is in the link, `/join/KXR7M2QD`: a link opened in Safari
 * does not reach an app installed on the Home Screen (iOS keeps their storage apart), so the code is typed there.
 *
 * It is 40 bits, which is enough for what it is: used once, good for a week, looked up only through a limit on the
 * sender, and kept only as a hash. Invites made before it have a long code (128 bits, URL-safe text), which still works.
 */

/** 32 characters: A to Z without I and O, and 2 to 9 (so a byte's low five bits choose one with no bias) */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

/** How many characters a short code has */
export const SHORT_CODE_LENGTH = 8

const SHORT = new RegExp(`^[${ALPHABET}]{${SHORT_CODE_LENGTH}}$`)

/** What an older invite's code looks like: 128 random bits as URL-safe text */
const LONG = /^[A-Za-z0-9_-]{16,64}$/

/** A new short code */
export function newShortCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(SHORT_CODE_LENGTH))
  return Array.from(bytes, byte => ALPHABET[byte % ALPHABET.length]).join('')
}

/**
 * The code a person typed, or the one in a link, as the Worker keeps it: a short code is upper case with no spaces or
 * dashes (so `kxr7 m2qd` and `KXR7-M2QD` are the same), a long one is as it is (its case matters). Null if it is neither.
 * A short code is tried first: typed with dashes it can be long enough to look like a long one (`K--X--R-7--M2-QD`),
 * and a long code (22 random characters) is not 8 of the short alphabet once its dashes are taken out.
 */
export function normalizeInviteCode(text: string): string | null {
  const trimmed = text.trim()
  const short = trimmed.replace(/[\s-]+/g, '').toUpperCase()
  if (SHORT.test(short)) return short
  return LONG.test(trimmed) ? trimmed : null
}

/** A short code as shown: `KXR7-M2QD` (a long one is shown as it is) */
export function showInviteCode(code: string): string {
  return isShortInviteCode(code) ? `${code.slice(0, 4)}-${code.slice(4)}` : code
}

/** Whether this is a short code (an older invite has a long one) */
export function isShortInviteCode(code: string): boolean {
  return SHORT.test(code)
}
