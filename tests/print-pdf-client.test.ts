/**
 * Making a setlist's PDF through the Worker, for a device that cannot print (docs/PRINTING.md, "Where the browser cannot
 * print"): what the page sends, what it does with the answer, and the share sheet. The Worker's side is
 * print-pdf.node.test.ts; the headless browser is Cloudflare's, and is not run.
 */
import { expect } from '@open-wc/testing'
import { trace } from '@opentelemetry/api'
import { InMemorySpanExporter, SimpleSpanProcessor, TracerProvider } from '@opentelemetry/sdk-trace'
import type { PrintSong } from '../src/components/setlist-print.ts'
import { ChordProParser } from '../src/js/chart/parser.ts'
import { makePdf, sharePdf } from '../src/js/setlist/print-controller.ts'
import { resetTelemetryState } from '../src/js/telemetry/telemetry.ts'
import { type FakeAuthWorker, installFakeAuthWorker, sessionFor } from './fake-auth-worker.ts'
import { suppressConsoleLogs } from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

const CHART =
  '{title: One}\n{key: G}\n\n{comment: Verse}\n[G]Amazing [C]grace\n\n{comment: Chorus}\n[D]Sing it'

const song = (index: number, set: Partial<PrintSong> = {}): PrintSong => ({
  songIndex: index,
  title: `Song ${index + 1}`,
  author: '',
  meta: '',
  parsed: new ChordProParser().parse(CHART),
  capo: 0,
  tuning: null,
  pitch: null,
  cues: null,
  bars: null,
  content: 'both',
  sheet: null,
  notice: [],
  ...set,
})

const options = (set: object = {}) => ({
  mode: 'everything' as const,
  blackAndWhite: false,
  setlistName: 'Sunday',
  resolve: () => ({ hideMode: 'none' as const, isCollapsed: false, isHidden: false }),
  ...set,
})

