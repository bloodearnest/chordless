import type { RouteConfig } from '@hono/zod-openapi'
import type { Handler, Hono } from 'hono'
import { z } from 'zod'
import type { Api } from './api.ts'

/** A pattern matches a whole path segment. null lets the handler interpret any nonempty segment. */
export function pathRoutes(
  api: Hono<Api>,
  routes: RouteConfig[],
  patterns: Record<string, RegExp | null>
) {
  function runtime(path: string, shape?: Record<string, z.ZodString>) {
    return path.replace(/\{(\w+)\}/g, (_, name: string) => {
      if (!Object.hasOwn(patterns, name)) throw new Error(`Missing pattern for ${name} in ${path}`)
      const pattern = patterns[name]
      if (
        pattern &&
        (pattern.flags || !pattern.source.startsWith('^') || !pattern.source.endsWith('$'))
      )
        throw new Error(`Expected an anchored path pattern without flags for ${name}`)
      if (shape) shape[name] = pattern ? z.string().regex(pattern) : z.string().min(1)
      return pattern ? `:${name}{${pattern.source.slice(1, -1)}}` : `:${name}`
    })
  }

  function register(op: RouteConfig, handler: Handler<Api>, aliases: string[] = []) {
    // Only the published path defines parameters. Legacy aliases can have extra segments.
    const shape: Record<string, z.ZodString> = {}
    const paths = [runtime(op.path, shape), ...aliases.map(path => runtime(path))]
    const request = Object.keys(shape).length
      ? { ...op.request, params: z.object(shape) }
      : op.request
    routes.push({ ...op, request })
    api.on(op.method, paths, handler)
    return paths
  }
  return { register, runtime }
}
