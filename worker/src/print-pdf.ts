/**
 * A setlist as a PDF, for a device whose browser cannot print: the home-screen app on an iPhone or iPad has no
 * `window.print()` (docs/PRINTING.md, "Where the browser cannot print").
 *
 * `POST /api/print/pdf` takes what the page would have printed (the songs as `<setlist-print>` draws them: parsed
 * charts, the state of each part, the options) and answers a PDF. The Worker opens `/print.html` (a page of the app
 * that draws only that) in a headless Chrome (Cloudflare Browser Rendering), gives it the songs, and prints it with
 * the same stylesheet a browser's print uses, so the pages are the pages Chrome would have printed. The Worker keeps
 * nothing and reads nothing from D1 or R2: the songs are the caller's own copy, and the caller must be signed in.
 *
 * Lead sheets are not drawn (a song printed as one is sent as its chart), but the bars a part is drawn in are sent (`printCues`).
 */
import type { Env } from './env.ts'
import { jsonResponse, Refusal, refusing } from './http.ts'
import { authenticate, SESSION_PROVIDER, sessionProvider } from './identity.ts'
import { annotateRequest, recordError } from './trace.ts'

export const PRINT_PDF_PATH = '/api/print/pdf'

/** The most that is taken: a setlist's charts are a few kilobytes each, and this is a long way past a setlist */
const MAX_BYTES = 4_000_000
const MAX_SONGS = 60
/** How long the page may take to draw, and the whole job to be made */
const DRAW_MS = 20_000
const JOB_MS = 45_000

