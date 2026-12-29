/**
 * The setlist page checks its layout after the screen is turned (src/js/setlist/layout-check.ts)
 */
import { expect } from '@open-wc/testing'
import { trace } from '@opentelemetry/api'
import { InMemorySpanExporter, SimpleSpanProcessor, TracerProvider } from '@opentelemetry/sdk-trace'
import { setTelemetryPreference } from '../src/js/settings/preferences.ts'
import { useSetlistPage } from './setlist-page-harness.ts'
import { waitUntil } from './test-helpers.ts'

const { describe, it, afterEach } = window

const exporter = new InMemorySpanExporter()

describe('the setlist page: layout check', () => {
  const rig = useSetlistPage()

  afterEach(() => {
    trace.disable()
  })

  it('reports on its layout once the window has been resized and has settled', async () => {
    trace.disable()
    exporter.reset()
    trace.setGlobalTracerProvider(
      new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter })] })
    )
    setTelemetryPreference(true)
    await rig.saveSong('One')
    await rig.open(1)
    window.dispatchEvent(new Event('resize'))
    await waitUntil(
      () =>
        Boolean(rig.page._layout?.summary.maxResizes) &&
        exporter.getFinishedSpans().some(span => span.name === 'chordless.setlist.open'),
      'a layout check and the setlist session',
      { timeout: 3000 }
    )
    rig.page.dispose()
    const leave = exporter.getFinishedSpans().find(span => span.name === 'chordless.setlist.leave')
    expect(leave?.attributes['chordless.layout.checks']).to.be.greaterThan(0)
    expect(leave?.attributes['chordless.layout.max_resizes']).to.be.greaterThan(0)
  })
})
