/**
 * The SongSelect bookmarklet.
 *
 * importFromSongSelect is the bookmarklet itself. It runs on a SongSelect song
 * page, not in Chordless, and is turned into a javascript: URL from its own
 * source (Function.prototype.toString), so it must be self-contained: no
 * imports, no references to anything outside the function. It uses the browser
 * through `page` (the window), so tests can pass a stand-in.
 *
 * It opens Chordless's /import-song in the tab named 'chordless' (reusing one
 * this SongSelect tab opened before), fetches the song's ChordPro in its original key meanwhile
 * (using the user's SongSelect login), then the song's lead sheet in the same key, for its
 * melody range (docs/RANGE.md), waits for CHORDLESS_READY, and posts CHORDLESS_IMPORT, or
 * CHORDLESS_IMPORT_FAILED if the download failed, or SongSelect has neither a ChordPro nor lyrics for the song (with
 * lyrics only, it posts the song's details for Chordless to make a chart of). A lead sheet that cannot be had never stops
 * the song: the import goes without it. See song-import.ts.
 *
 * If SongSelect says the person is not authorized (not logged in), the tab opened for Chordless is closed
 * again and the person is told, on the SongSelect page, to log in: there is no import to show. (The tab is
 * opened first because only the click may open one; whether they are logged in is not known until the download.)
 */
/**
 * The parts of the SongSelect page's window the bookmarklet uses. The real window satisfies
 * this, and so can a test's stand-in.
 */
export interface SongSelectPage {
  location: { href: string }
  document: {
    querySelector(selector: string): { textContent: string | null; value?: string } | null
  }
  alert(message: string): void
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void
  removeEventListener(type: 'message', listener: (event: MessageEvent) => void): void
  open(
    url: string,
    name: string
  ): { postMessage(message: unknown, origin: string): void; close?(): void } | null
  fetch(
    url: string,
    init: RequestInit
  ): Promise<{
    ok: boolean
    status: number
    json(): Promise<{ payload?: unknown }>
    arrayBuffer(): Promise<ArrayBuffer>
  }>
  setTimeout(handler: () => void, ms: number): unknown
}

