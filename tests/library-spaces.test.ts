/**
 * Which spaces the library lists songs from (library-spaces.ts), and the bar that switches them
 * (library-space-filter.ts).
 */
import { expect, fixture, html } from '@open-wc/testing'
import {
  LeftOutChangeEvent,
  type LibrarySpaceFilter,
  NoLeadSheetChangeEvent,
} from '../src/components/library-space-filter.ts'
import '../src/components/library-space-filter.ts'
import type { SongWithContent, Space } from '../src/js/data-types.ts'
import {
  filterByPlace,
  loadLeftOut,
  placeOf,
  placesOf,
  saveLeftOut,
  spacePlaces,
} from '../src/js/library/library-spaces.ts'
import { must } from './must.ts'

const { describe, it, afterEach } = window

const names = new Map([
  ['here', { id: 'here', label: 'Here' }],
  ['there', { id: 'there', label: 'There' }],
])
const own = { id: 'a', spaceId: 'here' } as SongWithContent
const theirs = { id: 'e', spaceId: 'there' } as SongWithContent
const shared = { id: 'b', source: { dbId: 'shared', label: 'Shared with me' } } as SongWithContent
const other = { id: 'c', source: { dbId: 'other', label: 'Other' } } as SongWithContent
const another = { id: 'd', source: { dbId: 'other', label: 'Other' } } as SongWithContent

describe('library places', () => {
  afterEach(() => localStorage.removeItem('library-places-left-out'))

  it('puts a song in its own space, or the database it came from', () => {
    expect(placeOf(own, names)).to.deep.equal({ id: 'here', label: 'Here' })
    expect(placeOf(shared, names)).to.deep.equal({ id: 'shared', label: 'Shared with me' })
    // (a song with no space, or one the names do not know, is in a place with no name)
    expect(placeOf({ id: 'z' } as SongWithContent, names)).to.deep.equal({ id: '', label: '' })
    expect(placeOf({ id: 'y', spaceId: 'gone' } as SongWithContent, names)).to.deep.equal({
      id: 'gone',
      label: '',
    })
  })

  it('makes a place of each Personal space and of each church, whichever of its teams the songs come through', () => {
    const space = (id: string, name: string, team?: Space['team']) =>
      ({ id, name, createdDate: 'x', modifiedDate: 'x', team }) as Space
    const places = spacePlaces([
      space('p', 'Personal'),
      space('a', 'Sunday', { id: 't1', role: 'writer', churchId: 'c1', churchName: 'Gateway' }),
      space('b', 'Youth', { id: 't2', role: 'writer', churchId: 'c1', churchName: 'Gateway' }),
      space('c', 'Events', { id: 't3', role: 'writer', churchId: 'c2' }),
    ])
    expect(places.get('p')).to.deep.equal({ id: 'p', label: 'Personal' })
    // (two teams of a church are one place, named for the church)
    expect(places.get('a')).to.equal(places.get('b'))
    expect(places.get('a')).to.deep.equal({ id: 'church:c1', label: 'Gateway' })
    // (a church whose name is not heard of yet is named for its team)
    expect(places.get('c')).to.deep.equal({ id: 'church:c2', label: 'Events' })
    const songs = [
      { id: '1', spaceId: 'a' },
      { id: '2', spaceId: 'b' },
      { id: '3', spaceId: 'p' },
    ] as SongWithContent[]
    expect(placesOf(songs, places).map(place => place.id)).to.deep.equal(['church:c1', 'p'])
  })

  it('lists the places songs are in, each once, as they come', () => {
    expect(
      placesOf([theirs, own, shared, other, another], names).map(place => place.id)
    ).to.deep.equal(['there', 'here', 'shared', 'other'])
    expect(placesOf([], names)).to.deep.equal([])
  })

  it('leaves out the songs of the places named, and gives back the same list for none', () => {
    const songs = [own, shared, other]
    expect(filterByPlace(songs, [], names)).to.equal(songs)
    expect(filterByPlace(songs, ['shared'], names)).to.deep.equal([own, other])
    expect(filterByPlace(songs, ['here', 'other'], names)).to.deep.equal([shared])
  })

  it('keeps what was left out, and forgets it when nothing is', () => {
    expect(loadLeftOut()).to.deep.equal([])
    saveLeftOut(['x', 'y'])
    expect(loadLeftOut()).to.deep.equal(['x', 'y'])
    saveLeftOut([])
    expect(localStorage.getItem('library-places-left-out')).to.equal(null)
  })

  it('reads nothing from what is stored but a list of ids', () => {
    localStorage.setItem('library-places-left-out', '{"a":1}')
    expect(loadLeftOut()).to.deep.equal([])
    localStorage.setItem('library-places-left-out', '["a", 3, "b"]')
    expect(loadLeftOut()).to.deep.equal(['a', 'b'])
    localStorage.setItem('library-places-left-out', 'not json')
    expect(loadLeftOut()).to.deep.equal([])
  })

  it('works when storage cannot be used', () => {
    const real = Storage.prototype.getItem
    const realSet = Storage.prototype.setItem
    Storage.prototype.getItem = () => {
      throw new Error('blocked')
    }
    Storage.prototype.setItem = () => {
      throw new Error('blocked')
    }
    try {
      expect(loadLeftOut()).to.deep.equal([])
      saveLeftOut(['x'])
    } finally {
      Storage.prototype.getItem = real
      Storage.prototype.setItem = realSet
    }
  })
})

