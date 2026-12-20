import { randomBytes } from 'node:crypto'

export interface LighthouseSample {
  start: number
  end: number
  metrics: Record<string, number>
}

function attribute(key: string, value: string | number) {
  return { key, value: typeof value === 'number' ? { doubleValue: value } : { stringValue: value } }
}

const nano = (ms: number) => String(BigInt(ms) * 1_000_000n)

// OTLP/JSON for the three browser runs. No page content, URLs from reports or browser logs.
export function lighthouseTrace(
  samples: LighthouseSample[],
  medians: Record<string, number>,
  result: 'pass' | 'warn',
  env: NodeJS.ProcessEnv
) {
  const traceId = randomBytes(16).toString('hex')
  const rootId = randomBytes(8).toString('hex')
  const metrics = (values: Record<string, number>) =>
    Object.entries(values).map(([key, value]) => attribute(`chordless.lighthouse.${key}`, value))
  const trigger = env.AFTER_DEPLOY === 'true' ? 'deploy' : (env.GITHUB_EVENT_NAME ?? 'local')
  const resource = [
    attribute('service.name', 'chordless-lighthouse'),
    attribute('deployment.environment.name', 'production'),
    attribute('chordless.lighthouse.trigger', trigger),
  ]
  if (env.GITHUB_RUN_ID) {
    resource.push(attribute('ci.pipeline.run.id', env.GITHUB_RUN_ID))
    resource.push(
      attribute(
        'ci.pipeline.run.url.full',
        `https://github.com/bloodearnest/chordless/actions/runs/${env.GITHUB_RUN_ID}`
      )
    )
  }
  if (env.GITHUB_SHA) resource.push(attribute('vcs.ref.head.revision', env.GITHUB_SHA))
  const root = {
    name: 'chordless.lighthouse',
    traceId,
    spanId: rootId,
    kind: 1,
    startTimeUnixNano: nano(samples[0].start),
    endTimeUnixNano: nano(samples[samples.length - 1].end),
    attributes: [...metrics(medians), attribute('chordless.lighthouse.result', result)],
  }
  const children = samples.map(({ start, end, metrics: values }, i) => ({
    name: 'chordless.lighthouse.run',
    traceId,
    parentSpanId: rootId,
    spanId: randomBytes(8).toString('hex'),
    kind: 1,
    startTimeUnixNano: nano(start),
    endTimeUnixNano: nano(end),
    attributes: [...metrics(values), attribute('chordless.lighthouse.run', i + 1)],
  }))
  return {
    resourceSpans: [
      {
        resource: { attributes: resource },
        scopeSpans: [{ scope: { name: 'chordless.lighthouse' }, spans: [root, ...children] }],
      },
    ],
  }
}
