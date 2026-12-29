/** A line's chords over its words, and what is typed for them (line-chords.ts) */
import { expect, fixture, html } from '@open-wc/testing'
import type { LineChordsEditor } from '../src/components/line-chords.ts'
import '../src/components/line-chords.ts'
import type { LineChords } from '../src/js/chart/line-chords.ts'
import type { ChordAt } from '../src/js/score/sheet-chords.ts'
import type { LineWord } from '../src/js/score/sheet-words.ts'
import { must } from './must.ts'
import { A11Y } from './test-helpers.ts'

const { describe, it } = window

const BM = { bar: 0, index: 0 }
const FM = { bar: 0, index: 1 }
const LINE: LineChords = {
  units: [
    [{ lyrics: 'Whatever ', chord: 'Bm', at: BM }],
    [{ lyrics: 'comes ', chord: '' }],
    [
      { lyrics: 'tomor', chord: '(E)' },
      { lyrics: 'row', chord: 'F#m', at: FM },
    ],
    [{ lyrics: '', chord: 'Bm', at: BM }],
  ],
  places: [],
  words: [],
}

describe('the chords of a line', () => {
  async function open(line = LINE, sungIn: (at: ChordAt) => string[] = () => ['Chorus']) {
    const editor = await fixture<LineChordsEditor>(
      html`<line-chords .line=${line} .sungIn=${sungIn}></line-chords>`
    )
    const root = must(editor.shadowRoot)
    const field = () => must(root.querySelector('input'))
    return {
      editor,
      root,
      field,
      chords: () => [...root.querySelectorAll<HTMLButtonElement>('button.chord')],
      async choose(nth: number) {
        must(root.querySelectorAll<HTMLButtonElement>('button.chord')[nth]).click()
        await editor.updateComplete
      },
      async type(text: string) {
        field().value = text
        field().dispatchEvent(new Event('input'))
        await editor.updateComplete
      },
    }
  }
  const pressed = (chords: HTMLElement[]) =>
    chords.map(chord => chord.getAttribute('aria-pressed') === 'true')

  it('are over its words, each that is on the sheet to be chosen, the first at first', async () => {
    const { editor, root, field, chords } = await open()
    await expect(editor).to.be.accessible(A11Y)
    expect([...root.querySelectorAll('.lyrics')].map(each => each.textContent).join('')).to.equal(
      'Whatever comes tomorrow'
    )
    expect(chords().map(each => each.textContent)).to.deep.equal(['Bm', 'F#m', 'Bm'])
    expect(root.querySelector('span.chord')?.textContent).to.equal('(E)')
    // (it is printed once, and is twice in the line)
    expect(pressed(chords())).to.deep.equal([true, false, true])
    expect(field().value).to.equal('Bm')
  })

  it('can several be changed or taken out, and one left as it was is not', async () => {
    const { editor, root, chords, choose, type } = await open()
    expect(editor.take()).to.deep.equal({ chords: [], words: [] })
    await type('d')
    expect(chords().map(each => each.textContent)).to.deep.equal(['d', 'F#m', 'd'])
    await choose(1)
    must(root.querySelector<HTMLElement>('.none')).click()
    await editor.updateComplete
    expect(chords()[1]?.textContent).to.equal('–')
    expect(chords()[1]?.getAttribute('aria-label')).to.equal('No chord')
    expect(editor.take()?.chords).to.deep.equal([
      { at: BM, to: 'D' },
      { at: FM, to: null },
    ])
    await type('F#m')
    await choose(0)
    await type('bm')
    expect(editor.take()).to.deep.equal({ chords: [], words: [] })
  })

  it('say what is no chord, going to it', async () => {
    const { editor, root, field, choose, type } = await open()
    await type('hello')
    await choose(1)
    expect(editor.take()).to.equal(null)
    await editor.updateComplete
    expect(root.querySelector('.error')?.textContent).to.contain('not a chord')
    expect(field().value).to.equal('hello')
    await type('E')
    expect(root.querySelector('.error')).to.equal(null)
    expect(editor.take()?.chords).to.deep.equal([{ at: BM, to: 'E' }])
  })

  it('say where else one is sung', async () => {
    const { root, choose } = await open(LINE, at =>
      at === FM ? ['Verse 1', 'Verse 2'] : ['Chorus']
    )
    expect(root.querySelector('.sung-in')).to.equal(null)
    await choose(1)
    expect(root.querySelector('.sung-in')?.textContent).to.contain('Verse 1 and Verse 2')
  })

  it('are of one place until it is told otherwise', async () => {
    const editor = await fixture<LineChordsEditor>(html`<line-chords .line=${LINE}></line-chords>`)
    expect(editor.shadowRoot?.querySelector('.sung-in')).to.equal(null)
  })

  it('are none in a line that has none on the sheet', async () => {
    const none = { ...LINE, units: [[{ lyrics: 'comes', chord: 'E' }]] }
    const { root } = await open(none)
    expect(root.querySelector('.chords')).to.equal(null)
  })

  describe('can have more', () => {
    const [ON_COMES, ON_ROW] = [
      { bar: 1, start: 0 },
      { bar: 1, start: 1.5 },
    ]
    const PLACES: LineChords['places'] = [
      [{ lyrics: 'Whatever ', chord: 'Bm', at: BM }],
      [{ lyrics: 'comes ', chord: '', free: ON_COMES }],
      [
        { lyrics: 'tomor', chord: '(E)' },
        { lyrics: 'row', chord: '', free: ON_ROW },
      ],
    ]
    const BARE: LineChords = {
      units: [[{ lyrics: 'comes', chord: '' }]],
      places: [[{ lyrics: 'comes', chord: '', free: ON_COMES }]],
      words: [],
    }
    async function openPlaces(line: LineChords = { ...LINE, places: PLACES }) {
      const opened = await open(line)
      const press = async (selector: string, nth = 0) => {
        must(opened.root.querySelectorAll<HTMLElement>(selector)[nth]).click()
        await opened.editor.updateComplete
      }
      return { ...opened, press }
    }

    it('each at a syllable that has none, once that is asked for', async () => {
      const { editor, root, field, chords, press, type } = await openPlaces()
      expect(root.querySelector('.add')).to.equal(null)
      await press('.add-chord')
      await expect(editor).to.be.accessible(A11Y)
      expect(
        [...root.querySelectorAll('.add')].map(each => each.getAttribute('aria-label'))
      ).to.deep.equal(['Add a chord on “comes”', 'Add a chord on “row”'])
      await press('.add', 1)
      expect(root.querySelector('.add')).to.equal(null)
      expect(root.activeElement === field()).to.equal(true)
      expect(field().value).to.equal('')
      await type('d/f#')
      expect(chords().map(each => each.textContent)).to.deep.equal(['Bm', 'd/f#'])
      await press('.add-chord')
      // (that one is there now)
      await press('.add')
      await type('G')
      expect(root.querySelector('.add-chord')).to.equal(null)
      expect(editor.take()?.chords).to.deep.equal([
        { at: ON_ROW, to: 'D/F#' },
        { at: ON_COMES, to: 'G' },
      ])
    })

    it('but not one that is left empty, taken out again, or not wanted', async () => {
      const { editor, root, chords, choose, press, type } = await openPlaces()
      await press('.add-chord')
      await press('.chords .none')
      expect(root.querySelector('.add')).to.equal(null)
      await press('.add-chord')
      await press('.add')
      expect(chords()[1]?.getAttribute('aria-label')).to.equal('No chord')
      await type('Em')
      await press('.box .none')
      await choose(0)
      expect(chords()).to.have.length(1)
      expect(editor.take()).to.deep.equal({ chords: [], words: [] })
    })

    it('says of one that it is no chord', async () => {
      const { editor, root, press, type } = await openPlaces()
      await press('.add-chord')
      await press('.add')
      await type('hello')
      await press('button.chord')
      expect(editor.take()).to.equal(null)
      await editor.updateComplete
      expect(root.querySelector('.error')?.textContent).to.contain('not a chord')
    })

    it('in a line that has none', async () => {
      const { editor, root, press, type } = await openPlaces(BARE)
      expect(root.querySelector('.line')).to.equal(null)
      await press('.add-chord')
      await press('.add')
      await type('C')
      expect(editor.take()?.chords).to.deep.equal([{ at: ON_COMES, to: 'C' }])
    })
  })

  describe('and its words', () => {
    const word = (event: number, ...parts: string[]): LineWord => ({
      parts,
      at: parts.map((_, i) => ({ bar: 0, voice: 0, event: event + i, row: 0 })),
      sungIn: ['Chorus'],
    })
    const WORDS = [word(0, 'What', 'ev', 'er'), word(3, 'comes'), word(4, 'to', 'mor', 'row')]
    const WORDED = { ...LINE, words: WORDS }
    async function openWords(line: LineChords = WORDED) {
      const opened = await open(line)
      const { editor, root } = opened
      const box = () => must(root.querySelector('textarea'))
      return {
        ...opened,
        box,
        error: () => root.querySelector('.error')?.textContent,
        async typeWords(text: string) {
          box().value = text
          box().dispatchEvent(new Event('input'))
          await editor.updateComplete
        },
        async take() {
          const taken = editor.take()
          await editor.updateComplete
          return taken
        },
      }
    }

    it('are in one box, with a hyphen for each next note, and no chord is chosen', async () => {
      const { editor, root, box, chords } = await openWords()
      await expect(editor).to.be.accessible(A11Y)
      expect(box().value).to.equal('What-ev-er comes to-mor-row')
      expect(pressed(chords())).to.deep.equal([false, false, false])
      expect(root.querySelector('input')).to.equal(null)
      expect(root.querySelector('#words-hint')?.textContent).to.contain('Hyphens show')
      expect(root.querySelector('#chords')?.textContent).to.contain('Tap a chord to change it.')
      await editor.edit()
      expect(root.activeElement).to.equal(box())
    })

    it('are changed with the chords, all at once', async () => {
      const { choose, type, typeWords, take, editor } = await openWords()
      await typeWords('What-ev-er goes to-mor-row')
      await choose(1)
      await type('e')
      await expect(editor).to.be.accessible(A11Y)
      const taken = must(await take())
      expect(taken.chords).to.deep.equal([{ at: FM, to: 'E' }])
      expect(taken.words.flatMap(({ syllables }) => syllables.map(({ to }) => to))).to.deep.equal([
        'goes',
      ])
    })

    it('say what cannot go on the notes, until something else is typed', async () => {
      const { root, box, typeWords, take, error, editor } = await openWords()
      const wrong = async (text: string) => {
        await typeWords(text)
        expect(error()).to.equal(undefined)
        expect(await take()).to.equal(null)
        return error()
      }
      expect(await wrong('Everybody comes to-mor-row')).to.equal(
        '“Everybody” is sung on 3 notes. Show where it divides, like mer-cy.'
      )
      expect(root.activeElement).to.equal(box())
      await expect(editor).to.be.accessible(A11Y)
      expect(await wrong('What-ev-er [comes to-mor-row')).to.contain('“[comes” is not a word')
      expect(await wrong('What-ev-er now comes to-mor-row')).to.contain(
        'There is no note for “now”.'
      )
      expect(await wrong('What-ev-er to-mor-row')).to.contain('it was “comes”')
      expect(await wrong('comes to-mor-row')).to.contain('There are 3 notes with no words now')
      expect(await wrong('What-ev-er-so comes to-mor-row')).to.contain(
        '4 pieces, and goes on 3 notes. For more'
      )
    })

    it('say where else those that are printed once are sung', async () => {
      const sung = { ...word(3, 'comes'), sungIn: ['Verse 1', 'Verse 2'] }
      const { root } = await openWords({ ...LINE, words: [must(WORDS[0]), sung] })
      expect(root.querySelector('.words .sung-in')?.textContent).to.contain('Verse 1 and Verse 2')
    })

    it('are all there is in a line with no chords', async () => {
      const { root } = await openWords({ ...WORDED, units: [[{ lyrics: 'la', chord: '' }]] })
      expect(root.querySelector('.chords')).to.equal(null)
    })
  })
})
