/**
 * What an older app left out is put back (docs/FORWARD_COMPATIBILITY.md, "What the Worker puts back"). An app from before a field drops it when
 * it sends a record back, and cannot know that it did. Each request says what its app knows (`dataVersionOf`): a field newer than that, which
 * the record has and what was sent lacks, was not taken out by anyone. One that the sender knows of and lacks was.
 */
import { ADDED_IN } from '../../src/js/sync/data-version.ts'
import { isRecord } from './http.ts'
import { annotateRequest } from './trace.ts'

/** The thing in a list that is the same as `item`: a song of a setlist, an annotation */
function sameIn(list: unknown[], item: unknown): unknown {
  if (!isRecord(item)) return undefined
  const name = typeof item.songId === 'string' ? 'songId' : 'id'
  return typeof item[name] === 'string'
    ? list.find(each => isRecord(each) && each[name] === item[name])
    : undefined
}

function fill(stored: unknown, sent: unknown, [name, ...rest]: string[]): unknown {
  if (name === '*' && Array.isArray(stored) && Array.isArray(sent)) {
    const filled = sent.map(item => fill(sameIn(stored, item), item, rest))
    return filled.some((item, i) => item !== sent[i]) ? filled : sent
  }
  if (!isRecord(stored) || !isRecord(sent)) return sent
  const names = name === '*' ? Object.keys(sent) : [name as string]
  let filled = sent
  for (const each of names) {
    if (!Object.hasOwn(stored, each)) continue
    if (!Object.hasOwn(sent, each)) {
      if (!rest.length) filled = { ...filled, [each]: stored[each] }
      continue
    }
    const inside = rest.length ? fill(stored[each], sent[each], rest) : sent[each]
    if (inside !== sent[each]) filled = { ...filled, [each]: inside }
  }
  return filled
}

/** Whether an app that knows this data version may leave out something of a `kind` of record: if not, what is stored need not be read */
export const mayLeaveOut = (kind: string, known: number, added = ADDED_IN): boolean =>
  Object.entries(added).some(([path, version]) => version > known && path.startsWith(`${kind}.`))

/**
 * What was sent, with the fields that its app is too old to know as they are `stored`; what was sent itself, where there are none.
 * @param known The data version of the app that sent it
 */
export function putBack<T>(
  kind: 'setlist' | 'song' | 'overlays',
  stored: unknown,
  sent: T,
  known: number,
  added = ADDED_IN
): T {
  let whole: unknown = sent
  const back: string[] = []
  for (const [path, version] of Object.entries(added)) {
    const [of, ...names] = path.split('.')
    if (of !== kind || version <= known) continue
    const filled = fill(stored, whole, names)
    if (filled !== whole) back.push(path)
    whole = filled
  }
  if (back.length) annotateRequest({ 'chordless.put_back': back.join(' ') })
  return whole as T
}