describe('making a PDF through the Worker', () => {
  let worker: FakeAuthWorker
  let uninstallWorker: () => void
  const realFetch = window.fetch
  let sent: { body: Record<string, unknown> }[]
  let answer: () => Response

  beforeEach(() => {
    ;({ worker, uninstall: uninstallWorker } = installFakeAuthWorker())
    worker.stored = {
      blob: '',
      metadata: { scope: '', session: sessionFor('access-1') },
      updated_at: new Date().toISOString(),
    }
    sent = []
    answer = () =>
      new Response('%PDF-1.4 setlist', { headers: { 'Content-Type': 'application/pdf' } })
    window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (new URL(String(input), location.href).pathname !== '/api/v2/print/pdf')
        return realFetch(input, init)
      sent.push({ body: JSON.parse(String(init?.body)) })
      return answer()
    }) as typeof fetch
  })

  afterEach(() => {
    window.fetch = realFetch
    uninstallWorker()
    for (const paper of document.querySelectorAll('setlist-print')) paper.remove()
  })

  it('sends the songs as they are drawn, with the state of each part, and gets the PDF', async () => {
    const pdf = await makePdf([song(0), song(1)], options())
    expect(await pdf.text()).to.equal('%PDF-1.4 setlist')
    expect(sent).to.have.length(1)
    const body = sent[0].body as {
      mode: string
      setlistName: string
      blackAndWhite: boolean
      landscape: boolean
      columns: number
      display: object
      songs: PrintSong[]
    }
    expect(body.mode).to.equal('everything')
    expect(body.setlistName).to.equal('Sunday')
    expect(body.blackAndWhite).to.equal(false)
    // (portrait, two columns, unless it is told otherwise)
    expect([body.landscape, body.columns]).to.deep.equal([false, 2])
    expect(body.display).to.have.property('nashville')
    expect(body.songs.map(s => s.title)).to.deep.equal(['Song 1', 'Song 2'])
    // (two parts, each shown whole)
    expect(body.songs[0].states).to.deep.equal([
      { hideMode: 'none', isCollapsed: false, isHidden: false },
      { hideMode: 'none', isCollapsed: false, isHidden: false },
    ])
    // (what was drawn here to find that out is not left in the page)
    expect(document.querySelector('setlist-print')).to.equal(null)
  })

  it('sends the layout that was chosen', async () => {
    await makePdf([song(0)], options({ layout: { landscape: true, columns: 2 } }))
    const body = sent[0].body as { landscape: boolean; columns: number }
    expect([body.landscape, body.columns]).to.deep.equal([true, 2])
  })

  it('sends a lead sheet song as its chart, and each song as what it was chosen to be', async () => {
    const sheet = { melody: {}, key: 'G', songKey: 'G' } as unknown as PrintSong['sheet']
    await makePdf(
      [song(0, { content: 'sheet', sheet }), song(1, { content: 'lyrics' })],
      options({ blackAndWhite: true })
    )
    const body = sent[0].body as { blackAndWhite: boolean; songs: PrintSong[] }
    expect(body.blackAndWhite).to.equal(true)
    expect(body.songs[0].sheet).to.equal(null)
    expect(body.songs[0].content).to.equal('both')
    expect(body.songs[1].states?.map(state => state.hideMode)).to.deep.equal(['chords', 'chords'])
  })

  it('sends the bars each part is drawn in, and not the lead sheet they come from', async () => {
    const placement = { bars: [], matched: 0, total: 0 }
    const bars = {
      melody: { title: 'T', notice: [], measures: new Array(50).fill({}) },
      key: 'G',
      measures: [[0], null],
      placements: [null, placement],
    } as unknown as PrintSong['bars']
    await makePdf([song(0, { bars }), song(1)], options())
    const body = sent[0].body as { songs: { cues: Record<string, unknown> | null }[] }
    expect(body.songs[0].cues).to.deep.equal({
      melody: { title: null, notice: [], measures: [] },
      key: 'G',
      measures: [],
      placements: [null, placement],
    })
    expect(body.songs[1].cues).to.equal(null)
  })

  it('sends what is written on the chart by the names of the request, which an earlier Worker knows too', async () => {
    const cue = (text: string) => ({ id: text, text, shared: false })
    const cues = {
      song: [cue('On the song')],
      sections: [
        {
          title: [cue('On a title')],
          lines: [{ line: 1, cue: cue('On a line') }],
          bars: [{ bar: 2, cue: cue('On a bar') }],
        },
      ],
    }
    await makePdf([song(0, { cues })], options())
    const [body] = (sent[0].body as { songs: Record<string, unknown>[] }).songs
    expect(body.cues).to.equal(null)
    expect(body).not.to.have.property('bars')
    expect(body.annotations).to.deep.equal({
      song: [cue('On the song')],
      sections: [
        {
          title: [cue('On a title')],
          lines: [{ line: 1, annotation: cue('On a line') }],
          bars: [{ bar: 2, annotation: cue('On a bar') }],
        },
      ],
    })
  })

  it('as shown now: sends the state the page has for each part, hidden ones too', async () => {
    await makePdf(
      [song(0)],
      options({
        mode: 'as-set',
        resolve: (_song: number, index: number) =>
          index === 0
            ? { hideMode: 'lyrics', isCollapsed: false, isHidden: false }
            : { hideMode: 'hide', isCollapsed: false, isHidden: true },
      })
    )
    const [first] = (sent[0].body as { songs: PrintSong[] }).songs
    expect(first.states).to.deep.equal([
      { hideMode: 'lyrics', isCollapsed: false, isHidden: false },
      { hideMode: 'hide', isCollapsed: false, isHidden: true },
    ])
  })

  it('says why when the Worker could not make it', async () => {
    answer = () =>
      Response.json({ error: 'Too many PDFs just now: try again in a minute' }, { status: 429 })
    let failure: Error | undefined
    try {
      await makePdf([song(0)], options())
    } catch (error) {
      failure = error as Error
    }
    expect(failure?.message).to.contain('Too many PDFs')
  })
})