describe('library-space-filter', () => {
  const here = { id: 'here', label: 'Here' }
  const places = [here, { id: 'shared', label: 'Shared with me' }]
  const buttons = (el: LibrarySpaceFilter) =>
    Array.from(el.shadowRoot?.querySelectorAll('button') ?? [])

  it('draws nothing for one place', async () => {
    const el = await fixture<LibrarySpaceFilter>(
      html`<library-space-filter .places=${[here]}></library-space-filter>`
    )
    expect(buttons(el)).to.have.length(0)
  })

  it('shows a button for each place, pressed unless it is left out', async () => {
    const el = await fixture<LibrarySpaceFilter>(
      html`<library-space-filter .places=${places} .leftOut=${['shared']}></library-space-filter>`
    )
    expect(buttons(el).map(button => button.textContent?.trim())).to.deep.equal([
      'Here',
      'Shared with me',
    ])
    expect(buttons(el).map(button => button.getAttribute('aria-pressed'))).to.deep.equal([
      'true',
      'false',
    ])
  })

  it('has a toggle for the songs with no lead sheet while there are any, or it is on, whatever the places', async () => {
    const el = await fixture<LibrarySpaceFilter>(
      html`<library-space-filter .places=${[here]} .sheetless=${3}></library-space-filter>`
    )
    const heard: boolean[] = []
    el.addEventListener(NoLeadSheetChangeEvent.type, event =>
      heard.push((event as NoLeadSheetChangeEvent).on)
    )
    const [toggle] = buttons(el)
    expect(must(toggle).textContent?.trim()).to.equal('No lead sheet (3)')
    expect(must(toggle).getAttribute('aria-pressed')).to.equal('false')
    must(toggle).click()
    el.onlySheetless = true
    el.sheetless = 0
    await el.updateComplete
    expect(must(buttons(el)[0]).getAttribute('aria-pressed')).to.equal('true')
    must(buttons(el)[0]).click()
    expect(heard).to.deep.equal([true, false])
    el.onlySheetless = false
    await el.updateComplete
    expect(buttons(el)).to.have.length(0)
  })

  it('says which places are left out once one is switched off, or on again', async () => {
    const el = await fixture<LibrarySpaceFilter>(
      html`<library-space-filter .places=${places} .leftOut=${['shared']}></library-space-filter>`
    )
    const heard: string[][] = []
    el.addEventListener(LeftOutChangeEvent.type, event =>
      heard.push((event as LeftOutChangeEvent).leftOut)
    )
    must(buttons(el)[0]).click()
    must(buttons(el)[1]).click()
    expect(heard).to.deep.equal([['shared', 'here'], []])
  })
})
