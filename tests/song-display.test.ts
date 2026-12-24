import { expect, fixture, html } from '@open-wc/testing'
import '../src/components/song-display.ts'
import { ContextProvider } from '@lit/context'
import type { SongDisplay } from '../src/components/song-display.ts'
import type { SongSection } from '../src/components/song-section.ts'
import { ChordProParser } from '../src/js/parser.ts'
import { attachCues } from '../src/js/score-shown.ts'
import { bar, melodyOf, note } from './score-build.ts'

const { describe, it } = window

const parse = (text: string) => new ChordProParser().parse(text)
const CHART = '{title: A}\n{key: G}\n\n{comment: Verse}\n[G]One\n\n[C]Unlabelled'

describe('song-display', () => {
  const sections = (display: SongDisplay) =>
    Array.from(display.shadowRoot?.querySelectorAll<SongSection>('song-section') ?? [])

  async function show(set: Partial<SongDisplay> = {}) {
    const display = await fixture<SongDisplay>(html`<song-display></song-display>`)
    Object.assign(display, set)
    await display.updateComplete
    return display
  }

  it('shows nothing until it has a song', async () => {
    const display = await show()
    expect(sections(display)).to.have.length(0)
  })

  it('shows a section for each of the song’s, labelled as they are, and none for no label', async () => {
    const display = await show({ parsed: parse(CHART), songIndex: 2 })
    expect(sections(display).map(section => section.label)).to.deep.equal(['Verse'])
    expect(sections(display)[0].getAttribute('section-index')).to.equal('0')
    expect(sections(display)[0].songIndex).to.equal(2)

    display.parsed = parse('{title: A}\n\n[G]No label')
    await display.updateComplete
    expect(sections(display).map(section => section.label)).to.deep.equal([''])
  })

  it('says where a section is, or the next that is shown, and nothing for one that is not drawn', async () => {
    const chart = '{title: A}\n{key: G}\n\n{comment: Verse 1}\n[G]One\n\n{comment: Chorus}\n[C]Two'
    const display = await show({ parsed: parse(chart), songIndex: 2 })
    const [verse, chorus] = sections(display)
    expect(display.sectionAt(0)).to.equal(verse)
    verse.style.display = 'none'
    expect(display.sectionAt(0)).to.equal(chorus)
    chorus.style.display = 'none'
    expect(display.sectionAt(0)).to.equal(null)
    expect(display.sectionAt(9)).to.equal(null)
  })

  it('draws its sections in the order it is given, a section again where it is sung again, and its times', async () => {
    const chart = '{title: A}\n{key: G}\n\n{comment: Verse 1}\n[G]One\n\n{comment: Chorus}\n[C]Two'
    const display = await show({ parsed: parse(chart), songIndex: 2 })
    display.order = [
      { index: 1, times: 2 },
      { index: 0, times: 1 },
      { index: 1, times: 1 },
      // (a place the chart has not: left out)
      { index: 9, times: 1 },
    ]
    await display.updateComplete
    expect(
      sections(display).map(section => [section.label, section.sectionIndex, section.times])
    ).to.deep.equal([
      ['Chorus', 1, 2],
      ['Verse 1', 0, 1],
      ['Chorus', 1, 1],
    ])
    await sections(display)[0]?.updateComplete
    expect(sections(display)[0]?.shadowRoot?.querySelector('.section-times')?.textContent).to.equal(
      '×2'
    )
    expect(sections(display)[1]?.shadowRoot?.querySelector('.section-times')).to.equal(null)
    // (none: as the chart writes them)
    display.order = null
    await display.updateComplete
    expect(sections(display).map(section => section.sectionIndex)).to.deep.equal([0, 1])
  })

  it('tells each section the capo, and the key to play in', async () => {
    const display = await show({ parsed: parse(CHART), capo: 2 })
    expect(sections(display)[0].capo).to.equal(2)
    expect(sections(display)[0].capoKey).to.equal('F')
  })

  it('tells a section where the song changes key, and gives it that key for numbers and the capo', async () => {
    const parsed = parse(
      '{key: G}\n{comment: Verse}\n[G]One\n{keychange: A}{comment: Chorus}\n[A]Two\n{comment: Ending}\n[A]Three'
    )
    const display = await show({ parsed, capo: 2 })
    expect(sections(display).map(section => section.keyChange)).to.deep.equal(['', 'A', ''])
    expect(sections(display).map(section => section.displayKey)).to.deep.equal(['G', 'A', 'A'])
    expect(sections(display).map(section => section.capoKey)).to.deep.equal(['F', 'G', 'G'])
  })

  it('keeps a capo to 0 to 11, and none when it is not a number', async () => {
    const display = await show({ parsed: parse(CHART), capo: 40 })
    expect(sections(display)[0].capo).to.equal(11)
    display.capo = Number.NaN
    await display.updateComplete
    expect(sections(display)[0].capo).to.equal(0)
    expect(sections(display)[0].capoKey).to.equal('')
  })

  it('moves the chords up by the tuning and down by the capo, as one capo would', async () => {
    const { displayPreferencesContext } = await import('../src/js/display-preferences.ts')
    const host = document.createElement('div')
    const provider = new ContextProvider(host, {
      context: displayPreferencesContext,
      initialValue: { nashville: false, unicodeAccidentals: false, tuning: 1, pitch: 'concert' },
    })
    document.body.append(host)
    const display = document.createElement('song-display')
    display.parsed = parse(CHART)
    host.append(display)
    await display.updateComplete
    // (a guitar tuned a half step down plays a G chart in Ab: the same as a capo at 11)
    expect(sections(display)[0].capo).to.equal(11)
    expect(sections(display)[0].capoKey).to.equal('Ab')

    // (a capo 3 on top: down 2 from the key)
    display.capo = 3
    await display.updateComplete
    expect(sections(display)[0].capo).to.equal(2)
    expect(sections(display)[0].capoKey).to.equal('F')

    // (the setlist's own tuning wins over the device's, and standard needs no shift)
    display.capo = 0
    display.tuning = 0
    await display.updateComplete
    expect(sections(display)[0].capo).to.equal(0)
    expect(sections(display)[0].capoKey).to.equal('')
    display.tuning = 2
    await display.updateComplete
    expect(sections(display)[0].capo).to.equal(10)
    expect(sections(display)[0].capoKey).to.equal('A')

    // (and with none of its own it follows the device's again)
    display.tuning = null
    provider.setValue({ nashville: false, unicodeAccidentals: false, tuning: 0, pitch: 'concert' })
    await display.updateComplete
    expect(sections(display)[0].capo).to.equal(0)
    host.remove()
  })

  it('names notes plainly in its sections when the person has chosen to', async () => {
    const { displayPreferencesContext } = await import('../src/js/display-preferences.ts')
    const host = document.createElement('div')
    const provider = new ContextProvider(host, {
      context: displayPreferencesContext,
      initialValue: {
        nashville: false,
        unicodeAccidentals: false,
        noteNames: 'plain',
        tuning: 0,
        pitch: 'concert',
      },
    })
    document.body.append(host)
    const display = document.createElement('song-display')
    display.parsed = parse(CHART)
    host.append(display)
    await display.updateComplete
    expect(sections(display)[0].plainNames).to.equal(true)
    provider.setValue({
      nashville: false,
      unicodeAccidentals: false,
      noteNames: 'scale',
      tuning: 0,
      pitch: 'concert',
    })
    await display.updateComplete
    expect(sections(display)[0].plainNames).to.equal(false)
    host.remove()
  })

  it('moves the chords up by the instrument pitch, the song’s or the setlist’s over the device’s', async () => {
    const { displayPreferencesContext } = await import('../src/js/display-preferences.ts')
    const host = document.createElement('div')
    const provider = new ContextProvider(host, {
      context: displayPreferencesContext,
      initialValue: { nashville: false, unicodeAccidentals: false, tuning: 0, pitch: 'bb' },
    })
    document.body.append(host)
    const display = document.createElement('song-display')
    display.parsed = parse(CHART)
    host.append(display)
    await display.updateComplete
    // (a B♭ instrument reads a G chart in A: the same as a capo at 10)
    expect(sections(display)[0].capo).to.equal(10)
    expect(sections(display)[0].capoKey).to.equal('A')

    // (an E♭ instrument up 9 is down 3: a capo at 3, in E)
    display.pitch = 'eb'
    await display.updateComplete
    expect(sections(display)[0].capo).to.equal(3)
    expect(sections(display)[0].capoKey).to.equal('E')

    // (concert pitch of its own, over the device's)
    display.pitch = 'concert'
    await display.updateComplete
    expect(sections(display)[0].capo).to.equal(0)

    // (and with none of its own, it follows the device's again; the tuning and the capo join it)
    display.pitch = null
    display.tuning = 1
    display.capo = 2
    await display.updateComplete
    // (up 2 and 1, down 2: up 1)
    expect(sections(display)[0].capo).to.equal(11)
    // (the notes of a lead sheet move by the pitch alone, which the tuning and the capo do not touch)
    expect(sections(display)[0].pitchUp).to.equal(2)
    display.pitch = 'eb'
    await display.updateComplete
    expect(sections(display)[0].pitchUp).to.equal(9)
    host.remove()
    provider.setValue({ nashville: false, unicodeAccidentals: false, tuning: 0, pitch: 'concert' })
  })

  it('gives no capo key for a song with no key', async () => {
    const display = await show({ parsed: parse('{title: A}\n\n[G]One'), capo: 2 })
    expect(sections(display)[0].capoKey).to.equal('')
  })

  it('passes down how chords are to be shown, by the page’s preferences', async () => {
    // (A provider of its own, so the user's preferences, which other tests use, are left alone)
    const { displayPreferencesContext } = await import('../src/js/display-preferences.ts')
    const host = document.createElement('div')
    const provider = new ContextProvider(host, {
      context: displayPreferencesContext,
      initialValue: { nashville: true, unicodeAccidentals: false, tuning: 0, pitch: 'concert' },
    })
    document.body.append(host)
    const display = document.createElement('song-display')
    display.parsed = parse(CHART)
    host.append(display)
    await display.updateComplete
    expect(sections(display)[0].displayAsNashville).to.equal(true)
    expect(sections(display)[0].unicodeAccidentals).to.equal(false)

    provider.setValue({ nashville: false, unicodeAccidentals: true, tuning: 0, pitch: 'concert' })
    await display.updateComplete
    expect(sections(display)[0].displayAsNashville).to.equal(false)
    expect(sections(display)[0].unicodeAccidentals).to.equal(true)
    host.remove()
  })

  it('gives each section the notes of the lead sheet that are its own, where it has any', async () => {
    const melody = { title: null, notice: [], measures: [] }
    const display = await show({
      parsed: parse('{title: A}\n{key: G}\n\n{comment: Intro}\n[G]\n\n{comment: Verse}\n[G]One'),
      cues: { melody, key: 'C', measures: [[0, 1], null], placements: [null, null] },
    })
    const [intro, verse] = sections(display) as unknown as {
      melody: unknown
      melodyKey: string
      melodyMeasures: number[] | null
    }[]
    expect(intro.melody).to.equal(melody)
    expect(intro.melodyKey).to.equal('C')
    expect(intro.melodyMeasures).to.deep.equal([0, 1])
    expect(verse.melody).to.equal(null)
    expect(verse.melodyMeasures).to.equal(null)
    display.cues = null
    await display.updateComplete
    expect((sections(display)[0] as unknown as { melody: unknown }).melody).to.equal(null)
  })

  it('has no cues to attach to content with no song in it', () => {
    expect(() => attachCues(document.createElement('div'), null)).not.to.throw()
  })

  it('gives a section the notes of its lead sheet', async () => {
    const chart = '{title: A}\n{key: C}\n\n{comment: Intro}\n[G]\n\n{comment: Verse}\n[C]Lord'
    const melody = melodyOf('Song', [
      bar([note('E', 5, { cue: true, duration: 4 })], { number: 1, section: 'INTRO' }),
      bar([note('C', 4, { duration: 4, syllables: ['Lord'] })], { number: 2, section: 'VERSE' }),
    ])
    const holder = document.createElement('div')
    const display = await show({ parsed: parse(chart) })
    holder.append(display)
    attachCues(holder, { melody, key: 'C' })
    expect(display.cues?.measures[0]).to.deep.equal([0])
  })
})
