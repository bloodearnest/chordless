/**
 * Editing a chart as text (chart-editor.ts), opened from a variant in the song's details: what it says, what it refuses, and that nothing
 * typed is lost. What saving writes is in edited-chart.test.ts.
 */
import { expect, fixture, html } from '@open-wc/testing'
import type { ChartEditor } from '../src/components/chart-editor.ts'
import '../src/components/chart-editor.ts'
import type { SongEditor } from '../src/components/song-editor.ts'
import { type SongVersions, SongVersionsChangedEvent } from '../src/components/song-versions.ts'
import { ChartEditedEvent } from '../src/js/library/chart-edited.ts'
import '../src/components/song-versions.ts'
import type { SongRecord } from '../src/js/data-types.ts'
import { type ChordlessDB, openSpace } from '../src/js/db.ts'
import { createSong } from '../src/js/library/song-add.ts'
import { writeMusicXml } from '../src/js/score/score-musicxml.ts'
import { scoreRecord } from '../src/js/score/score-record.ts'
import { createSpace, deleteSpace, setSpaceReadOnly } from '../src/js/spaces/space.ts'
import { makeEntry, makeSetlist } from './builders.ts'
import { installFakeAuthWorker } from './fake-auth-worker.ts'
import { must } from './must.ts'
import { measure, melodyOf } from './score-build.ts'
import { A11Y, clearToasts, shownToast, suppressConsoleLogs, waitUntil } from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

const CHART = '{title: Amazing Grace}\n{key: G}\n\n{comment: Verse 1}\n[G]Amazing [C]grace'

