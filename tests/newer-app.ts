/**
 * Data as a newer version of the app would write it, for the tests of what this one does with it (docs/FORWARD_COMPATIBILITY.md):
 * a field that no version has yet, in every object there is, of any kind of value. The empty ones are the ones that are lost by a
 * test for truth.
 */
import * as fc from 'fast-check'

/** No field of the app is called this, or may be */
export const NEWER = 'newerApp'

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The kinds of value a new field may have: JSON, and often one that is empty */
export const newValue: fc.Arbitrary<unknown> = fc.oneof(
  fc.constantFrom<unknown>(null, false, 0, '', [], {}),
  // (as it is after a journey as JSON, which has no -0)
  fc.jsonValue({ maxDepth: 2 }).map(value => JSON.parse(JSON.stringify(value)) as unknown)
)

/** `value` with a new field in every object of it, but for those at a path that `except` names (`songs.extra`: the places of a list are left out) */
export function withNewFields<T>(value: T, make: () => unknown, except: string[] = []): T {
  const visit = (each: unknown, path: string): unknown => {
    if (Array.isArray(each)) return each.map(item => visit(item, path))
    if (!isObject(each)) return each
    const fields = Object.entries(each).map(([name, field]) => [
      name,
      visit(field, path ? `${path}.${name}` : name),
    ])
    if (!except.includes(path)) fields.push([NEWER, make()])
    return Object.fromEntries(fields)
  }
  return visit(value, '') as T
}

/** `value` as a newer app would write it */
export const newerThan = <T>(value: T, except?: string[]): fc.Arbitrary<T> =>
  fc.iterator(newValue, { minLength: Number.POSITIVE_INFINITY }).map(values =>
    withNewFields(
      value,
      () => {
        const next = values.next()
        return next.done ? null : next.value
      },
      except
    )
  )

/** Where a new field of `before` is not in `after` as it was. Things with an id are found by it, wherever they are in their list */
export function lostFrom(before: unknown, after: unknown, path = ''): string[] {
  const at = (name: string | number) => (path ? `${path}.${name}` : String(name))
  if (Array.isArray(before)) {
    const list = Array.isArray(after) ? after : []
    const idOf = (item: unknown) => (isObject(item) ? (item.songId ?? item.id) : undefined)
    return before.flatMap((item, place) => {
      const id = idOf(item)
      const there = id === undefined ? list[place] : list.find(other => idOf(other) === id)
      return lostFrom(item, there, at(place))
    })
  }
  if (!isObject(before)) return []
  const there = isObject(after) ? after : {}
  return Object.entries(before).flatMap(([name, value]) => {
    if (name !== NEWER) return lostFrom(value, there[name], at(name))
    const same = NEWER in there && JSON.stringify(there[NEWER]) === JSON.stringify(value)
    return same ? [] : [at(name)]
  })
}
