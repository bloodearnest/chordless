/** The moves `just gather-data` makes (scripts/gather-data.ts), apart from which folders it makes them for, so that they are tested */
import {
  appendFileSync,
  constants,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  unlinkSync,
} from 'node:fs'
import { dirname, join } from 'node:path'

export interface Gathered {
  moved: number
  /** There already with the same contents */
  same: number
  /** Left where they were: another is there, or it is not a plain file */
  left: string[]
}

const sameFile = (a: string, b: string): boolean =>
  lstatSync(b).isFile() &&
  lstatSync(a).size === lstatSync(b).size &&
  readFileSync(a).equals(readFileSync(b))

/** Move a file, or all that is in a folder, writing over nothing */
export function gather(from: string, to: string, apply: boolean): Gathered {
  const result: Gathered = { moved: 0, same: 0, left: [] }
  const visit = (source: string, target: string) => {
    const kind = lstatSync(source)
    if (kind.isDirectory()) {
      for (const name of readdirSync(source)) visit(join(source, name), join(target, name))
      if (apply && readdirSync(source).length === 0) rmdirSync(source)
    } else if (!kind.isFile()) {
      result.left.push(source)
    } else if (existsSync(target)) {
      if (!sameFile(source, target)) {
        result.left.push(source)
        return
      }
      result.same++
      if (apply) unlinkSync(source)
    } else {
      result.moved++
      if (!apply) return
      mkdirSync(dirname(target), { recursive: true, mode: 0o700 })
      // (copied and compared, not renamed: the data folder can be on another disk)
      copyFileSync(source, target, constants.COPYFILE_EXCL)
      if (!sameFile(source, target)) throw new Error(`Not copied whole: ${source}`)
      unlinkSync(source)
    }
  }
  if (existsSync(from)) visit(from, to)
  return result
}

/** Add the lines of a log to another that has not got them */
export function gatherLines(from: string, to: string, apply: boolean): Gathered {
  const result: Gathered = { moved: 0, same: 0, left: [] }
  if (!existsSync(from)) return result
  const lines = (path: string) => readFileSync(path, 'utf8').split('\n').filter(Boolean)
  const there = new Set(existsSync(to) ? lines(to) : [])
  const given = lines(from)
  const added = given.filter(line => !there.has(line))
  result.moved = added.length
  result.same = given.length - added.length
  if (!apply) return result
  mkdirSync(dirname(to), { recursive: true, mode: 0o700 })
  if (added.length) appendFileSync(to, `${added.join('\n')}\n`)
  unlinkSync(from)
  return result
}