export async function importFromSongSelect(
  chordlessUrl: string,
  page: SongSelectPage = window
): Promise<void> {
  if (!page.location.href.includes('songselect.ccli.com')) {
    page.alert('Please navigate to a SongSelect song page first.')
    return
  }
  const urlMatch = page.location.href.match(/\/songs\/(\d+)/)
  if (!urlMatch) {
    page.alert('❌ Could not extract song number from URL')
    return
  }
  const songNumber = urlMatch[1]
  const slug = page.location.href.match(/\/songs\/\d+\/([^/?#]+)/)?.[1] ?? ''
  const title = page.document.querySelector('h1')?.textContent?.trim()
  // The key picked on the chord sheet page (there is none elsewhere; the page text has other "Key:"
  // lines in it, the videos', which are not the song's). The chart is not asked for in it: with no key
  // asked for SongSelect gives the song's own, which is what the library keeps. The picked one goes
  // beside it, as the key to start from when the song is added to a setlist.
  const pickedKey = page.document.querySelector('#ChordSheetTransposeKeySelectInput')?.value

  // Listen before opening: the import page says it's ready as soon as it loads
  let resolveReady: () => void
  const ready = new Promise<void>(resolve => {
    resolveReady = resolve
  })
  const onMessage = (event: MessageEvent) => {
    if (event.origin === chordlessUrl && event.data?.type === 'CHORDLESS_READY') resolveReady()
  }
  page.addEventListener('message', onMessage)

  // Open Chordless first, straight from the click: opening a tab after awaiting
  // the download isn't a user action any more, and browsers block it as a popup.
  // A tab named 'chordless' that this page opened before is reused.
  const tab = page.open(`${chordlessUrl}/import-song`, 'chordless')
  if (!tab) {
    page.removeEventListener('message', onMessage)
    page.alert('⚠️ Popup blocked. Please allow popups.')
    return
  }

  let message: unknown
  // (SongSelect answers a person who is not logged in with a status, or with a sentence as the chart)
  const isLoginProblem = (said: string) => /not\s+authori[sz]ed|log\s*in|sign\s*in/i.test(said)
  let loginNeeded = false
  try {
    const response = await page.fetch(
      `https://songselect.ccli.com/api/GetSongChordPro?songNumber=${songNumber}&style=Standard&columns=1`,
      { headers: { accept: '*/*', 'client-locale': 'en-GB' }, credentials: 'include' }
    )
    if (response.status === 401 || response.status === 403) {
      loginNeeded = true
      throw new Error(`SongSelect download refused: ${response.status}`)
    }
    if (!response.ok) throw new Error(`SongSelect download failed: ${response.status}`)
    let chordproText = (await response.json()).payload as string | undefined
    if (!chordproText?.trim()) throw new Error('Empty ChordPro file. Do you have access?')
    // SongSelect answers a song it has no ChordPro for with a sentence, as if it were the chart:
    // a chart has a directive ({title: …}) or a chord ([G]). Then the song's lyrics, which its page
    // has, go to Chordless to be made into a chart (lyrics-chordpro.ts)
    let songDetails: { defaultKey?: string[]; lyrics?: unknown[] } | undefined
    if (!/\{\s*[a-z_]+\s*:/i.test(chordproText) && !/\[[A-G][^\]]*\]/.test(chordproText)) {
      const said = chordproText.trim().slice(0, 60)
      if (isLoginProblem(said)) {
        loginNeeded = true
        throw new Error(`SongSelect said "${said}"`)
      }
      try {
        const details = await page.fetch(
          `https://songselect.ccli.com/api/GetSongDetails?songNumber=${songNumber}&slug=${slug}`,
          { headers: { accept: '*/*', 'client-locale': 'en-GB' }, credentials: 'include' }
        )
        if (details.ok) songDetails = (await details.json()).payload as typeof songDetails
      } catch {
        // no lyrics either: the error below
      }
      if (!songDetails?.lyrics?.length) {
        throw new Error(
          `SongSelect has no ChordPro chart for this song (it said "${said}"). ` +
            'Add the song by pasting its chart or choosing a file.'
        )
      }
      chordproText = ''
    }
    // (a lyrics-only chart is made with the song's default key)
    const chartKey: string | undefined =
      chordproText.match(/\{key:\s*([^}\s]+)\s*\}/i)?.[1] ?? songDetails?.defaultKey?.[0]

    // The lead sheet, in the same key, so its notes are in the chart's key. It is the PDF itself,
    // or JSON with the PDF in base64 as its payload, like the ChordPro; anything else is no lead sheet
    let leadSheet: ArrayBuffer | undefined
    // Whether SongSelect has no lead sheet for the song, which is not a download that failed: then the song has to wait for it.
    // (as it answers a song with no ChordPro: "no chordPro for this song"; or that there is no such page)
    let lacksSheet = false
    if (chartKey) {
      try {
        const lead = await page.fetch(
          `https://songselect.ccli.com/api/GetSongLeadPdf?songNumber=${songNumber}&transposeKey=${encodeURIComponent(chartKey)}&octave=0&noteSize=0&orientation=portrait&paperSize=A4&activityType=downloaded&renderer=pipeline`,
          { headers: { accept: '*/*', 'client-locale': 'en-GB' }, credentials: 'include' }
        )
        lacksSheet = lead.status === 404
        if (lead.ok) {
          let bytes = new Uint8Array(await lead.arrayBuffer())
          const isPdf = (data: Uint8Array) => String.fromCharCode(...data.slice(0, 4)) === '%PDF'
          if (!isPdf(bytes)) {
            const payload = JSON.parse(new TextDecoder().decode(bytes)).payload
            lacksSheet = /^\s*no\b.*\bfor this song\b/i.test(payload)
            bytes = Uint8Array.from(atob(payload), character => character.charCodeAt(0))
          }
          if (isPdf(bytes)) leadSheet = bytes.buffer as ArrayBuffer
        }
      } catch {
        // no lead sheet: the song is imported without a range
      }
    }
    message = {
      type: 'CHORDLESS_IMPORT',
      data: {
        chordproText,
        ...(songDetails && { songDetails }),
        metadata: {
          ccliNumber: songNumber,
          title,
          key: chartKey,
          // (always there, if only as null: a bookmark from before this has the chart in the picked key, and says nothing)
          pickedKey: pickedKey || null,
          ...(lacksSheet && { lacks: ['sheet'] }),
        },
        source: 'songselect',
        ...(leadSheet && { leadSheet }),
      },
    }
  } catch (error) {
    if (loginNeeded) {
      // Nothing for Chordless to show: close the tab opened for it, and tell the person here
      page.removeEventListener('message', onMessage)
      tab.close?.()
      page.alert('Please log in to SongSelect, then try the Chordless bookmarklet again.')
      return
    }
    // Tell the import page, so it doesn't wait for a song that isn't coming
    message = {
      type: 'CHORDLESS_IMPORT_FAILED',
      data: { message: error instanceof Error ? error.message : String(error) },
    }
  }

  const timedOut = new Promise<string>(resolve => page.setTimeout(() => resolve('timeout'), 20000))
  const outcome = await Promise.race([ready, timedOut])
  page.removeEventListener('message', onMessage)
  if (outcome === 'timeout') {
    page.alert('⚠️ Timeout waiting for Chordless')
    return
  }
  tab.postMessage(message, chordlessUrl)
}

/**
 * The bookmarklet as a javascript: URL that imports into the Chordless at
 * `origin`. Fully percent-encoded, so pasting it into a bookmark's URL field
 * keeps its line breaks.
 */
export function bookmarkletUrl(origin: string): string {
  return `javascript:${encodeURIComponent(`(${importFromSongSelect})(${JSON.stringify(origin)})`)}`
}
