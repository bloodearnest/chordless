/**
 * What an annotation is, for those that this version of the app did not make (docs/ANNOTATIONS.md, "One that cannot be read"): in a setlist
 * that another version wrote (`isAnnotation`), or in a share link (`readSharedAnnotations`). Pure.
 */
import type { AnnotationAnchor, ChartAnnotation, SharedChartAnnotation } from '../data-types.ts'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

const isLabel = (value: unknown): value is string | null =>
  value === null || typeof value === 'string'
/** The snapshot fields of an anchor are optional text, cut short; one that is not text is left out */
const optionalText = (value: unknown, name = 'sectionHead') =>
  typeof value === 'string' ? { [name]: value.slice(0, 200) } : {}

const isCount = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) >= 0

function readAnchor(value: unknown): AnnotationAnchor | null {
  if (!isRecord(value)) return null
  if (value.kind === 'song') return { kind: 'song' }
  if (!isLabel(value.label) || !isCount(value.nth)) return null
  const head = optionalText(value.sectionHead)
  if (value.kind === 'section') {
    return { kind: 'section', label: value.label, nth: value.nth, ...head }
  }
  if (value.kind === 'bar')
    return Number.isInteger(value.bar)
      ? { kind: 'bar', label: value.label, nth: value.nth, bar: value.bar as number, ...head }
      : null
  if (
    value.kind === 'text' &&
    isCount(value.line) &&
    isCount(value.offset) &&
    typeof value.before === 'string' &&
    typeof value.after === 'string'
  ) {
    return {
      kind: 'text',
      label: value.label,
      nth: value.nth,
      line: value.line,
      offset: value.offset,
      before: value.before,
      after: value.after,
      ...optionalText(value.lineText, 'lineText'),
      ...optionalText(value.prevLine, 'prevLine'),
      ...optionalText(value.nextLine, 'nextLine'),
      ...(isCount(value.occ) && { occ: value.occ }),
      ...head,
    }
  }
  return null
}

/** The parts of a line an anchor may keep, to find its place again: text, where they are there */
const SNAPSHOT = ['sectionHead', 'lineText', 'prevLine', 'nextLine']

/** An anchor of a kind this version knows has all of it; of one it does not, there is only its kind to ask of */
function isAnchor(value: unknown): value is AnnotationAnchor {
  if (!isRecord(value) || typeof value.kind !== 'string') return false
  if (!['song', 'section', 'text', 'bar'].includes(value.kind)) return true
  return (
    readAnchor(value) !== null &&
    SNAPSHOT.every(name => value[name] === undefined || typeof value[name] === 'string')
  )
}

/**
 * Whether this is an annotation, and so can be shown, moved with its chart and edited without a second look. One of a kind this version
 * does not know (a newer one's) is: it is told by its `kind`, and passed over by what does not know it. One with a part missing, or
 * something else in its place, is not: whoever has a list with one in it leaves it be, and sends it back as it came
 */
export function isAnnotation(value: unknown): value is ChartAnnotation {
  if (!isRecord(value) || typeof value.id !== 'string' || !value.id) return false
  const { anchor, body } = value
  if (!isAnchor(anchor) || !isRecord(body) || typeof body.kind !== 'string') return false
  return body.kind !== 'text' || typeof body.text === 'string'
}

/**
 * The shared annotations in `value` that came with a share link: text, with an anchor this version knows. Any other is left out, which is not
 * a reason to refuse the whole share; a drawing never arrives this way. */
export function readSharedAnnotations(value: unknown): SharedChartAnnotation[] {
  if (!Array.isArray(value)) return []
  const annotations: SharedChartAnnotation[] = []
  for (const each of value) {
    if (!isRecord(each) || typeof each.id !== 'string' || !each.id) continue
    const anchor = readAnchor(each.anchor)
    const body = each.body
    if (!anchor || !isRecord(body) || body.kind !== 'text' || typeof body.text !== 'string')
      continue
    annotations.push({
      id: each.id,
      anchor,
      body: { kind: 'text', text: body.text },
      ...(typeof each.createdBy === 'string' && { createdBy: each.createdBy }),
      modified: typeof each.modified === 'string' ? each.modified : '',
    })
  }
  return annotations
}
