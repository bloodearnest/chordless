/**
 * What a request says, read by the schema that its route publishes (docs/API.md, "What a request may say"): the contract is the check, so that
 * the two cannot say different things.
 */
import type { z } from 'zod'
import { Refusal, readJson } from './http.ts'

/**
 * `value` as the schema has it: trimmed, or with nothing as null, where it says so. What it does not take is refused in the words of its first
 * complaint, in which `{}` is the name of what it is about
 */
function checked<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const read = schema.safeParse(value)
  if (read.success) return read.data
  const [{ message, path }] = read.error.issues
  throw new Refusal(
    400,
    message.replace('{}', () => String(path.at(-1)))
  )
}

/** The body of a request, which is a JSON object */
export const readBody = async <T extends z.ZodObject>(
  request: Request,
  schema: T
): Promise<z.output<T>> => checked(schema, await readJson(request))

/** What follows the `?` of a request: the first of each name, where one is given twice */
export function readQuery<T extends z.ZodObject>(request: Request, schema: T): z.output<T> {
  const { searchParams } = new URL(request.url)
  const given = Object.keys(schema.shape).filter(name => searchParams.has(name))
  return checked(schema, Object.fromEntries(given.map(name => [name, searchParams.get(name)])))
}
