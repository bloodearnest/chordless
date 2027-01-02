// The Worker's list of songs waiting to be imported, for the browser tests: kept in the page, as a real one is on the server. A chart's title
// is read from it, or is its file's name; a PDF is no lead sheet of any song here.
import type { Page } from '@playwright/test'
import { openApp } from './fixtures.ts'
import { keepSignIn } from './held-import.ts'

/** Sign in, with a list that is empty and takes ChordPro charts. The page is to be opened after it */
export async function withWaitingSongs(page: Page): Promise<void> {
  const answers = () => {
    const KEPT = 'test:waiting-songs'
    type Kept = { import: { id: string; title: string }; chordpro: string; musicxml: null }
    const read = () => JSON.parse(sessionStorage.getItem(KEPT) ?? '[]') as Kept[]
    const write = (songs: Kept[]) => sessionStorage.setItem(KEPT, JSON.stringify(songs))
    const real = window.fetch
    window.fetch = async (input, init) => {
      const { pathname, searchParams } = new URL(
        input instanceof Request ? input.url : input,
        location.href
      )
      // (the Worker cannot be asked whether the session has ended, so the sign-in stays: `confirmSession`)
      if (pathname === '/session/cookie') return Response.json({}, { status: 503 })
      if (pathname === '/api/v2/song-imports')
        return Response.json({ imports: read().map(song => song.import) })
      if (pathname === '/api/v2/song-imports/files') {
        const file = init?.body as Blob
        if (file.type === 'application/pdf')
          return Response.json(
            { error: 'That PDF has no lead sheet in it that can be read' },
            { status: 422 }
          )
        const chordpro = await file.text()
        const name = searchParams.get('name')
        const title =
          /\{title:\s*([^}]+)\}/.exec(chordpro)?.[1] ?? name?.replace(/\.[^.]+$/, '') ?? 'Untitled'
        const id = `01TEST${String(read().length).padStart(20, '0')}`
        const key = /\{key:\s*([^}]+)\}/.exec(chordpro)?.[1] ?? null
        const waiting = {
          id,
          version: 1,
          createdAt: '',
          expiresAt: '',
          title,
          ccli: null,
          songSelect: false,
          pickedKey: null,
          lacks: [],
          chart: { key, name },
          sheet: null,
        }
        write([{ import: waiting, chordpro, musicxml: null }, ...read()])
        return Response.json({ import: waiting, joined: false })
      }
      const id = /^\/api\/v2\/song-imports\/(\w+)$/.exec(pathname)?.[1]
      if (id && init?.method === 'DELETE') {
        write(read().filter(song => song.import.id !== id))
        return Response.json({ ok: true })
      }
      if (id) return Response.json(read().find(song => song.import.id === id))
      return real(input, init)
    }
  }
  await openApp(page)
  // (on the page that is open too: signed in, it asks the Worker things, which knows no such session and would end it)
  await page.evaluate(answers)
  await page.addInitScript(answers)
  await keepSignIn(page)
}
