/**
 * Who an email to the import address is from, when that can be trusted. Cloudflare Email Routing checks SPF,
 * DKIM and DMARC before the Worker runs, and puts its results first in the message as an `Authentication-Results`
 * field from `mx.cloudflare.net`. Only that first field is read (a sender can write fields of their own further down;
 * `headers.get` joins them all, so it is not used), and only a DMARC pass counts: SPF or DKIM alone can pass for
 * some other domain than the one in From:, and DMARC is what says the two agree. Cloudflare's reply() needs a DMARC
 * pass too, so an email without one could not be answered anyway.
 */

/** Cloudflare's authserv-id: its results, not anyone else's */
const CLOUDFLARE = 'mx.cloudflare.net'

/** The header fields of a raw message, in order, each unfolded onto one line */
export function headerFields(raw: ArrayBuffer | Uint8Array): { name: string; value: string }[] {
  const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw)
  // (the header ends at the first empty line; a megabyte is far more than any header)
  const text = new TextDecoder().decode(bytes.subarray(0, 1024 * 1024))
  const end = text.search(/\r?\n\r?\n/)
  const head = (end === -1 ? text : text.slice(0, end)).replace(/\r?\n[ \t]+/g, ' ')
  const fields: { name: string; value: string }[] = []
  for (const line of head.split(/\r?\n/)) {
    const colon = line.indexOf(':')
    if (colon < 1) continue
    fields.push({
      name: line.slice(0, colon).trim().toLowerCase(),
      value: line.slice(colon + 1).trim(),
    })
  }
  return fields
}

/** Comments in a header value, `(like this)`, which say nothing a check may rely on */
const withoutComments = (value: string): string => {
  let out = ''
  let depth = 0
  for (const char of value) {
    if (char === '(') depth++
    else if (char === ')' && depth > 0) depth--
    else if (depth === 0) out += char
  }
  return out
}

/** Does Cloudflare's own result say this email passed DMARC? */
export function dmarcPassed(fields: { name: string; value: string }[]): boolean {
  const first = fields.find(field => field.name === 'authentication-results')
  if (!first) return false
  // authserv-id [version]; method=result [property=value ...]; ...
  const [id, ...results] = withoutComments(first.value).split(';')
  // (the id compared as text, not as a pattern: a dot in a pattern matches any character)
  if ((id as string).trim().toLowerCase().split(/\s+/, 1)[0] !== CLOUDFLARE) return false
  return results.some(result => /^\s*dmarc\s*=\s*pass(\s|$)/i.test(result))
}

/** The address in a From: field ("Ann <ann@example.com>" or "ann@example.com"), lower case */
export function addressOf(from: string): string | null {
  const plain = withoutComments(from)
  const address = (
    /<([^<>\s]+@[^<>\s]+)>/.exec(plain)?.[1] ?? /[^\s<>,;"]+@[^\s<>,;"]+/.exec(plain)?.[0]
  )
    ?.trim()
    .toLowerCase()
  return address || null
}

/**
 * The address the email is from, if Cloudflare says it passed DMARC (so its domain vouches for From:), or null.
 * This is whoever forwarded it, not the leader of the setlist inside.
 */
export function trustedSender(raw: ArrayBuffer | Uint8Array): string | null {
  const fields = headerFields(raw)
  if (!dmarcPassed(fields)) return null
  const from = fields.filter(field => field.name === 'from')
  // (an email with two From: fields is not one to trust)
  return from.length === 1 && from[0] ? addressOf(from[0].value) : null
}
