/** The browser and Worker agree on the meaning of the chordless member of W3C tracestate.
 * Only these fixed labels cross the boundary. Never take a sample weight from a request. */
import type { Attributes } from '@opentelemetry/api'

export const TICK_SAMPLE = 10
const triggers = ['manual', 'tick', 'resume', 'online', 'edit', 'live', 'other'] as const
export type SyncTrigger = (typeof triggers)[number]

export function syncTraceValue(attributes: Attributes): string | undefined {
  const trigger = triggers.find(value => value === attributes['chordless.sync.trigger'])
  const operation = attributes['chordless.sync.operation']
  if (!trigger || (operation !== 'Sync' && operation !== 'Incremental sync')) return
  return `${trigger}:${operation === 'Sync' ? 'full' : 'incremental'}`
}

export function syncTraceAttributes(value: string | undefined): Attributes {
  if (!value) return {}
  const parts = value.split(':')
  const trigger = triggers.find(name => name === parts[0])
  if (parts.length !== 2 || !trigger || (parts[1] !== 'full' && parts[1] !== 'incremental'))
    return {}
  return {
    'chordless.sync.trigger': trigger,
    'chordless.sync.operation': parts[1] === 'full' ? 'Sync' : 'Incremental sync',
    ...(trigger === 'tick' ? { SampleRate: TICK_SAMPLE } : {}),
  }
}