/** What the print page draws (src/js/print-page.ts): checked here only so that a bad body is a 400, not a blank page */
export interface PrintPayload {
  mode: 'everything' | 'as-set'
  blackAndWhite: boolean
  /** The pages are wider than tall */
  landscape: boolean
  /** How many columns a chart is set in */
  columns: 1 | 2
  setlistName: string
  display: Record<string, unknown>
  songs: Record<string, unknown>[]
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The bars of each part (`SongCues.placements`) a song is sent with, or null: no lead sheet, and no notes from one (`measures`) */
function printCues(cues: unknown): Record<string, unknown> | null {
  if (!isRecord(cues) || !Array.isArray(cues.placements)) return null
  return {
    melody: { title: null, notice: [], measures: [] },
    key: typeof cues.key === 'string' ? cues.key : '',
    measures: [],
    // (a part with none is null; one that is not bars is not drawn)
    placements: cues.placements
      .slice(0, 200)
      .map(placement =>
        isRecord(placement) && Array.isArray(placement.bars) && placement.bars.length < 2000
          ? placement
          : null
      ),
  }
}

/** The payload if it is what the print page draws; a `Refusal` (400) if it is not */
export function printPayload(body: unknown): PrintPayload {
  if (!isRecord(body)) throw new Refusal(400, 'The body is not an object')
  const { mode, blackAndWhite, landscape, columns, setlistName, display, songs } = body
  if (mode !== 'everything' && mode !== 'as-set') throw new Refusal(400, 'The mode is not known')
  if (!Array.isArray(songs) || songs.length === 0 || songs.length > MAX_SONGS)
    throw new Refusal(400, `A setlist of 1 to ${MAX_SONGS} songs is needed`)
  const checked = songs.map((song, place) => {
    const sections = isRecord(song) && isRecord(song.parsed) ? song.parsed.sections : undefined
    if (!isRecord(song) || typeof song.title !== 'string' || !Array.isArray(sections))
      throw new Refusal(400, `Song ${place + 1} is not a chart`)
    // (the Worker draws charts only: a lead sheet, and the notes a chart takes from one, are the device's. The bars a part is drawn in
    // are kept: they are what a part with no words, or shown as chords, is drawn from)
    return { ...song, sheet: null, cues: printCues(song.cues) }
  })
  return {
    mode,
    blackAndWhite: blackAndWhite === true,
    landscape: landscape === true,
    // (one, as it was before there were two: a body that says nothing; landscape is two, as it is in the dialog)
    columns: landscape === true || columns === 2 ? 2 : 1,
    setlistName: typeof setlistName === 'string' ? setlistName.slice(0, 200) : '',
    display: isRecord(display) ? display : {},
    songs: checked,
  }
}

/** How far the render has got, for the span (`chordless.print.*_ms`, and where it was when it failed) */
export interface RenderProgress {
  /** The step now begun: `launch` (the browser), `load` (the print page), `draw` (the songs), `print` (the PDF) */
  phase(name: 'launch' | 'load' | 'draw' | 'print'): void
  /** A script error in the print page (the first is kept: a page that cannot draw says why here) */
  pageError(message: string): void
}

/** What makes the PDF from the payload: the headless browser, or a stand-in in tests */
export type RenderPdf = (
  env: Env,
  origin: string,
  payload: PrintPayload,
  progress: RenderProgress
) => Promise<Uint8Array>

/* v8 ignore start -- needs Cloudflare's browser binding: only the deployed Worker has it (the route is tested with a stand-in) */
export const renderWithBrowser: RenderPdf = async (env, origin, payload, progress) => {
  // (loaded here: the Worker's modules are also run in Node, which has no browser to drive)
  const { default: puppeteer } = await import('@cloudflare/puppeteer')
  progress.phase('launch')
  const browser = await puppeteer.launch(env.BROWSER as never)
  try {
    const page = await browser.newPage()
    page.on('pageerror', error =>
      progress.pageError(error instanceof Error ? error.message : String(error))
    )
    progress.phase('load')
    await page.goto(`${origin}/print.html`, { waitUntil: 'load', timeout: DRAW_MS })
    // (`renderPrint` is the page's: it resolves once every chart is drawn and each part is in its state. `globalThis`
    // is the page's window there, and is all the Worker's types know of it)
    await page.waitForFunction(
      () => typeof (globalThis as unknown as { renderPrint?: unknown }).renderPrint === 'function',
      { timeout: DRAW_MS }
    )
    progress.phase('draw')
    await page.evaluate(
      request =>
        (globalThis as unknown as { renderPrint(request: unknown): Promise<void> }).renderPrint(
          request
        ),
      payload as never
    )
    progress.phase('print')
    return await page.pdf({ preferCSSPageSize: true, printBackground: false })
  } finally {
    await browser.close()
  }
}
/* v8 ignore stop */

/** POST /api/print/pdf */
export function handlePrintPdf(
  request: Request,
  env: Env,
  render: RenderPdf = renderWithBrowser
): Promise<Response> {
  return refusing(async () => {
    if (request.method !== 'POST') return jsonResponse({ error: 'Use POST' }, 405)
    if (!env.DB || !env.SESSION_SIGNING_KEY) return jsonResponse({ error: 'Not set up' }, 503)
    const identity = await authenticate(request, [sessionProvider(env)])
    if (!identity || identity.provider !== SESSION_PROVIDER) throw new Refusal(401, 'Sign in first')
    if (!env.BROWSER) return jsonResponse({ error: 'A PDF cannot be made here' }, 503)
    if (env.PRINT_PDF) {
      const allowed = await env.PRINT_PDF.limit({ key: identity.sub }).catch(() => ({
        success: true,
      }))
      if (allowed.success === false)
        throw new Refusal(429, 'Too many PDFs just now: try again in a minute')
    }

    const declared = Number(request.headers.get('Content-Length') ?? 0)
    if (declared > MAX_BYTES) throw new Refusal(413, 'That is too much to print')
    const text = await request.text()
    if (text.length > MAX_BYTES) throw new Refusal(413, 'That is too much to print')
    let body: unknown
    try {
      body = JSON.parse(text)
    } catch {
      throw new Refusal(400, 'The body is not JSON')
    }
    const payload = printPayload(body)

    const started = Date.now()
    // (when each step began, and the first error the page threw: the span says where a slow or failed PDF spent its time)
    const phases: [string, number][] = []
    let pageError = ''
    const progress: RenderProgress = {
      phase: name => phases.push([name, Date.now()]),
      pageError: message => {
        pageError ||= message.slice(0, 300)
      },
    }
    const facts = (): Record<string, string | number> => {
      const ended = Date.now()
      const steps = Object.fromEntries(
        phases.map(([name, at], index) => [
          `chordless.print.${name}_ms`,
          (phases[index + 1]?.[1] ?? ended) - at,
        ])
      )
      return {
        'chordless.print.songs': payload.songs.length,
        'chordless.print.mode': payload.mode,
        'chordless.print.black_and_white': payload.blackAndWhite ? 1 : 0,
        'chordless.print.landscape': payload.landscape ? 1 : 0,
        'chordless.print.columns': payload.columns,
        'chordless.print.bytes': text.length,
        'chordless.print.ms': ended - started,
        ...steps,
        ...(pageError ? { 'chordless.print.page_error': pageError } : {}),
      }
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    let pdf: Uint8Array
    try {
      pdf = await Promise.race([
        render(env, env.APP_ORIGIN ?? new URL(request.url).origin, payload, progress),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('The PDF took too long')), JOB_MS)
        }),
      ])
    } catch (error) {
      annotateRequest({
        ...facts(),
        'chordless.print.failed_in': phases.at(-1)?.[0] ?? 'start',
      })
      recordError(error)
      return jsonResponse({ error: 'The PDF could not be made: try again' }, 502)
    } finally {
      clearTimeout(timer)
    }
    annotateRequest({ ...facts(), 'chordless.print.pdf_bytes': pdf.byteLength })
    return new Response(new Uint8Array(pdf), {
      headers: { 'Content-Type': 'application/pdf', 'Cache-Control': 'private, no-store' },
    })
  })
}
