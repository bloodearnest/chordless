/**
 * The types of the Worker's internal API, for the page: `src/js/account/api-types.ts`, made from `docs/openapi.json`, which is made from the
 * routes' own contracts (docs/API.md). They are types alone, so nothing of them is in the app. `just openapi` writes them, and `just check`
 * fails when they are not as the contracts are.
 */
interface Schema {
  $ref?: string
  type?: string | string[]
  properties?: Record<string, Schema>
  required?: string[]
  additionalProperties?: boolean | Schema
  items?: Schema
  maxItems?: number
  enum?: unknown[]
  const?: unknown
  anyOf?: Schema[]
  oneOf?: Schema[]
  allOf?: Schema[]
}
type Content = Record<string, { schema?: Schema }>
interface Operation {
  parameters?: { name: string; in: string; required?: boolean; schema?: Schema }[]
  requestBody?: { content: Content; required?: boolean }
  responses: Record<string, { content?: Content }>
}
export interface Spec {
  paths: Record<string, Record<string, Operation>>
  components: { schemas: Record<string, Schema> }
}

const key = (name: string) => (/^[A-Za-z_$][\w$]*$/.test(name) ? name : JSON.stringify(name))
const oneOf = (types: string[]) => [...new Set(types)].join(' | ')

export function typeOf(schema: Schema | undefined): string {
  if (!schema) return 'unknown'
  if (schema.$ref) return `Schemas['${schema.$ref.replace('#/components/schemas/', '')}']`
  if (schema.const !== undefined) return JSON.stringify(schema.const)
  if (schema.enum) return oneOf(schema.enum.map(value => JSON.stringify(value)))
  const any = schema.anyOf ?? schema.oneOf
  if (any) return oneOf(any.map(typeOf))
  if (schema.allOf) return schema.allOf.map(each => `(${typeOf(each)})`).join(' & ')
  if (Array.isArray(schema.type)) return oneOf(schema.type.map(type => typeOf({ ...schema, type })))
  switch (schema.type) {
    case 'string':
    case 'boolean':
    case 'null':
      return schema.type
    case 'number':
    case 'integer':
      return 'number'
    case 'array':
      // (a list that is always empty, for an app from before)
      return schema.maxItems === 0 ? 'never[]' : `(${typeOf(schema.items)})[]`
    case 'object':
      return objectOf(schema)
    case undefined:
      return 'unknown'
    default:
      throw new Error(`A type that is not known: ${schema.type}`)
  }
}

function objectOf({ properties = {}, required = [], additionalProperties: more }: Schema): string {
  const fields = Object.entries(properties).map(
    ([name, schema]) => `${key(name)}${required.includes(name) ? '' : '?'}: ${typeOf(schema)}`
  )
  // (what else there may be is kept, and not named: docs/FORWARD_COMPATIBILITY.md)
  if (fields.length) return `{ ${fields.join('; ')} }`
  if (more === false) return 'Record<string, never>'
  return `Record<string, ${typeof more === 'object' ? typeOf(more) : 'unknown'}>`
}

const contentOf = (content: Content | undefined): string => {
  const kinds = Object.entries(content ?? {})
  if (!kinds.length) return 'undefined'
  return oneOf(kinds.map(([kind, { schema }]) => (/json/.test(kind) ? typeOf(schema) : 'Blob')))
}

export function apiTypes({ paths, components }: Spec): string {
  const named = Object.entries(components.schemas).map(
    ([name, schema]) => `${key(name)}: ${typeOf(schema)}`
  )
  const routes = Object.entries(paths).flatMap(([path, methods]) =>
    Object.entries(methods).map(([method, { parameters = [], requestBody, responses }]) => {
      const inPlace = (place: string) =>
        typeOf({
          type: 'object',
          additionalProperties: false,
          properties: Object.fromEntries(
            parameters.filter(each => each.in === place).map(each => [each.name, each.schema ?? {}])
          ),
          required: parameters
            .filter(each => each.in === place && each.required)
            .map(each => each.name),
        })
      const answers = Object.entries(responses).filter(([status]) => status.startsWith('2'))
      return `${JSON.stringify(`${method.toUpperCase()} ${path}`)}: {
        params: ${inPlace('path')}
        query: ${inPlace('query')}
        body: ${contentOf(requestBody?.content)}${requestBody && !requestBody.required ? ' | undefined' : ''}
        answer: ${oneOf(answers.map(([, { content }]) => contentOf(content)))}
      }`
    })
  )
  return `/** Made by \`just openapi\` from the Worker's contracts (scripts/api-types.ts): do not change it by hand */\n\n/** What the contracts name */\nexport interface Schemas {\n${named.join('\n')}\n}\n\n/** Each route: what it is given, and what it answers with */\nexport interface Api {\n${routes.join('\n')}\n}\n`
}
