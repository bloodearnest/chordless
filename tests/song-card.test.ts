import { expect, fixture, html } from '@open-wc/testing'
import { openDefaultSpace } from '../src/js/all-spaces.ts'
import '../src/components/song-card.ts'
import { KeyChangeEvent, type KeySelector } from '../src/components/key-selector.ts'
import {
  type SongCard,
  SongCardBpmChangeEvent,
  SongCardClickEvent,
  SongCardDeleteEvent,
  SongCardKeyChangeEvent,
  type SongCardSong,
  SongCardStructureEvent,
} from '../src/components/song-card.ts'

import { ChordProParser } from '../src/js/parser.ts'
import { must } from './must.ts'
import { sampleRecord } from './score-sample.ts'
import { nothingFor, waitUntil } from './test-helpers.ts'

const { describe, it } = window

describe('song-card', () => {
  const song = (over: Partial<SongCardSong> = {}): SongCardSong => ({
    title: 'Amazing Grace',
    artist: 'John Newton',
    metadata: { key: 'G', tempo: 90, timeSignature: '3/4' },
    ...over,
  })

  async function show(set: Partial<SongCard> = {}) {
    const card = await fixture<SongCard>(html`<song-card></song-card>`)
    Object.assign(card, set)
    await card.updateComplete
    return card
  }

  const part = (card: SongCard, name: string) => card.shadowRoot?.querySelector(`[part~="${name}"]`)
  const text = (card: SongCard, selector: string) =>
    card.shadowRoot?.querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim()

  describe('a song changed in two places', () => {
    it('is marked, with what to do about it, and an ordinary song is not', async () => {
      const card = await show({
        song: song({ libraryClash: { kind: 'chart', version: 3, found: 'now' } }),
      })
      expect(text(card, '.clash-mark')).to.equal('Changed in two places')
      expect(card.shadowRoot?.querySelector('.clash-mark')?.getAttribute('title')).to.contain(
        'Open it to choose'
      )
      const ordinary = await show({ song: song() })
      expect(ordinary.shadowRoot?.querySelector('.clash-mark')).to.equal(null)
    })
  })

  describe('what it shows', () => {
    it('says so when it has no song', async () => {
      expect(text(await show(), '.title')).to.equal('No song data')
    })

    it('shows the title, artist and what is known of the key, tempo and time', async () => {
      const card = await show({ song: song() })
      expect(text(card, '.title')).to.equal('Amazing Grace')
      expect(text(card, '.artist')).to.equal('John Newton')
      expect(text(card, '.meta')).to.equal('Key: G BPM: 90 Time: 3/4')
    })

    it('shows only the parts of the meta it has, and none with no metadata', async () => {
      expect(text(await show({ song: song({ metadata: { key: 'D' } }) }), '.meta')).to.equal(
        'Key: D'
      )
      expect(text(await show({ song: song({ metadata: null }) }), '.meta')).to.equal('')
    })

    it('does not say the unit twice when the chart gives the tempo as "61 bpm"', async () => {
      const card = await show({ song: song({ metadata: { key: 'E', tempo: '61 bpm' } }) })
      expect(text(card, '.meta')).to.equal('Key: E BPM: 61')
    })

    it('shows a setlist song in the key and at the tempo it is played in, not the chart’s', async () => {
      const card = await show({ song: song({ currentKey: 'A', currentBPM: 120 }) })
      expect(text(card, '.meta')).to.equal('Key: A BPM: 120 Time: 3/4')
    })

    it('leaves the artist out in a setlist, and for a song with none', async () => {
      const inSetlist = await show({ song: song(), variant: 'setlist' })
      expect(part(inSetlist, 'artist')).to.equal(null)
      expect(part(await show({ song: song({ artist: null }) }), 'artist')).to.equal(null)
    })

    it('names the version of the song, unless it is just the original', async () => {
      const named = await show({
        song: song({ variantLabel: 'Simon, capo 3' }),
        variant: 'setlist',
      })
      expect(text(named, '.variant-label')).to.equal('Simon, capo 3')
      expect(
        part(await show({ song: song({ variantLabel: 'Original' }) }), 'variant-label')
      ).to.equal(null)
      expect(part(await show({ song: song({ variantLabel: '' }) }), 'variant-label')).to.equal(null)
      expect(part(await show({ song: song() }), 'variant-label')).to.equal(null)
    })

    it('says "Original" where the song has other versions to tell it from, and marks a search in the name', async () => {
      const several = await show({ song: song({ variantLabel: 'Original', variantCount: 2 }) })
      expect(text(several, '.variant-label')).to.equal('Original')
      const unnamed = await show({ song: song({ variantLabel: '', variantCount: 2 }) })
      expect(text(unnamed, '.variant-label')).to.equal('Original')
      const alone = await show({ song: song({ variantLabel: 'Original', variantCount: 1 }) })
      expect(part(alone, 'variant-label')).to.equal(null)
      const searched = await show({ song: song({ variantLabel: 'Capo 3' }), search: 'capo' })
      expect(searched.shadowRoot?.querySelector('.variant-label mark')?.textContent).to.equal(
        'Capo'
      )
    })

    it('cleans the artist: the credit words go, and more than two become “et al”', async () => {
      expect(
        text(await show({ song: song({ artist: 'Words by John Newton; Music: Anon' }) }), '.artist')
      ).to.equal('John Newton, Anon')
      expect(text(await show({ song: song({ artist: 'A, B; C | D' }) }), '.artist')).to.equal(
        'A et al'
      )
      expect(text(await show({ song: song({ artist: ' ; ' }) }), '.artist')).to.equal('')
    })

    it('shows the song structure in a setlist’s edit mode: to set, or its sections in order; none with no form', async () => {
      const form = {
        v: 2,
        sections: [
          { id: 'v', name: 'Verse 1' },
          { id: 'c', name: 'Chorus' },
        ],
        structures: { sheet: null, chart: { steps: ['v', 'c'] }, edited: null },
        default: { structure: 'chart', by: 'code' },
      }
      const entry = { songUuid: 'u1' }
      const none = await show({
        song: song({ form, _setlistEntry: entry }),
        variant: 'setlist',
        editMode: true,
      })
      const button = () =>
        must(none.shadowRoot?.querySelector<HTMLButtonElement>('.structure-button'))
      expect(button().textContent).to.equal('Song structure')
      // (pressing it asks for the song's structure, and opens no song)
      let asked = 0
      let opened = 0
      none.addEventListener(SongCardStructureEvent.type, () => asked++)
      none.addEventListener(SongCardClickEvent.type, () => opened++)
      button().click()
      expect([asked, opened]).to.deep.equal([1, 0])

      const set = await show({
        song: song({ form, _setlistEntry: { ...entry, structure: { steps: ['v', 'c', 'c'] } } }),
        variant: 'setlist',
        editMode: true,
      })
      const summary = must(set.shadowRoot?.querySelector('.structure-button'))
      expect(summary.textContent).to.equal('Verse 1 · Chorus ×2')
      expect(summary.getAttribute('aria-label')).to.equal('Song structure: Verse 1 · Chorus ×2')

      // (not out of edit mode, nor for a song with no form)
      for (const card of [
        await show({ song: song({ form, _setlistEntry: entry }), variant: 'setlist' }),
        await show({ song: song({ _setlistEntry: entry }), variant: 'setlist', editMode: true }),
      ]) {
        expect(card.shadowRoot?.querySelector('.structure-button')).to.equal(null)
      }
    })

    it('shows the key to change in edit mode, from the minor keys for a minor song', async () => {
      const major = await show({
        song: song({ currentKey: 'G', originalKey: 'G' }),
        editMode: true,
      })
      const majorKeys = must(major.shadowRoot?.querySelector<KeySelector>('key-selector')).keys
      expect(majorKeys).to.include('Bb')
      expect(majorKeys).to.not.include('Bbm')

      const minor = await show({ song: song({ currentKey: 'Em' }), editMode: true })
      expect(must(minor.shadowRoot?.querySelector<KeySelector>('key-selector')).keys).to.include(
        'Bbm'
      )

      const none = await show({ song: song(), editMode: true })
      expect(must(none.shadowRoot?.querySelector<KeySelector>('key-selector')).value).to.equal('-')
    })

    it('gives the key picker the melody range the chart says, and the key it is written in', async () => {
      const parsed = new ChordProParser().parse(
        '{title: Washed}\n{key: G}\n{x_chordless_range: D4-E5}\n[G]Washed'
      )
      const card = await show({
        song: song({ currentKey: 'A', originalKey: 'G', parsed }),
        editMode: true,
      })
      const picker = must(card.shadowRoot?.querySelector<KeySelector>('key-selector'))
      expect(picker.range).to.deep.equal({ low: 62, high: 76 })
      expect(picker.rangeKey).to.equal('G')
      await picker.updateComplete
      // (the song is two up from the chart's key: A is F#5 at the top, too high, in the list)
      const keyA = [...(picker.shadowRoot?.querySelectorAll('.picker-option') ?? [])].find(
        option => option.querySelector('.option-label')?.textContent?.trim() === 'A'
      )
      const badge = must(keyA?.querySelector('.range-badge'))
      expect(badge.classList.contains('tone-red')).to.equal(true)
      expect(badge.getAttribute('data-direction')).to.equal('high')
    })

    it('gives the key picker the range of the song’s melody when the chart says none', async () => {
      const db = await openDefaultSpace()
      const uuid = `melody-${crypto.randomUUID()}`
      await db.saveScore(sampleRecord(uuid, 'G'))
      try {
        const parsed = new ChordProParser().parse('{title: Washed}\n{key: G}\n[G]Washed')
        const inList = song({
          currentKey: 'A',
          originalKey: 'G',
          parsed,
          _setlistEntry: { songUuid: uuid },
        })
        const picker = async (card: SongCard) =>
          must(card.shadowRoot?.querySelector<KeySelector>('key-selector'))
        const card = await show({ song: inList, editMode: true })
        await waitUntil(async () => (await picker(card)).range)
        expect((await picker(card)).range).to.deep.equal({ low: 60, high: 67 })
        expect((await picker(card)).rangeKey).to.equal('G')

        const plain = await show({ song: inList })
        expect(plain.shadowRoot?.querySelector('key-selector')).to.equal(null)
        plain.editMode = true
        await plain.updateComplete
        await waitUntil(async () => (await picker(plain)).range)
        expect((await picker(plain)).range).to.deep.equal({ low: 60, high: 67 })

        // and a card given another song while the melody was read does not take its range
        const moved = await show({ song: inList, editMode: true })
        moved.song = song({ currentKey: 'A', originalKey: 'G', parsed })
        await nothingFor()
        expect((await picker(moved)).range).to.equal(null)
      } finally {
        await db.deleteScore(uuid)
      }
    })

    it('has no range for the key picker when the chart says none, and takes the key from the chart if need be', async () => {
      const bare = new ChordProParser().parse('{title: Bare}\n{key: D}\n[D]Bare')
      const card = await show({ song: song({ currentKey: 'E', parsed: bare }), editMode: true })
      const picker = must(card.shadowRoot?.querySelector<KeySelector>('key-selector'))
      expect(picker.range).to.equal(null)
      expect(picker.rangeKey).to.equal('D')
      const none = await show({ song: song({ currentKey: 'E' }), editMode: true })
      expect(must(none.shadowRoot?.querySelector<KeySelector>('key-selector')).rangeKey).to.equal(
        ''
      )
    })

    it('only creates edit controls while editing and uses the latest key on re-entry', async () => {
      const card = await show({ song: song({ currentKey: 'E' }), variant: 'setlist' })
      const root = must(card.shadowRoot)
      const controls = () =>
        root.querySelectorAll('key-selector, .bpm-edit input, .drag-handle, .delete-button')
      expect(controls()).to.have.length(0)

      card.editMode = true
      await card.updateComplete
      expect(controls()).to.have.length(4)
      expect(root.querySelector<KeySelector>('key-selector')?.value).to.equal('E')

      card.editMode = false
      await card.updateComplete
      expect(controls()).to.have.length(0)

      card.song = song({ currentKey: 'G' })
      card.editMode = true
      await card.updateComplete
      expect(controls()).to.have.length(4)
      expect(root.querySelector<KeySelector>('key-selector')?.value).to.equal('G')
    })

    it('puts the edit controls under the title on a phone, and beside it on a wide screen', async () => {
      const card = await show({ song: song(), variant: 'setlist', editMode: true })
      const title = must(part(card, 'title'))
      const controls = must(card.shadowRoot?.querySelector('.edit-controls'))
      card.style.width = '380px'
      expect(controls.getBoundingClientRect().top).to.be.at.least(
        title.getBoundingClientRect().bottom
      )
      card.style.width = '900px'
      expect(controls.getBoundingClientRect().top).to.be.below(title.getBoundingClientRect().bottom)
    })
  })

  describe('when it was last played', () => {
    const last = (card: SongCard) => text(card, '.last-played')

    it('says where a song from another database is from', async () => {
      expect(last(await show({ song: song({ source: { label: 'Shared with me' } }) }))).to.equal(
        'From Shared with me'
      )
    })

    it('says which space the song is in, then who led it and how long ago', async () => {
      expect(last(await show({ song: song({ spaceName: 'Gateway Church' }) }))).to.equal(
        'Gateway Church'
      )
      const card = await show({
        song: song({
          spaceName: 'Gateway Church',
          lastUsageInfo: { date: '2020-01-05', leader: 'Ann', key: 'A' },
        }),
      })
      expect(last(card)).to.match(/^Gateway Church • Ann • in A • \d+ years? ago$/)
      expect(
        last(await show({ song: song({ spaceName: 'Gateway Church', lastUsedAt: '2020-01-05' }) }))
      ).to.match(/^Gateway Church • Last played \d+ years? ago$/)
    })

    it('says who led it, in which key, and how long ago', async () => {
      const card = await show({
        song: song({ lastUsageInfo: { date: '2020-01-05', leader: 'Ann', key: 'A' } }),
      })
      expect(last(card)).to.match(/^Ann • in A • \d+ years? ago$/)
    })

    it('leaves out the leader or key it does not have', async () => {
      const card = await show({
        song: song({ lastUsageInfo: { date: '2020-01-05', leader: '', key: null } }),
      })
      expect(last(card)).to.match(/^\d+ years? ago$/)
    })

    it('reads the older record of when it was last played', async () => {
      expect(last(await show({ song: song({ lastUsedAt: '2020-01-05' }) }))).to.match(
        /^Last played \d+ years? ago$/
      )
    })

    it('says a version has not been played when another version of the song has, and not otherwise', async () => {
      expect(last(await show({ song: song({ playedInOtherVersion: true }) }))).to.equal(
        'Not played in this version'
      )
      expect(
        last(
          await show({ song: song({ spaceName: 'Gateway Church', playedInOtherVersion: true }) })
        )
      ).to.equal('Gateway Church • Not played in this version')
      // (a version that has been played says when, and not this)
      const played = await show({
        song: song({
          playedInOtherVersion: true,
          lastUsageInfo: { date: '2020-01-05', leader: 'Ann', key: 'A' },
        }),
      })
      expect(last(played)).to.not.contain('Not played')
    })

    it('says nothing for a song never played, or in a setlist', async () => {
      expect(last(await show({ song: song() }))).to.equal(undefined)
      expect(
        last(await show({ song: song({ lastUsedAt: '2020-01-05' }), variant: 'setlist' }))
      ).to.equal(undefined)
    })
  })

  describe('a search', () => {
    const parsed = new ChordProParser().parse('{title: X}\n\n[G]Was blind but now I see')

    it('marks the words found in the title and artist, and shows nothing else', async () => {
      const card = await show({ song: song(), search: 'grace' })
      expect(card.shadowRoot?.querySelector('.title mark')?.textContent).to.equal('Grace')
      const byArtist = await show({ song: song(), search: 'newton' })
      expect(byArtist.shadowRoot?.querySelector('.artist mark')?.textContent).to.equal('Newton')
      expect(part(card, 'lyric-match')).to.equal(null)
    })

    it('does not mark anything for no search, or one it does not find', async () => {
      expect((await show({ song: song(), search: '' })).shadowRoot?.querySelector('mark')).to.equal(
        null
      )
      expect(
        (await show({ song: song(), search: 'zzz' })).shadowRoot?.querySelector('mark')
      ).to.equal(null)
    })

    it('quotes the lyric line when the words found are only in the lyrics', async () => {
      const card = await show({ song: song({ parsed }), search: 'blind but' })
      expect(part(card, 'lyric-match')?.textContent).to.contain('Was blind but now I see')
      expect(card.shadowRoot?.querySelector('.lyric-match mark')?.textContent).to.equal('blind but')
    })

    it('quotes a line in which lower case changes the length, by its words', async () => {
      // (“İ” is two characters in lower case, so the place of the letters in the line is not
      // the place in the lower case line: the words are found in the line as it is)
      const odd = new ChordProParser().parse('{title: X}\n\n[G]İstanbul grace')
      const card = await show({
        song: song({ parsed: odd, title: 'Y', artist: 'Z' }),
        search: 'grace',
      })
      expect(card.shadowRoot?.querySelector('.lyric-match mark')?.textContent).to.equal('grace')
    })

    it('marks other forms of the words searched for, in the title and the lyric line', async () => {
      const sung = new ChordProParser().parse('{title: X}\n\n[G]We are praising Him')
      const card = await show({
        song: song({ parsed: sung, title: 'Praise', artist: 'Z' }),
        search: 'praises',
      })
      expect(card.shadowRoot?.querySelector('.title mark')?.textContent).to.equal('Praise')
      const found = await show({
        song: song({ parsed: sung, title: 'Y', artist: 'Z' }),
        search: 'praises',
      })
      expect(found.shadowRoot?.querySelector('.lyric-match mark')?.textContent).to.equal('praising')
    })

    it('quotes nothing when the chart has none of the words', async () => {
      const card = await show({ song: song({ parsed }), search: 'zzz' })
      expect(part(card, 'lyric-match')).to.equal(null)
    })

    it('does not quote them when the title matched, or the song has no chart', async () => {
      expect(
        part(await show({ song: song({ parsed, title: 'Blind' }), search: 'blind' }), 'lyric-match')
      ).to.equal(null)
      expect(part(await show({ song: song(), search: 'blind' }), 'lyric-match')).to.equal(null)
    })
  })

  describe('being used', () => {
    it('tells the page the song was chosen when it is clicked', async () => {
      const card = await show({ song: song() })
      const chosen: SongCardSong[] = []
      card.addEventListener(SongCardClickEvent.type, event =>
        chosen.push((event as SongCardClickEvent).song)
      )
      ;(part(card, 'card') as HTMLElement).click()
      expect(chosen).to.have.length(1)
      expect(chosen[0].title).to.equal('Amazing Grace')
    })

    it('says nothing when clicked in edit mode, to be safe from touching it by mistake', async () => {
      const card = await show({ song: song(), editMode: true })
      let heard = 0
      card.addEventListener(SongCardClickEvent.type, () => heard++)
      ;(part(card, 'card') as HTMLElement).click()
      expect(heard).to.equal(0)
    })

    it('says the song is to be removed when its button is pressed, and not that it was clicked', async () => {
      const card = await show({ song: song(), editMode: true })
      const events: string[] = []
      card.addEventListener(SongCardDeleteEvent.type, () => events.push('delete'))
      card.addEventListener(SongCardClickEvent.type, () => events.push('click'))
      ;(part(card, 'delete-button') as HTMLElement).click()
      expect(events).to.deep.equal(['delete'])
    })

    it('passes on the key chosen as its own event, and keeps the selector’s to itself', async () => {
      const card = await show({ song: song({ currentKey: 'G' }), editMode: true })
      const heard: string[] = []
      card.addEventListener(SongCardKeyChangeEvent.type, event =>
        heard.push((event as SongCardKeyChangeEvent).key)
      )
      const outside: Event[] = []
      const listener = (event: Event) => outside.push(event)
      document.addEventListener(KeyChangeEvent.type, listener)
      must(card.shadowRoot?.querySelector('key-selector')).dispatchEvent(new KeyChangeEvent('A'))
      expect(heard).to.deep.equal(['A'])
      document.removeEventListener(KeyChangeEvent.type, listener)
      expect(outside).to.have.length(0)
    })

    describe('the tempo', () => {
      const box = (card: SongCard) =>
        must(card.shadowRoot?.querySelector<HTMLInputElement>('.bpm-edit input'))
      const type = (card: SongCard, value: string) => {
        box(card).value = value
        box(card).dispatchEvent(new Event('change'))
      }
      const bpmCard = () =>
        show({
          song: song({ metadata: { key: 'G', tempo: 72 } }),
          editMode: true,
          variant: 'setlist',
        })

      it('is a number box in a setlist, showing the song’s tempo', async () => {
        expect(box(await bpmCard()).value).to.equal('72')
      })

      it('is not offered in the library, and is empty for a song with none', async () => {
        const library = await show({ song: song(), editMode: true })
        expect(library.shadowRoot?.querySelector('.bpm-edit')).to.equal(null)
        const none = await show({
          song: song({ metadata: { key: 'G' } }),
          editMode: true,
          variant: 'setlist',
        })
        expect(box(none).value).to.equal('')
      })

      it('says the tempo typed as its own event', async () => {
        const card = await bpmCard()
        const heard: number[] = []
        card.addEventListener(SongCardBpmChangeEvent.type, event =>
          heard.push((event as SongCardBpmChangeEvent).bpm)
        )
        type(card, '96')
        expect(heard).to.deep.equal([96])
      })

      it('puts back the song’s tempo for one that is out of range or empty', async () => {
        const card = await bpmCard()
        const heard: number[] = []
        card.addEventListener(SongCardBpmChangeEvent.type, event =>
          heard.push((event as SongCardBpmChangeEvent).bpm)
        )
        type(card, '900')
        expect(box(card).value).to.equal('72')
        type(card, '')
        expect(box(card).value).to.equal('72')
        expect(heard).to.deep.equal([])
        const none = await show({
          song: song({ metadata: { key: 'G' } }),
          editMode: true,
          variant: 'setlist',
        })
        type(none, '5')
        expect(box(none).value).to.equal('')
      })
    })

    it('does not open the context menu, as a long press on a touch screen would', async () => {
      const card = await show({ song: song() })
      const event = new Event('contextmenu', { bubbles: true, cancelable: true })
      card.dispatchEvent(event)
      expect(event.defaultPrevented).to.equal(true)
    })

    it('lets the context menu be once it has gone', async () => {
      const card = await show({ song: song() })
      const parent = card.parentElement
      card.remove()
      const event = new Event('contextmenu', { cancelable: true })
      card.dispatchEvent(event)
      expect(event.defaultPrevented).to.equal(false)
      parent?.append(card)
    })
  })
  it('shows where to get an indexed song whose chart is absent, without opening a blank chart', async () => {
    const card = await fixture<SongCard>(
      html`<song-card .song=${song({ missing: true, ccliNumber: '12345' })}></song-card>`
    )
    const link = must(card.shadowRoot?.querySelector<HTMLAnchorElement>('a'))
    expect(link.href).to.equal('https://songselect.ccli.com/songs/12345')
    expect(link.textContent).to.contain('Get this song')
    let clicked = false
    card.addEventListener(SongCardClickEvent.type, () => {
      clicked = true
    })
    link.addEventListener('click', event => event.preventDefault())
    link.dispatchEvent(new Event('click', { bubbles: true, cancelable: true }))
    card._handleClick()
    expect(clicked).to.equal(false)
    card.song = song({ missing: true })
    await card.updateComplete
    expect(must(card.shadowRoot?.querySelector<HTMLAnchorElement>('a')).href).to.contain(
      'search/results'
    )
  })
})
