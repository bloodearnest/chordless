/** The page's calls for the songs waiting to be imported (src/js/import/song-imports.ts): what each asks of the Worker */
import { expect } from '@open-wc/testing'
import { songImports } from '../src/js/import/song-imports.ts'
import { installFakeAuthWorker, sessionFor } from './fake-auth-worker.ts'

const { it } = window

it('lists, adds to and removes the songs waiting, as the Worker takes them', async () => {
  const { worker, uninstall } = installFakeAuthWorker()
  worker.stored = {
    blob: '',
    metadata: { session: sessionFor('access') },
    updated_at: new Date().toISOString(),
  }
  const original = window.fetch
  const calls: { url: string; type: string | null; text: string }[] = []
  window.fetch = async (input, init) => {
    const { pathname, search } = new URL(String(input))
    calls.push({
      url: `${init?.method ?? 'GET'} ${pathname}${search}`,
      type: new Headers(init?.headers).get('Content-Type'),
      text: init?.body instanceof Blob ? await init.body.text() : '',
    })
    return Response.json({ imports: [{ id: 'one' }], import: { id: 'two' }, ok: true })
  }
  try {
    expect(await songImports.list()).to.deep.equal([{ id: 'one' }])
    const added = await songImports.add({
      part: 'chart',
      content: '[G]Héllo',
      name: 'x'.repeat(300),
      songSelect: { title: 'A & B', ccli: '12', pickedKey: 'A', lacks: ['sheet'] },
    })
    expect(added.id).to.equal('two')
    await songImports.add({
      part: 'sheet',
      content: new TextEncoder().encode('%PDF-').buffer as ArrayBuffer,
      into: 'one',
      songSelect: {},
    })
    await songImports.add({ part: 'chart', content: 'mine' })
    expect((await songImports.markOwn('one')).id).to.equal('two')
    await songImports.remove('one/two')
    expect(calls).to.deep.equal([
      { url: 'GET /api/v2/song-imports', type: null, text: '' },
      {
        url: `POST /api/v2/song-imports/files?name=${'x'.repeat(200)}&source=songselect&title=A+%26+B&ccli=12&pickedKey=A&lacks=sheet`,
        type: 'text/plain',
        text: '[G]Héllo',
      },
      {
        url: 'POST /api/v2/song-imports/files?import=one&source=songselect',
        type: 'application/pdf',
        text: '%PDF-',
      },
      { url: 'POST /api/v2/song-imports/files', type: 'text/plain', text: 'mine' },
      { url: 'PATCH /api/v2/song-imports/one', type: 'application/json', text: '' },
      { url: 'DELETE /api/v2/song-imports/one%2Ftwo', type: null, text: '' },
    ])
  } finally {
    window.fetch = original
    uninstall()
  }
})