describe('its report (docs/OBSERVABILITY.md)', () => {
  const exporter = new InMemorySpanExporter()
  const realFetch = window.fetch
  let uninstallWorker: () => void
  let answer: () => Response

  beforeEach(() => {
    localStorage.clear()
    trace.disable()
    exporter.reset()
    resetTelemetryState()
    trace.setGlobalTracerProvider(
      new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter })] })
    )
    const auth = installFakeAuthWorker()
    uninstallWorker = auth.uninstall
    auth.worker.stored = {
      blob: '',
      metadata: { scope: '', session: sessionFor('access-1') },
      updated_at: new Date().toISOString(),
    }
    answer = () => new Response('%PDF-1.4 setlist')
    window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) =>
      new URL(String(input), location.href).pathname === '/api/v2/print/pdf'
        ? answer()
        : realFetch(input, init)) as typeof fetch
  })

  afterEach(() => {
    window.fetch = realFetch
    uninstallWorker()
    trace.disable()
    localStorage.clear()
    for (const paper of document.querySelectorAll('setlist-print')) paper.remove()
  })

  const span = () => exporter.getFinishedSpans().find(s => s.name === 'chordless.print.pdf')

  it('is a span for the PDF: how many songs, how it is drawn, how big it came back, and how it ended', async () => {
    await makePdf([song(0), song(1)], options({ blackAndWhite: true }))
    expect(span()?.attributes).to.include({
      'chordless.print.songs': 2,
      'chordless.print.mode': 'everything',
      'chordless.print.black_and_white': true,
      'chordless.print.landscape': false,
      'chordless.print.columns': 2,
      'chordless.print.pdf_bytes': 16,
      'chordless.outcome': 'ok',
    })
  })

  it('records the failure on it, with the reason', async () => {
    answer = () => Response.json({ error: 'The PDF could not be made: try again' }, { status: 502 })
    try {
      await makePdf([song(0)], options())
    } catch {
      // (the page says so in a toast)
    }
    expect(span()?.attributes['chordless.outcome']).to.equal('error')
    expect(span()?.events.some(event => event.name === 'exception')).to.equal(true)
  })
})

describe('sharing a PDF', () => {
  const realShare = Object.getOwnPropertyDescriptor(Navigator.prototype, 'share')
  const realCanShare = Object.getOwnPropertyDescriptor(Navigator.prototype, 'canShare')
  const realOpen = window.open
  const pdf = new Blob(['%PDF'], { type: 'application/pdf' })

  function share(set: { canShare?: boolean; share?: (data: ShareData) => Promise<void> }) {
    Object.defineProperty(navigator, 'canShare', {
      configurable: true,
      value: set.canShare === undefined ? undefined : () => set.canShare,
    })
    Object.defineProperty(navigator, 'share', { configurable: true, value: set.share })
  }

  afterEach(() => {
    for (const [name, descriptor] of [
      ['share', realShare],
      ['canShare', realCanShare],
    ] as const) {
      // (the property was put on the navigator itself; the browser's own is behind it)
      delete (navigator as unknown as Record<string, unknown>)[name]
      if (descriptor) Object.defineProperty(Navigator.prototype, name, descriptor)
    }
    window.open = realOpen
  })

  it('hands the PDF to the share sheet, as a file named for the setlist', async () => {
    let shared: ShareData | undefined
    share({
      canShare: true,
      share: async data => {
        shared = data
      },
    })
    await sharePdf(pdf, 'Sunday')
    const file = shared?.files?.[0]
    expect(file?.name).to.equal('Sunday.pdf')
    expect(file?.type).to.equal('application/pdf')
  })

  it('takes a person closing the sheet as no error, and any other failure as one', async () => {
    share({
      canShare: true,
      share: async () => {
        throw new DOMException('closed', 'AbortError')
      },
    })
    await sharePdf(pdf, 'Sunday')
    share({
      canShare: true,
      share: async () => {
        throw new DOMException('no tap', 'NotAllowedError')
      },
    })
    let failure: unknown
    try {
      await sharePdf(pdf, 'Sunday')
    } catch (error) {
      failure = error
    }
    expect((failure as DOMException).name).to.equal('NotAllowedError')
  })

  it('opens the PDF where there is no share sheet for files', async () => {
    share({ canShare: false })
    let opened = ''
    window.open = ((url: string) => {
      opened = url
      return null
    }) as typeof window.open
    await sharePdf(pdf, 'Sunday')
    expect(opened).to.match(/^blob:/)
  })
})
