/**
 * What a leader's email says beside its songs ("Practice at 9, and keep it simple"), for the note on the whole setlist
 * (docs/EMAIL_IMPORT.md, "The note"). It is a guess for the person importing to trim, and it is held on the Worker meanwhile, so
 * it is only what the note could want: no songs, links, addresses or phone numbers, greeting, signature or earlier messages.
 */
import { LONGEST_SETLIST_NOTE } from '../setlist/setlist-note.ts'

/** Where what the leader wrote ends: a signature, a phone's line, or an earlier message */
const END =
  /^\s*(?:--\s*$|sent from my\b|get outlook for\b|sent with\b|-{2,}\s*(?:original|forwarded) message|_{8,}\s*$|(?:from|sent):\s*\S.*@|on\b.{5,200}\bwrote:\s*$|begin forwarded message)/i
const GREETING =
  /^(?:hi|hiya|hello|hey|dear|morning|afternoon|evening|good (?:morning|afternoon|evening))\b[^.!?:]{0,40}[,!.]?$/i
const SIGN_OFF =
  /^(?:(?:many |kind |best |warm |with |much )*(?:thanks|thank you|regards|wishes|blessings|love|cheers)|god bless|bless you|in christ|yours|every blessing|see you (?:then|there|soon|all)?.{0,20})\b.{0,30}$/i
/** What a program that sends setlists writes in every email (OnSong's) */
const STOCK = /^we['’]ve attached copies of your set as documents\b.*$/i
/** The most a sign-off has after it: a name, a role, a church */
const MOST_AFTER_SIGN_OFF = 4
/** Whether a line was broken by the email program (at 70-odd characters), not by the person, so that the next goes on from it */
const isWrapped = (line: string): boolean => {
  const { length } = line.trimEnd()
  return length >= 60 && length <= 80
}
/** What names a part of the list, and says nothing of the song above it */
const HEADING =
  /^(?:(?:first|second|third|main|opening|closing) )?(?:set|part|half|communion|response|offering|sermon|preach|talk|prayer|worship)(?: (?:\d+|one|two|three|songs?|set|time))*\s*:?$/i

const LINK = /<?\b(?:https?:\/\/|www\.)[^\s>)]+[>]?/gi
const ADDRESS = /<?(?:mailto:)?[^\s<>()@]+@[^\s<>()@]+\.[^\s<>()@.,;:!?]+>?/gi
// (starts with + or 0, so that a date or a time is not one)
const PHONE = /(?<![\w.:/-])(?:\+|\(?0)\d[\d\s()-]{7,}\d/g
const PICTURE = /\[(?:image|cid):[^\]]*\]/gi

const clean = (line: string): string =>
  line
    .replace(PICTURE, ' ')
    .replace(LINK, ' ')
    .replace(ADDRESS, ' ')
    .replace(PHONE, ' ')
    .replace(/[<([]\s*[>)\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .trim()

/** The lines without the sign-off they end in, if they do: it, and the name after it; or only the leader's name */
function withoutSignOff(lines: string[], leader: string): string[] {
  const last = lines.findLastIndex(line => line)
  const [first] = leader.trim().toLowerCase().split(/\s+/)
  const words = lines[last] ?? ''
  // ("Jenny x", or "J")
  const signed =
    /^\p{L}$/u.test(words) ||
    (Boolean(first) &&
      words.length <= 30 &&
      words.toLowerCase().split(/[^\p{L}'’-]+/u)[0] === first)
  for (let i = lines.length - 1, after = 0; i >= 0 && after <= MOST_AFTER_SIGN_OFF; i--) {
    if (!lines[i]) continue
    if (SIGN_OFF.test(lines[i])) return lines.slice(0, i)
    if (lines[i].length > 40) break
    after++
  }
  return signed ? lines.slice(0, last) : lines
}

/** Whether a line under a song says something of it: not a heading, thanks and a name, or an earlier message */
export function isOfSong(line: string): boolean {
  const words = line.trim()
  return (
    words !== '' &&
    !END.test(words) &&
    !SIGN_OFF.test(words) &&
    !HEADING.test(words) &&
    !words.startsWith('>')
  )
}

/** The lines under a song as its note: a line each, as written, without links and the rest that `clean` takes out */
export function noteOfLines(lines: string[]): string {
  let note = ''
  let goesOn = false
  for (const line of lines) {
    const words = clean(line)
    if (/[\p{L}\p{N}]/u.test(words)) note += `${note && (goesOn ? ' ' : '\n')}${words}`
    goesOn = isWrapped(line)
  }
  return note
}

/** `songLines` are the numbers of the lines that are the song list, `leader` who wrote it. '' when nothing is left */
export function noteFromText(text: string, songLines: ReadonlySet<number>, leader: string): string {
  const raw = text.split(/\r?\n/)
  const end = raw.findIndex((line, i) => !songLines.has(i) && END.test(line))
  const firstSong = Math.min(...songLines, raw.length)
  const kept: string[] = []
  let goesOn = false
  for (const [i, line] of raw.slice(0, end < 0 ? raw.length : end).entries()) {
    if (songLines.has(i) || /^\s*>/.test(line)) {
      goesOn = false
      // "The songs are:", which says nothing without them
      if (i === firstSong) {
        while (kept.at(-1) === '') kept.pop()
        if (kept.at(-1)?.endsWith(':')) kept.pop()
      }
      if (kept.at(-1)) kept.push('')
      continue
    }
    const words = clean(line).replace(STOCK, '')
    // (what is left of a line that was only a link, say)
    const said = /[\p{L}\p{N}]/u.test(words) ? words : ''
    if (goesOn && said && !/^[•*·-]\s/.test(said)) kept[kept.length - 1] += ` ${said}`
    else if (said || kept.at(-1)) kept.push(said)
    goesOn = Boolean(said) && isWrapped(line)
  }
  const lines = withoutSignOff(kept, leader)
  if (lines[0] && GREETING.test(lines[0])) lines.shift()
  const note = lines.join('\n').trim()
  if (note.length <= LONGEST_SETLIST_NOTE) return note
  return `${note.slice(0, LONGEST_SETLIST_NOTE - 1).replace(/\s+\S*$/, '')}…`
}
