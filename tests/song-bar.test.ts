/**
 * The bar under a song's header, in edit mode (song-bar.ts): a leader's structure, the song's annotation, and each person's way
 * of showing the song, capo, instrument pitch and pads, each a box opening a list
 */
import { expect, fixture, html } from '@open-wc/testing'
import { CapoChangeEvent, type CapoSelector } from '../src/components/capo-selector.ts'
import '../src/components/capo-selector.ts'
import {
  type SongBar,
  SongBarStructureEvent,
  SongBarVersionEvent,
} from '../src/components/song-bar.ts'
import '../src/components/song-bar.ts'
import { AnnotationRequestEvent } from '../src/components/song-section.ts'
import {
  PadSetChoiceEvent,
  SongDisplayChangeEvent,
} from '../src/components/song-settings-popover.ts'
import { must } from './must.ts'

const { describe, it, afterEach } = window

const v = { id: 'v', name: 'Verse 1', kind: 'verse' }
const c = { id: 'c', name: 'Chorus', kind: 'chorus' }

describe('song-bar', () => {
  afterEach(() => localStorage.removeItem('padset-selection'))

  const show = async (set: Partial<SongBar> = {}, capo = false) => {
    const element = await fixture<SongBar>(
      html`<song-bar edit-mode>${capo ? html`<capo-selector slot="capo" .value=${2} reference-key="G" edit-mode></capo-selector>` : ''}</song-bar>`
    )
    Object.assign(element, set)
    await element.updateComplete
    // (the slotted selectors are known once drawn)
    await element.updateComplete
    return element
  }
  const root = (element: SongBar) => must(element.shadowRoot)
  const box = (element: SongBar, name: string) =>
    must(root(element).querySelector<HTMLButtonElement>(`[data-menu="${name}"]`))
  const list = (element: SongBar, name: string) =>
    must(root(element).querySelector<HTMLElement>(`#menu-${name}`))
  const options = (element: SongBar, name: string) => [
    ...list(element, name).querySelectorAll<HTMLButtonElement>('[role="option"]'),
  ]
  const open = async (element: SongBar, name: string) => {
    box(element, name).click()
    await element.updateComplete
  }

  it('is there in edit mode only', async () => {
    const element = await show({ editMode: false })
    expect(getComputedStyle(element).display).to.equal('none')
    element.editMode = true
    await element.updateComplete
    expect(getComputedStyle(element).display).to.not.equal('none')
  })

  it('offers a leader the structure of a song with a form, and says when one is set', async () => {
    const element = await show({ leader: false, hasForm: true })
    expect(root(element).querySelector('[data-menu="structure"]')).to.equal(null)
    element.leader = true
    element.hasForm = false
    await element.updateComplete
    expect(root(element).querySelector('[data-menu="structure"]')).to.equal(null)
    element.hasForm = true
    await element.updateComplete
    expect(box(element, 'structure').classList.contains('set')).to.equal(false)
    expect(box(element, 'structure').getAttribute('aria-label')).to.equal('Song structure')
    element.structure = [
      { section: v, times: 1 },
      { section: c, times: 2 },
    ]
    await element.updateComplete
    expect(box(element, 'structure').classList.contains('set')).to.equal(true)
    expect(box(element, 'structure').getAttribute('aria-label')).to.equal(
      'Song structure: Verse 1 · Chorus ×2'
    )
    // (in short where there is room: a tablet)
    expect(box(element, 'structure').querySelector('.words')?.textContent).to.equal('V1 C ×2')
    let asked = 0
    element.addEventListener(SongBarStructureEvent.type, () => asked++)
    box(element, 'structure').click()
    expect(asked).to.equal(1)
  })

  it('offers the versions of a song that has another, and asks for them', async () => {
    const element = await show({ leader: false })
    expect(root(element).querySelector('[data-menu="version"]')).to.equal(null)
    element.hasVersions = true
    await element.updateComplete
    const button = box(element, 'version')
    expect(button.getAttribute('aria-label')).to.equal('Choose the version for this setlist')
    let asked = 0
    element.addEventListener(SongBarVersionEvent.type, () => asked++)
    button.click()
    expect(asked).to.equal(1)
  })

  it('asks for an annotation on the whole song, for anyone', async () => {
    const element = await show({ songIndex: 3 })
    const asked: AnnotationRequestEvent[] = []
    element.addEventListener(AnnotationRequestEvent.type, event =>
      asked.push(event as AnnotationRequestEvent)
    )
    box(element, 'annotation').click()
    expect(asked.map(event => [event.songIndex, event.sectionIndex, event.place])).to.deep.equal([
      [3, 0, 'song'],
    ])
  })

  it('says why a lead sheet the song has is not offered with its structure', async () => {
    const element = await show({ sheetUnavailable: true, sheetOtherOrder: true })
    await open(element, 'show')
    expect(options(element, 'show')[3]?.textContent?.replace(/\s+/g, ' ').trim()).to.equal(
      'Lead sheet Not with this song structure'
    )
  })

  it('shows how the song is shown, and offers the four ways, the lead sheet only where it has one', async () => {
    const element = await show({ display: 'chords', sheetUnavailable: true })
    expect(box(element, 'show').getAttribute('aria-label')).to.equal('Show: Chords')
    await open(element, 'show')
    expect(list(element, 'show').matches(':popover-open')).to.equal(true)
    expect(
      options(element, 'show').map(option => option.textContent?.replace(/\s+/g, ' ').trim())
    ).to.deep.equal([
      'Lyrics',
      'Chords',
      'Lyrics and chords',
      'Lead sheet No lead sheet for this song',
    ])
    expect(
      options(element, 'show').map(option => option.getAttribute('aria-selected'))
    ).to.deep.equal(['false', 'true', 'false', 'false'])
    expect(options(element, 'show')[3]?.disabled).to.equal(true)
    const chosen: string[] = []
    element.addEventListener(SongDisplayChangeEvent.type, event => chosen.push(event.display))
    // (the one chosen already: nothing)
    must(options(element, 'show')[1]).click()
    must(options(element, 'show')[0]).click()
    expect(chosen).to.deep.equal(['lyrics'])
    expect(list(element, 'show').matches(':popover-open')).to.equal(false)
  })

  it('keeps the keys in an open list: Esc closes it, the arrows move between its choices, none goes to the page', async () => {
    const element = await show()
    let heard = 0
    const hear = () => heard++
    document.addEventListener('keydown', hear)
    const key = (name: string) =>
      root(element).activeElement?.dispatchEvent(
        new KeyboardEvent('keydown', { key: name, bubbles: true, composed: true, cancelable: true })
      )
    const focused = () =>
      options(element, 'show').indexOf(root(element).activeElement as HTMLButtonElement)
    try {
      await open(element, 'show')
      // (opened on the one chosen: Lyrics and chords)
      expect(focused()).to.equal(2)
      key('ArrowUp')
      expect(focused()).to.equal(1)
      key('ArrowDown')
      key('ArrowDown')
      expect(focused()).to.equal(3)
      key('ArrowRight')
      expect(list(element, 'show').matches(':popover-open')).to.equal(true)
      key('Escape')
      expect(list(element, 'show').matches(':popover-open')).to.equal(false)
      expect(heard).to.equal(0)
      // (a key that is not the list's goes on)
      await open(element, 'show')
      key('a')
      expect(heard).to.equal(1)
    } finally {
      document.removeEventListener('keydown', hear)
    }
  })

  it('says "Mixed" where the song’s sections are shown different ways', async () => {
    const element = await show({ display: '' })
    expect(box(element, 'show').getAttribute('aria-label')).to.equal('Show: Mixed')
  })

  it('offers the pads only where they are on: the usual (named), each set, and one no longer there', async () => {
    const element = await show()
    expect(root(element).querySelector('[data-menu="pads"]')).to.equal(null)
    localStorage.setItem(
      'padset-selection',
      JSON.stringify({ id: 'a', name: 'Warm', spaceId: 's', spaceName: 'S' })
    )
    element.pads = true
    element.padSets = [
      { id: 'a', name: 'Warm' },
      { id: 'b', name: 'Cool' },
    ]
    element.padSetId = 'gone'
    await element.updateComplete
    expect(
      options(element, 'pads').map(option => option.textContent?.replace(/\s+/g, ' ').trim())
    ).to.deep.equal(['Your usual pads Warm', 'Warm', 'Cool', 'Not on this device'])
    expect(box(element, 'pads').getAttribute('aria-label')).to.equal('Pads: Not on this device')
    const chosen: Array<string | undefined> = []
    element.addEventListener(PadSetChoiceEvent.type, event => chosen.push(event.value))
    must(options(element, 'pads')[1]).click()
    must(options(element, 'pads')[0]).click()
    expect(chosen).to.deep.equal(['a', undefined])
  })

  it('offers the capo where it is on, through the page’s own selector, and shows it again when it changes', async () => {
    const element = await show({ capo: true }, true)
    const selector = must(element.querySelector<CapoSelector>('capo-selector'))
    expect(box(element, 'capo').textContent?.trim()).to.equal('2')
    expect(box(element, 'capo').getAttribute('aria-label')).to.contain('Capo:')
    const chosen: number[] = []
    selector.addEventListener(CapoChangeEvent.type, event => chosen.push(event.value))
    must(
      options(element, 'capo').find(option => option.textContent?.trim().startsWith('3'))
    ).click()
    expect(chosen).to.deep.equal([3])
    // (the page sets it: the box says so)
    selector.value = 3
    await selector.updateComplete
    await element.updateComplete
    expect(box(element, 'capo').textContent?.trim()).to.equal('3')
    // (turned off: not offered)
    element.capo = false
    await element.updateComplete
    expect(root(element).querySelector('[data-menu="capo"]')).to.equal(null)
  })
})