describe('chart-editor', () => {
  let spaceId: string
  let db: ChordlessDB
  let song: SongRecord
  let list: SongVersions
  let edited: string[]

  beforeEach(async () => {
    spaceId = (await createSpace(`Editor ${crypto.randomUUID().slice(0, 8)}`)).id
    db = await openSpace(spaceId)
    song = await createSong(CHART, { importSource: 'songselect' }, db)
    edited = []
  })
  afterEach(async () => {
    clearToasts()
    sessionStorage.clear()
    list?.remove()
    db.db?.close()
    await deleteSpace(spaceId)
  })

  const inList = (selector: string) => [
    ...must(list.shadowRoot).querySelectorAll<HTMLElement>(selector),
  ]
  const editor = () =>
    must(inList('song-editor')[0]?.shadowRoot?.querySelector<ChartEditor>('chart-editor'))
  const $ = <T extends HTMLElement>(selector: string) =>
    must(editor().shadowRoot).querySelector<T>(selector)
  const text = () => (editor().shadowRoot?.textContent ?? '').replace(/\s+/g, ' ')
  const isOpen = () => Boolean(editor()._modal.value?.open)

  /** The song's variants, as its details list them */
  async function open() {
    list = await fixture<SongVersions>(
      html`<song-versions .songId=${song.id} .db=${db}></song-versions>`
    )
    list.addEventListener(ChartEditedEvent.type, event =>
      edited.push((event as ChartEditedEvent).uuid)
    )
    await list._load()
    await list.updateComplete
  }
  /** Press "Edit chart" on the variant at this place in the list */
  async function edit(at = 0) {
    must(inList('.edit')[at]).click()
    // (it is asked what for, but of a variant that an edit made)
    const songEditor = () => inList('song-editor')[0] as SongEditor | undefined
    const asked = (selector: string) => [
      ...(songEditor()?.shadowRoot?.querySelectorAll<HTMLElement>(selector) ?? []),
    ]
    await waitUntil(() => isOpen() || asked('.go').length > 0, 'the question, or the editor')
    if (!isOpen()) {
      must(asked('.what input')[1]).click()
      await songEditor()?.updateComplete
      must(asked('.go')[0]).click()
    }
    await waitUntil(isOpen, 'the editor to open')
    await editor().updateComplete
  }
  async function type(value: string, selector = 'textarea') {
    const field = must($<HTMLInputElement>(selector))
    field.value = value
    field.dispatchEvent(new Event('input'))
    await editor().updateComplete
  }
  const save = () => must($('.save')).click()

  it('opens a variant’s chart, and saves the changes as a variant with a name', async () => {
    await open()
    let changed = 0
    list.addEventListener(SongVersionsChangedEvent.type, () => changed++)
    await edit()
    expect($<HTMLTextAreaElement>('textarea')?.value).to.equal(CHART)
    expect(text()).to.contain('The chart is in G. Your changes are saved as a new version')
    expect(text()).to.not.contain('no sheet music')
    // (with nothing changed there is nothing to save)
    expect($<HTMLButtonElement>('.save')?.disabled).to.equal(true)
    await expect(editor()).to.be.accessible(A11Y)

    await type(CHART.replace('[C]', '[Am]'))
    await type('Evening', '.name input')
    save()
    await waitUntil(() => edited.length === 1, 'it to be saved')
    expect(isOpen()).to.equal(false)
    const variants = await db.getSongVariants(song.id)
    const mine = must(variants.find(({ uuid }) => uuid === edited[0]))
    expect(mine).to.include({ variantLabel: 'Evening', isDefault: false })
    expect(shownToast()?.message).to.equal('Saved as Evening.')
    await waitUntil(() => inList('.edit').length === 2, 'the list to have it')
    // (the list is drawn before the change is told of)
    await waitUntil(() => changed === 1, 'the change to be told of, once')

    // Undo: the page is told to show the one there was
    must(shownToast()?.action).run()
    await waitUntil(() => edited.length === 2, 'it to be undone')
    expect(edited[1]).to.equal(song.uuid)
    await waitUntil(() => inList('.edit').length === 1, 'the list to be as it was')
  })

  it('can make it the default, and calls it "Edited" when it is given no name', async () => {
    await open()
    await edit()
    await type(CHART.replace('[C]', '[Am]'))
    await type('  ', '.name input')
    must($<HTMLInputElement>('.default input')).click()
    save()
    await waitUntil(() => edited.length === 1, 'it to be saved')
    expect(must(await db.getSong(must(edited[0])))).to.include({
      variantLabel: 'Edited',
      isDefault: true,
    })

    // Edited again, it is that variant that changes, and there is no asking whether to make it the default
    await waitUntil(() => inList('.edit').length === 2, 'the list to have it')
    await edit(0)
    expect(text()).to.contain('saved to this version')
    expect($('.default')).to.equal(null)
    await type(CHART.replace('[C]', '[D]'))
    save()
    await waitUntil(() => edited.length === 2, 'it to be saved again')
    expect(edited[1]).to.equal(edited[0])
  })

  it('is saved once however often Save is pressed, with who made it, and a chart with no key says none', async () => {
    const { worker, uninstall } = installFakeAuthWorker()
    const user = { name: 'Jo', email: 'jo@example.com' }
    worker.stored = { blob: '', metadata: { user } as never, updated_at: '' }
    try {
      song = await createSong('{title: Keyless}\n\nJust words', {}, db)
      await open()
      await edit()
      expect(text()).to.not.contain('The chart is in')
      await type('{title: Keyless}\n\nOther words')
      const form = must($<HTMLFormElement>('form'))
      form.requestSubmit()
      form.requestSubmit()
      await waitUntil(() => edited.length > 0, 'it to be saved')
      const variants = await db.getSongVariants(song.id)
      expect(variants).to.have.length(2)
      expect(variants.find(({ uuid }) => uuid === edited[0])?.importUser).to.equal('Jo')
    } finally {
      uninstall()
    }
  })

  it('says that the new variant will have no sheet music, where this one has', async () => {
    const xml = writeMusicXml(melodyOf(null, [measure(1, ['r:4'], { chords: [[0, 'G']] })]))
    await db.saveScore(scoreRecord(song.uuid, xml, 'G'))
    await open()
    await edit()
    expect(text()).to.contain('The new version will have no sheet music and no bar grid.')
  })

  it('refuses what is not a chart of the song, says why, and keeps what was typed', async () => {
    await open()
    await edit()
    for (const [typed, why] of [
      ['{title: Amazing Grace}\n{key: G}', 'no words or chords'],
      [CHART.replace('Amazing Grace', 'Other Song'), 'which song this is'],
      [CHART.replace('{key: G}\n', ''), 'needs its key, such as {key: G}'],
    ] as const) {
      await type(typed)
      save()
      await waitUntil(() => $('.error')?.textContent?.includes(why), why)
      expect($<HTMLTextAreaElement>('textarea')?.value).to.equal(typed)
      expect(isOpen()).to.equal(true)
    }
    expect(await db.getAllSongs()).to.have.length(1)
  })

  it('says so when it cannot be saved, and stays open', async () => {
    await open()
    await edit()
    await type(CHART.replace('[C]', '[Am]'))
    await db.deleteSong(song.uuid)
    save()
    await waitUntil(() => $('.error'), 'the reason')
    expect($('.error')?.textContent).to.contain('The chart could not be saved')
    expect(isOpen()).to.equal(true)
    await waitUntil(() => !$<HTMLButtonElement>('.save')?.disabled, 'it to be tried again')
  })

  it('does not lose what was typed when it is closed, and says nothing when there is nothing to lose', async () => {
    await open()
    await edit()
    must($('.cancel')).click()
    await waitUntil(() => !isOpen(), 'it to close')
    expect(shownToast()).to.equal(null)

    await edit()
    const typed = CHART.replace('[C]', '[Am]')
    await type(typed)
    must($('.cancel')).click()
    await waitUntil(() => shownToast(), 'the message')
    expect(shownToast()?.message).to.contain('not saved yet. Press Edit chart again')

    // Opened again, though the page was loaded again meanwhile
    list.remove()
    await open()
    await edit()
    expect($<HTMLTextAreaElement>('textarea')?.value).to.equal(typed)
    expect(text()).to.contain('These are the changes you had not saved.')
    must($('.again')).click()
    await editor().updateComplete
    expect($<HTMLTextAreaElement>('textarea')?.value).to.equal(CHART)
    must($('.cancel')).click()
    await edit()
    expect($('.resumed')).to.equal(null)
  })

  it('forgets what was typed over a chart that has changed since, and goes on where it cannot be kept', async () => {
    await open()
    await edit()
    await type(CHART.replace('[C]', '[Am]'))
    must($('.cancel')).click()
    const other = CHART.replace('[C]', '[D]')
    await db.saveChordPro({ id: song.chordproFileId, content: other, contentHash: 'other' })
    await edit()
    expect($<HTMLTextAreaElement>('textarea')?.value).to.equal(other)

    const { setItem } = Storage.prototype
    Storage.prototype.setItem = () => {
      throw new Error('full')
    }
    try {
      await type(CHART)
    } finally {
      Storage.prototype.setItem = setItem
    }
    expect($<HTMLTextAreaElement>('textarea')?.value).to.equal(CHART)
  })

  it('says what a changed key line means, before it is saved', async () => {
    await open()
    await edit()
    await type(CHART.replace('{key: G}', '{key: A}'))
    await waitUntil(() => $('.new-key'), 'the note')
    expect($('.new-key')?.textContent).to.contain('from G to A. That does not move the chords')
    await type(CHART)
    await waitUntil(() => !$('.new-key'), 'the note to go')
  })

  describe('with a page that does more with it', () => {
    const also = (what: ChartEditedEvent['also']) =>
      list.addEventListener(ChartEditedEvent.type, event => {
        if ((event as ChartEditedEvent).from) (event as ChartEditedEvent).also = what
      })
    async function saveOne() {
      await edit()
      await type(CHART.replace('[C]', '[Am]'))
      save()
      await waitUntil(() => edited.length === 1, 'it to be saved')
    }

    it('says what came of it, and undoes both, that first', async () => {
      await open()
      const done: string[] = []
      also(
        Promise.resolve({
          said: 'This setlist plays it now.',
          undo: async () => void done.push(`setlist, with ${edited.length}`),
        })
      )
      await saveOne()
      await waitUntil(() => shownToast()?.message.includes('plays it now'), 'the message')
      expect(shownToast()?.message).to.equal('Saved as Edited. This setlist plays it now.')
      must(shownToast()?.action).run()
      await waitUntil(() => edited.length === 2, 'it to be undone')
      expect(done).to.deep.equal(['setlist, with 1'])
    })

    it('undoes that too when it was undone before it was done', async () => {
      await open()
      let finish: (more: { said: string; undo: () => Promise<void> }) => void = () => {}
      also(new Promise(resolve => (finish = resolve)))
      await saveOne()
      must(shownToast()?.action).run()
      await waitUntil(() => edited.length === 2, 'it to be undone')
      let undone = 0
      finish({ said: 'x', undo: async () => void undone++ })
      await waitUntil(() => undone === 1, 'that to be undone')
    })

    it('says so when that fails, with the chart saved', async () => {
      await open()
      const failing = Promise.reject(new Error('no'))
      failing.catch(() => {})
      also(failing)
      await saveOne()
      await waitUntil(() => shownToast()?.message.startsWith("Couldn't change"), 'the failure')
      expect(await db.getAllSongs()).to.have.length(2)
    })
  })

  it('says how many setlists to come play another variant than the new default', async () => {
    await db.saveSetlist(
      makeSetlist({
        id: 'soon',
        date: '2999-01-01',
        songs: [makeEntry({ songId: song.id, songUuid: song.uuid })],
      })
    )
    await open()
    await edit()
    await type(CHART.replace('[C]', '[Am]'))
    must($<HTMLInputElement>('.default input')).click()
    save()
    await waitUntil(() => shownToast()?.message.includes('setlist to come'), 'the message')
    expect(shownToast()?.message).to.contain('1 setlist to come plays another version')
  })

  it('says so when the chart is not there to be edited, or an edit cannot be undone', async () => {
    await open()
    await editor().edit({ ...song, chordproFileId: 'gone' }, db)
    expect(shownToast()?.message).to.equal('Could not open the chart.')
    expect(isOpen()).to.equal(false)

    clearToasts()
    await edit()
    await type(CHART.replace('[C]', '[Am]'))
    save()
    await waitUntil(() => shownToast()?.action, 'the offer to undo it')
    const { action } = must(shownToast())
    await db.deleteSong(must(edited[0]))
    must(action).run()
    await waitUntil(
      () => shownToast()?.message === 'Could not undo the change to the chart.',
      'the failure'
    )
  })

  it('is not offered to somebody who may only read the library', async () => {
    await setSpaceReadOnly(spaceId, true)
    await open()
    expect(inList('.rename')).to.have.length(1)
    expect(inList('.edit')).to.have.length(0)
  })
})
