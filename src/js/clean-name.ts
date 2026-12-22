/** A person's name as kept by the Worker and submitted by the account forms. */
export function cleanName(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const name = value.replace(/\s+/g, ' ').trim()
  // In Unicode mode a supplementary character counts once. Reject leftover
  // controls and any lone surrogates that UTF-8 cannot represent.
  return /^[^\p{Cc}\p{Cs}]{1,100}$/u.test(name) ? name : undefined
}
