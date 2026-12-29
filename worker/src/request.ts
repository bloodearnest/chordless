/**
 * What a request says, read by the schema that its route publishes (docs/API.md, "What a request may say"): the contract is the check, so that
 * the two cannot say different things.
 */
import type { z } from 'zod'
import { Refusal, readJson } from './http.ts'

/** What to say of a part of a request, by its name, where its schema has no words of its own */
type Words = Record<string, string>

/**
 * `value` as the schema has it: trimmed, or with nothing as null, where it says so. What it does not take is refused in the words of its first
 * complaint, in which `{}` is the name of what it is about
 */
function checked<T extends z.ZodType>(schema: T, value: unknown, words: Words = {}): z.output<T> {
  const read = schema.safeParse(value)
  if (read.success) return read.data
  const [{ message, path }] = read.error.issues
  throw new Refusal(400, words[String(path[0])] ?? message.replace('{}', () => String(path.at(-1))))
}

/** The body of a request, which is a JSON object */
export const readBody = async <T extends z.ZodObject>(
  request: Request,
  schema: T
): Promise<z.output<T>> => checked(schema, await readJson(request))

/** The same, where a request may have no body at all, which is one that says nothing */
export const readBodyIfAny = async <T extends z.ZodObject>(
  request: Request,
  schema: T
): Promise<z.output<T>> =>
  (await request.clone().text()) === '' ? checked(schema, {}) : readBody(request, schema)

/** The same, or null for a body that the schema does not take, where the route has an answer of its own for that. (Not for one that is no JSON) */
export async function readBodyOrNull<T extends z.ZodObject>(
  request: Request,
  schema: T
): Promise<z.output<T> | null> {
  const read = schema.safeParse(await readJson(request))
  return read.success ? read.data : null
}

/** The same, with what was `sent` as it came: for what is kept to the letter, its fields in their order and those that nothing here knows */
export async function readBodyAsSent<T extends z.ZodObject>(
  request: Request,
  schema: T,
  words?: Words
): Promise<{ read: z.output<T>; sent: Record<string, unknown> }> {
  const sent = await readJson(request)
  return { read: checked(schema, sent, words), sent }
}

/** What follows the `?` of a request: the first of each name, where one is given twice */
export function readQuery<T extends z.ZodObject>(request: Request, schema: T): z.output<T> {
  const { searchParams } = new URL(request.url)
  const given = Object.keys(schema.shape).filter(name => searchParams.has(name))
  return checked(schema, Object.fromEntries(given.map(name => [name, searchParams.get(name)])))
}
