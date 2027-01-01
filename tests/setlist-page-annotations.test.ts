/**
 * The annotations on the setlist page (src/js/setlist/annotations-controller.ts): a request for the editor from
 * a spot on a chart opens it, and what it answers is kept where the annotation's kind says and drawn.
 * How the editor looks is in annotation-editor.test.ts; a tap becoming a request in chart-annotations-display.test.ts.
 */
import { expect } from '@open-wc/testing'
import type { AnnotationEditor } from '../src/components/annotation-editor.ts'
import type { SongBar } from '../src/components/song-bar.ts'
import type { SongDisplay } from '../src/components/song-display.ts'
import { AnnotationRequestEvent, type SongSection } from '../src/components/song-section.ts'
import type { ChartAnnotation, SharedChartAnnotation } from '../src/js/data-types.ts'
import {
  loadSetlistAnnotations,
  SetlistStateTakenEvent,
  saveSetlistAnnotations,
} from '../src/js/setlist/local-state.ts'
import { makeAnnotation, makeEntry } from './builders.ts'
import { must, useSetlistPage } from './setlist-page-harness.ts'
import { clearToasts, shownToast, waitUntil } from './test-helpers.ts'

const { describe, it, afterEach } = window

describe('the setlist page: annotations', () => {
  const rig = useSetlistPage()
  afterEach(async () => {
    clearToasts()
  })

  const display = (index = 0) => must(rig.$<SongDisplay>(`#song-${index} song-display`))
  const section = (index = 0, songIndex = 0) =>
    must(display(songIndex).shadowRoot?.querySelectorAll<SongSection>('song-section')[index])
  /** The annotations drawn on a song, in its sections and above them */
  const annotationElements = (index = 0) => {
    const root = must(display(index).shadowRoot)
    return [
      ...root.querySelectorAll('.song-annotations .annotation'),
      ...Array.from(root.querySelectorAll<SongSection>('song-section')).flatMap(each => [
        ...(each.shadowRoot?.querySelectorAll('.annotation') ?? []),
      ]),
    ]
  }
  const shown = (index = 0) =>
    annotationElements(index).map(each => ({
      text: each.textContent,
      shared: each.classList.contains('shared'),
    }))
  const firstAnnotationId = () =>
    must(annotationElements()[0]).getAttribute('data-annotation-id') as string

  /** What a tap in edit mode asks for, from the song's section */
  type Where = ConstructorParameters<typeof AnnotationRequestEvent>[1]
  function ask(where: Where, { song = 0, sectionIndex = 0 } = {}, annotationId?: string) {
    const target = section(sectionIndex, song)
    target.dispatchEvent(
      new AnnotationRequestEvent({ songIndex: song, sectionIndex }, where, target, annotationId)
    )
  }

  const editor = () => must(rig.root.querySelector<AnnotationEditor>('annotation-editor'))
  const editorRoot = () => must(editor().shadowRoot)

  /** Wait for the editor to be open, and do something in it */
  async function inEditor(use: (root: ShadowRoot) => void) {
    await waitUntil(
      () =>
        rig.root
          .querySelector<AnnotationEditor>('annotation-editor')
          ?.shadowRoot?.querySelector('dialog')?.open,
      'the editor opens'
    )
    use(editorRoot())
    await editor().updateComplete
  }
  const press = (root: ShadowRoot, label: string) => {
    const button = Array.from(root.querySelectorAll('button')).find(
      each => each.textContent?.trim() === label
    )
    must(button).click()
  }
  const choose = (root: ShadowRoot, label: string) => {
    const radio = Array.from(root.querySelectorAll('label'))
      .find(each => each.textContent?.trim() === label)
      ?.querySelector('input')
    must(radio).click()
  }
  const write = (root: ShadowRoot, text: string) => {
    const field = must(root.querySelector('textarea'))
    field.value = text
    field.dispatchEvent(new Event('input'))
  }
  /** Make an annotation on a spot and wait until it is drawn */
  async function make(
    where: Where,
    text: string,
    use: (root: ShadowRoot) => void = () => {},
    at?: Parameters<typeof ask>[1]
  ) {
    ask(where, at)
    await inEditor(root => {
      write(root, text)
      use(root)
      press(root, 'Done')
    })
    await waitUntil(() => !editorRoot().querySelector('dialog')?.open)
    await rig.flush()
  }

  const line = { place: 'line' as const, line: 0 }

  /** Draw every song, as the page does those near the one in view */
  async function drawAll() {
    for (let index = 0; index < rig.page.songs.length; index++) await rig.page._drawSong(index)
    await rig.flush()
  }

  it('shows the rest where one cannot be read, and leaves that one in the setlist when another is changed', async () => {
    const broken = [
      null,
      { id: 'half', anchor: { kind: 'song' } },
    ] as unknown as SharedChartAnnotation[]
    const setlist = await rig.open(1, {
      songs: [
        makeEntry({
          order: 0,
          songId: rig.songs[0].id,
          songUuid: rig.songs[0].uuid,
          key: 'G',
          annotations: [
            ...broken,
            makeAnnotation('good', { kind: 'song' }) as SharedChartAnnotation,
          ],
        }),
      ],
    })
    expect(shown()).to.have.length(1)
    expect(section().lines).to.have.length(1)

    ask({ place: 'song' }, {}, 'good')
    await inEditor(root => {
      write(root, 'changed')
      press(root, 'Done')
    })
    await waitUntil(() => shown()[0]?.text === 'changed', 'the change to be drawn')
    const kept = async () =>
      must(must(await rig.db.getSetlist(setlist.id)).songs[0]).annotations as unknown[]
    await waitUntil(async () => (await kept()).length === 3 && JSON.stringify(await kept()).includes('changed'), 'it to be kept') // biome-ignore format: one line
    expect((await kept()).slice(0, 2)).to.deep.equal(broken)
  })

  it('opens the editor on a line, and keeps an annotation as the user’s own, for this setlist, where it is drawn', async () => {
    const setlist = await rig.open(2)
    ask(line)
    await inEditor(root => {
      expect(root.querySelector('h2')?.textContent).to.contain('New cue on “Amazing grace”')
      write(root, 'softly')
      press(root, 'Done')
    })
    await rig.flush()

    expect(shown()).to.deep.equal([{ text: 'softly', shared: false }])
    const annotations = loadSetlistAnnotations(setlist.id, {
      songId: rig.songs[0].id,
      songUuid: rig.songs[0].uuid,
    })
    expect(annotations).to.have.length(1)
    expect(annotations[0].anchor).to.include({ kind: 'text', line: 0, lineText: 'Amazing grace' })
    // Not in the setlist, which is shared
    expect(must(await rig.db.getSetlist(setlist.id)).songs[0].annotations).to.equal(undefined)
  })

  it('keeps the user’s own annotation when another song of the page is not there', async () => {
    const setlist = await rig.open(2)
    ask(line)
    rig.page.songs[1] = undefined as never
    await inEditor(root => {
      write(root, 'softly')
      press(root, 'Done')
    })
    await rig.flush()
    const ref = { songId: rig.songs[0].id, songUuid: rig.songs[0].uuid }
    expect(loadSetlistAnnotations(setlist.id, ref)).to.have.length(1)
  })

  it('keeps an annotation for everyone in the setlist, without drawing the page again', async () => {
    const setlist = await rig.open(2)
    const before = display()
    await make({ place: 'title' }, 'all in', root => choose(root, 'Everyone'))

    expect(display()).to.equal(before)
    expect(shown()).to.deep.equal([{ text: 'all in', shared: true }])
    const saved = must(await rig.db.getSetlist(setlist.id)).songs[0]
      .annotations as SharedChartAnnotation[]
    expect(saved.map(annotation => [annotation.anchor, annotation.body])).to.deep.equal([
      [
        { kind: 'section', label: 'Verse 1', nth: 0, sectionHead: 'Amazing grace' },
        { kind: 'text', text: 'all in' },
      ],
    ])
    expect(must(rig.page.currentSetlist).songs[0].annotations).to.have.length(1)
  })

  it('keeps an annotation on the whole song, for this setlist, above the sections', async () => {
    const first = rig.songs[0]
    const entry = (order: number) =>
      makeEntry({ order, songId: first.id, songUuid: first.uuid, key: 'G' })
    await rig.open(0, { songs: [entry(0), entry(1)] })
    await make({ place: 'song' }, 'capo 2')

    expect(
      Array.from(
        display(0).shadowRoot?.querySelectorAll('.song-annotations .annotation') ?? []
      ).map(each => each.textContent)
    ).to.deep.equal(['capo 2'])
    // (the same song again in the setlist is another place for it: it has its own)
    expect(shown(1)).to.deep.equal([])
  })

  it('shows what an email said of the song as one for everyone, which can be changed or deleted', async () => {
    const [first, second] = rig.songs
    const entry = (song: typeof first, order: number, notes: string) =>
      makeEntry({ order, songId: song.id, songUuid: song.uuid, key: 'G', notes })
    const setlist = await rig.open(0, {
      songs: [entry(first, 0, 'V1 - C\nPiano intro'), entry(second, 1, 'Quietly')],
    })
    const stored = async (index: number) =>
      must(must(await rig.db.getSetlist(setlist.id)).songs[index])
    expect(shown(0)).to.deep.equal([{ text: 'V1 - C\nPiano intro', shared: true }])

    ask({ place: 'song' }, {}, firstAnnotationId())
    await inEditor(root => {
      write(root, 'V1 - C - V2')
      press(root, 'Done')
    })
    await waitUntil(async () => (await stored(0)).notes === '')
    expect((await stored(0)).annotations?.map(each => each.body.text)).to.deep.equal([
      'V1 - C - V2',
    ])

    const id = must(annotationElements(1)[0]).getAttribute('data-annotation-id') as string
    ask({ place: 'song' }, { song: 1 }, id)
    await inEditor(root => press(root, 'Delete'))
    await waitUntil(async () => (await stored(1)).notes === '')
    expect((await stored(1)).annotations).to.equal(undefined)
    expect(shown(1)).to.deep.equal([])
  })

  it('makes one on the whole song for everyone, with no choice, and leaves someone’s own from before as it is', async () => {
    const setlist = await rig.open(1)
    const song = { songId: rig.songs[0].id, songUuid: rig.songs[0].uuid }
    saveSetlistAnnotations(setlist.id, song, [makeAnnotation('before', { kind: 'song' })], [song])
    await rig.page.renderSetlist(setlist.id)
    await drawAll()
    const choices = (root: ShadowRoot) => root.querySelectorAll('input[type="radio"]').length
    await make({ place: 'song' }, 'quiet start', root => expect(choices(root)).to.equal(0))
    const shared = async () =>
      must(await rig.db.getSetlist(setlist.id)).songs[0].annotations?.map(each => each.body.text)
    await waitUntil(async () => (await shared())?.length)
    expect(await shared()).to.deep.equal(['quiet start'])

    ask({ place: 'song' }, {}, 'before')
    await inEditor(root => {
      expect(choices(root)).to.equal(2)
      write(root, 'mine still')
      press(root, 'Done')
    })
    await waitUntil(() => shown().some(each => each.text === 'mine still'))
    expect(shown()).to.deep.include({ text: 'mine still', shared: false })
    expect(await shared()).to.deep.equal(['quiet start'])
  })

  it('offers the bar’s button until the song has an annotation for everyone, and again once that is deleted', async () => {
    await rig.open(2)
    rig.page.showSong(0, true)
    const bar = () => must(rig.$<SongBar>('#song-bar'))
    expect(bar().annotated).to.equal(false)
    // (one on a line is not on the song)
    await make(line, 'softly')
    expect(bar().annotated).to.equal(false)
    await make({ place: 'song' }, 'capo 2')
    await waitUntil(() => bar().annotated, 'the song to have its annotation')
    // (the next song has none)
    rig.page.showSong(1, true)
    await waitUntil(() => !bar().annotated, 'the next song to have none')
    rig.page.showSong(0, true)
    await waitUntil(() => bar().annotated, 'the song to have its annotation')

    const id = must(annotationElements().find(each => each.textContent === 'capo 2')).getAttribute(
      'data-annotation-id'
    ) as string
    ask({ place: 'song' }, {}, id)
    await inEditor(root => press(root, 'Delete'))
    await waitUntil(() => !bar().annotated, 'the button to be offered again')
    await waitUntil(() => shownToast()?.message === 'Note deleted', 'it to say so')
  })

  it('edits an annotation that is there, and moves it between kinds keeping its place', async () => {
    const setlist = await rig.open(1)
    await make(line, 'softly')
    const id = firstAnnotationId()
    expect(id).to.be.a('string')

    ask(line, {}, id)
    await inEditor(root => {
      expect(must(root.querySelector('textarea')).value).to.equal('softly')
      expect(root.querySelector('h2')?.textContent).to.contain('Cue on')
      write(root, 'very softly')
      choose(root, 'Everyone')
      press(root, 'Done')
    })
    await waitUntil(() => !editorRoot().querySelector('dialog')?.open)
    await rig.flush()

    expect(shown()).to.deep.equal([{ text: 'very softly', shared: true }])
    expect(
      loadSetlistAnnotations(setlist.id, { songId: rig.songs[0].id, songUuid: rig.songs[0].uuid })
    ).to.deep.equal([])
    expect(
      must(await rig.db.getSetlist(setlist.id)).songs[0].annotations?.map(
        annotation => annotation.id
      )
    ).to.deep.equal([id])
  })

  it('deletes an annotation, and puts it back with Undo', async () => {
    await rig.open(1)
    await make(line, 'softly')
    const id = firstAnnotationId()

    ask(line, {}, id)
    await inEditor(root => press(root, 'Delete'))
    await waitUntil(() => shown().length === 0)
    expect(shownToast()?.message).to.equal('Cue deleted')

    must(shownToast()?.action).run()
    await rig.flush()
    expect(shown()).to.deep.equal([{ text: 'softly', shared: false }])
  })

  it('puts nothing back with Undo once the setlist has been drawn again (a sync may have changed it)', async () => {
    const setlist = await rig.open(1)
    await make(line, 'softly')
    ask(line, {}, firstAnnotationId())
    await inEditor(root => press(root, 'Delete'))
    await waitUntil(() => shown().length === 0)
    const undo = must(shownToast()?.action)

    await rig.page.renderSetlist(setlist.id)
    await drawAll()
    undo.run()
    await rig.flush()
    expect(shown()).to.deep.equal([])
    expect(
      loadSetlistAnnotations(setlist.id, { songId: rig.songs[0].id, songUuid: rig.songs[0].uuid })
    ).to.deep.equal([])
  })

  it('makes no annotation of nothing, and none when cancelled, and deletes one whose text is cleared', async () => {
    await rig.open(1)
    await make(line, '   ')
    expect(shown()).to.deep.equal([])

    ask(line)
    await inEditor(root => {
      write(root, 'nope')
      press(root, 'Cancel')
    })
    await waitUntil(() => !editorRoot().querySelector('dialog')?.open)
    expect(shown()).to.deep.equal([])

    await make(line, 'softly')
    const id = firstAnnotationId()
    ask(line, {}, id)
    await inEditor(root => {
      write(root, '')
      press(root, 'Done')
    })
    await waitUntil(() => shown().length === 0)
  })

  it('says so, and keeps the annotations as they were, when an annotation could not be saved', async () => {
    await rig.open(1)
    const real = rig.page.setAnnotations.bind(rig.page)
    rig.page.setAnnotations = async () => {
      throw new Error('the disk is full')
    }
    try {
      await make(line, 'softly', root => choose(root, 'Everyone'))
      await waitUntil(() => shownToast()?.kind === 'error')
      expect(shownToast()?.message).to.contain("Couldn't save the cue")
      expect(shownToast()?.details).to.contain('the disk is full')
      expect(shown()).to.deep.equal([])
      // (on the whole song, it is a note)
      await make({ place: 'song' }, 'acoustic only')
      await waitUntil(() => shownToast()?.message.includes("Couldn't save the note"))
      expect(shown()).to.deep.equal([])
    } finally {
      rig.page.setAnnotations = real
    }
  })

  it('writes nothing for one that is left as it was', async () => {
    const setlist = await rig.open(1)
    await make(line, 'softly')
    const kept = () => localStorage.getItem(`state-${setlist.id}`)
    const before = kept()
    ask(line, {}, firstAnnotationId())
    await inEditor(root => press(root, 'Done'))
    await waitUntil(() => !editorRoot().querySelector('dialog')?.open)
    await rig.flush()
    expect(before).to.contain('softly')
    expect(kept()).to.equal(before)
  })

  it('does nothing for a song or a section that is not there, nor for a drawing', async () => {
    const setlist = await rig.open(1)
    expect(rig.page.annotations.chartAnnotations(9)).to.equal(null)
    // (the section is looked for as it is sent from: the page draws it again below)
    const send = (songIndex: number, sectionIndex: number, annotationId?: string) => {
      const target = section()
      target.dispatchEvent(
        new AnnotationRequestEvent(
          { songIndex, sectionIndex },
          { place: 'line', line: 0 },
          target,
          annotationId
        )
      )
    }
    send(9, 0)
    const ink: ChartAnnotation = {
      id: 'ink1',
      anchor: { kind: 'song' },
      body: { kind: 'ink', strokes: [], w: 1, h: 1 },
      modified: '',
    }
    saveSetlistAnnotations(
      setlist.id,
      { songId: rig.songs[0].id, songUuid: rig.songs[0].uuid },
      [ink],
      setlist.songs.map(entry => ({ songId: entry.songId, songUuid: entry.songUuid }))
    )
    await rig.page.renderSetlist(setlist.id)
    await drawAll()
    send(0, 0, 'ink1')
    await rig.flush()
    expect(rig.root.querySelector('annotation-editor')).to.equal(null)
    expect(shown()).to.deep.equal([])

    // (a line in a section the chart does not have is an annotation on the song, said of the line)
    send(0, 9)
    await inEditor(root => {
      expect(root.querySelector('h2')?.textContent).to.contain('this line')
      write(root, 'somewhere')
      press(root, 'Done')
    })
    await waitUntil(() => shown().length > 0)
    expect(shown()).to.deep.equal([{ text: 'somewhere', shared: false }])
  })

  it('names what an annotation is on: a title, a line, a bar, a section without a name', async () => {
    await rig.open(1)
    const heading = async (where: Where, at?: Parameters<typeof ask>[1]) => {
      ask(where, at)
      let text = ''
      await inEditor(root => {
        text = root.querySelector('h2')?.textContent ?? ''
        press(root, 'Cancel')
      })
      await waitUntil(() => !editorRoot().querySelector('dialog')?.open)
      return text
    }
    expect(await heading({ place: 'title' })).to.contain('“Verse 1”')
    expect(await heading({ place: 'song' })).to.equal('New note on this song')
    expect(await heading({ place: 'line', line: 0 })).to.contain('“Amazing grace”')
    expect(await heading({ place: 'line', line: 9 })).to.contain('this line')
    expect(await heading({ place: 'bar', bar: 0 })).to.contain('a bar of Verse 1')

    // (a section with no name is "this section")
    const first = must(rig.page.songs[0]).parsed.sections[0]
    const name = first.label
    first.label = null
    try {
      expect(await heading({ place: 'title' })).to.contain('this section')
      expect(await heading({ place: 'bar', bar: 0 })).to.contain('this bar')
    } finally {
      first.label = name
    }
  })

  it('draws every annotation, shared and the user’s own', async () => {
    await rig.open(1)
    await make({ place: 'title' }, 'team', root => choose(root, 'Everyone'))
    await make(line, 'mine')
    expect(shown().map(annotation => annotation.text)).to.have.members(['team', 'mine'])
  })

  it('reads the annotations of the setlist again when it is drawn again', async () => {
    const setlist = await rig.open(1)
    await make({ place: 'title' }, 'team', root => choose(root, 'Everyone'))
    await rig.page.renderSetlist(setlist.id)
    await drawAll()
    expect(shown()).to.deep.equal([{ text: 'team', shared: true }])
  })

  it('shows the user’s own annotations taken from another of their devices, staying on the song in view', async () => {
    const setlist = await rig.open(2, {}, { songIndex: 1 })
    const second = must(setlist.songs[1])
    await drawAll()
    expect(shown(1)).to.deep.equal([])
    // (what the sync takes: another setlist's says nothing to this page)
    saveSetlistAnnotations(setlist.id, second, [makeAnnotation('mine')], setlist.songs)
    window.dispatchEvent(new SetlistStateTakenEvent('another'))
    await rig.flush()
    expect(shown(1)).to.deep.equal([])
    const moves: number[] = []
    const navigateTo = rig.page.navigateTo.bind(rig.page)
    rig.page.navigateTo = (index, options) => {
      moves.push(index)
      return navigateTo(index, options)
    }
    window.dispatchEvent(new SetlistStateTakenEvent(setlist.id))
    await waitUntil(() => moves.length > 0, 'the setlist is drawn again')
    await drawAll()
    expect(shown(1)).to.deep.equal([{ text: 'mine', shared: false }])
    expect(moves[0]).to.equal(1)
  })

  it('stays on the overview when the user’s own state is taken there', async () => {
    const setlist = await rig.open(2)
    const moves: number[] = []
    const navigateTo = rig.page.navigateTo.bind(rig.page)
    rig.page.navigateTo = (index, options) => {
      moves.push(index)
      return navigateTo(index, options)
    }
    await rig.page.showTakenState(setlist.id)
    expect(moves).to.deep.equal([-1])
  })

  it('keeps a song’s annotations with it when it is moved, and edits them where it is now', async () => {
    const setlist = await rig.open(2)
    await make({ place: 'title' }, 'team', root => choose(root, 'Everyone'))
    await make({ place: 'title' }, 'mine')
    await rig.page.moveSong(0, 1)
    await drawAll()
    // (as when edit mode ends: each display is given its song's annotations again)
    await rig.page.sections.applyAll()
    await Promise.all([display(0).updateComplete, display(1).updateComplete])
    expect(shown(0)).to.deep.equal([])
    expect(shown(1).map(annotation => annotation.text)).to.have.members(['team', 'mine'])
    const stored = must(await rig.db.getSetlist(setlist.id)).songs
    expect(stored[0].annotations).to.equal(undefined)
    expect(stored[1].annotations?.map(annotation => annotation.body)).to.deep.equal([
      { kind: 'text', text: 'team' },
    ])

    // An edit after the move is the moved song's, and so is its Undo
    await make({ place: 'title' }, 'later', () => {}, { song: 1 })
    const id = must(annotationElements(1).find(each => each.textContent === 'team')).getAttribute(
      'data-annotation-id'
    ) as string
    ask({ place: 'title' }, { song: 1 }, id)
    await inEditor(root => press(root, 'Delete'))
    await waitUntil(() => shown(1).length === 2)
    // Shared annotations disappear before the save finishes and Undo becomes available.
    await waitUntil(() => !!shownToast()?.action)
    must(shownToast()?.action).run()
    await rig.flush()
    const again = must(await rig.db.getSetlist(setlist.id)).songs
    expect(again[0].annotations).to.equal(undefined)
    expect(again[1].annotations).to.have.length(1)

    await rig.page.renderSetlist(setlist.id)
    await drawAll()
    expect(shown(0)).to.deep.equal([])
    expect(shown(1).map(annotation => annotation.text)).to.have.members(['team', 'mine', 'later'])
  })

  it('lets the user share annotations unless the setlist was received, or they cannot edit the space', async () => {
    await rig.open(1)
    expect(await rig.page.access.mayShare()).to.equal(true)
    await rig.open(1, {
      received: { fileId: 'f', key: 'k', etag: 'e', expires: '2099-01-01' },
    })
    expect(await rig.page.access.mayShare()).to.equal(false)
  })

  it('keeps a shared annotation on a song with setAnnotations, which a sync then carries', async () => {
    const setlist = await rig.open(2)
    const annotation: ChartAnnotation & { body: { kind: 'text'; text: string } } = {
      id: 'n1',
      anchor: { kind: 'song' },
      body: { kind: 'text', text: 'hello' },
      modified: '',
    }
    await rig.page.setAnnotations(1, [annotation])
    expect(must(await rig.db.getSetlist(setlist.id)).songs[1].annotations).to.deep.equal([
      annotation,
    ])
    await rig.page.setAnnotations(1, [])
    expect('annotations' in must(await rig.db.getSetlist(setlist.id)).songs[1]).to.equal(false)
  })

  describe('when the chart is fixed', () => {
    /** The chart of the first song, with a line added above the one the annotations are on */
    async function addALineAbove() {
      const song = must(await rig.db.getSong(rig.songs[0].uuid))
      const chart = must(await rig.db.getChordPro(song.chordproFileId))
      await rig.db.saveChordPro({
        ...chart,
        content: chart.content.replace(
          '{comment: Verse 1}\n',
          '{comment: Verse 1}\nA brand new line\n'
        ),
      })
      return chart
    }
    const restore = async (chart: Awaited<ReturnType<typeof addALineAbove>>) =>
      rig.db.saveChordPro(chart)
    const ref = () => ({ songId: rig.songs[0].id, songUuid: rig.songs[0].uuid })

    it('follows its line, and the user’s own is kept up to date on this device', async () => {
      const setlist = await rig.open(1)
      await make(line, 'softly')
      const original = await addALineAbove()
      await rig.page.renderSetlist(setlist.id)
      await drawAll()

      expect(shown()).to.deep.equal([{ text: 'softly', shared: false }])
      const [kept] = loadSetlistAnnotations(setlist.id, ref())
      expect(kept.anchor).to.include({ kind: 'text', line: 1 })
      // and it finds its place for the chart as it is, not as it was
      await restore(original)
      await rig.page.renderSetlist(setlist.id)
      await drawAll()
      expect(loadSetlistAnnotations(setlist.id, ref())[0].anchor).to.include({ line: 0 })
    })

    it('shared with everyone is found the same way, and kept up to date by the one who can write when they finish editing', async () => {
      const setlist = await rig.open(1)
      await make(line, 'band drops', root => choose(root, 'Everyone'))
      await addALineAbove()
      await rig.page.renderSetlist(setlist.id)
      await drawAll()
      expect(shown()).to.deep.equal([{ text: 'band drops', shared: true }])

      // (finding it again writes nothing: the setlist is as it was)
      const stored = async () =>
        must(await rig.db.getSetlist(setlist.id)).songs[0].annotations?.[0]?.anchor
      expect(await stored()).to.include({ line: 0 })
      await rig.page.annotations.healShared()
      expect(await stored()).to.include({ line: 1 })
    })

    it('leaves a song that has not been read yet, and writes nothing', async () => {
      const setlist = await rig.open(1)
      await make(line, 'band drops', root => choose(root, 'Everyone'))
      const song = rig.page.songs[0]
      const parsed = song.parsed
      delete (song as { parsed?: unknown }).parsed
      try {
        await rig.page.annotations.healShared()
      } finally {
        song.parsed = parsed
      }
      expect(must(await rig.db.getSetlist(setlist.id)).songs[0].annotations).to.have.length(1)
    })

    it('says nothing, and carries on, when where an annotation is cannot be kept', async () => {
      const setlist = await rig.open(1)
      await make(line, 'band drops', root => choose(root, 'Everyone'))
      await addALineAbove()
      await rig.page.renderSetlist(setlist.id)
      const real = rig.page.setAnnotations.bind(rig.page)
      rig.page.setAnnotations = async () => {
        throw new Error('the disk is full')
      }
      try {
        await rig.page.annotations.healShared()
      } finally {
        rig.page.setAnnotations = real
      }
      expect(rig.errors.some(args => String(args[0]).includes('Could not keep where'))).to.equal(
        true
      )
      expect(shownToast()).to.equal(null)
    })

    it('shared with everyone is not written by one who cannot write the setlist', async () => {
      const entry = makeEntry({
        order: 0,
        songId: rig.songs[0].id,
        songUuid: rig.songs[0].uuid,
        key: 'G',
      })
      entry.annotations = [
        {
          id: 'a1',
          anchor: {
            kind: 'text',
            label: 'Verse 1',
            nth: 0,
            line: 0,
            offset: 8,
            before: 'Amazing ',
            after: 'grace',
          },
          body: { kind: 'text', text: 'from the leader' },
          modified: '',
        },
      ]
      await addALineAbove()
      const setlist = await rig.open(0, {
        songs: [entry],
        received: { fileId: 'f', key: 'k', etag: 'e', expires: '2099-01-01' },
      })
      expect(shown()).to.deep.equal([{ text: 'from the leader', shared: true }])
      await rig.page.annotations.healShared()
      const stored = must(await rig.db.getSetlist(setlist.id)).songs[0].annotations?.[0]
      expect(stored?.anchor).to.include({ line: 0 })
    })
  })
})
