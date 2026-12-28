/** A line's chords over its words, and what is typed for them (line-chords.ts) */
import { expect, fixture, html } from '@open-wc/testing'
import type { LineChordsEditor } from '../src/components/line-chords.ts'
import '../src/components/line-chords.ts'
import { type LineChords, lineToChange, withWords } from '../src/js/line-chords.ts'
import type { ChordAt } from '../src/js/sheet-chords.ts'
import type { LineWord } from '../src/js/sheet-words.ts'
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
  frame: { key: 'A', capo: 0, nashville: false, nashvilleMinor: 'relative-major' },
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

  it('start at the one that was held', async () => {
    const { chords, field } = await open({ ...LINE, held: '0/1' })
    expect(field().value).to.equal('F#m')
    expect(pressed(chords())).to.deep.equal([false, true, false])
    const other = await open({ ...LINE, held: '9/9' })
    expect(other.field().value).to.equal('Bm')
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
    const { root, choose } = await open(LINE, ({ index }) =>
      index ? ['Verse 1', 'Verse 2'] : ['Chorus']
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
    expect(lineToChange(LINE)).to.equal(LINE)
    const none = { ...LINE, units: [[{ lyrics: 'comes', chord: 'E' }]] }
    expect(lineToChange(none)).to.equal(null)
    const { root } = await open(none)
    expect(root.querySelector('.line')).to.equal(null)
  })

  describe('and its words', () => {
    const word = (event: number, ...parts: string[]): LineWord => ({
      parts,
      at: parts.map((_, i) => ({ bar: 0, voice: 0, event: event + i, row: 0 })),
      sungIn: ['Chorus'],
    })
    const WORDS = [word(0, 'What', 'ev', 'er'), word(3, 'comes'), word(4, 'to', 'mor', 'row')]
    const line = { ...LINE, units: withWords(LINE.units, WORDS) }
    const words = (root: ShadowRoot) =>
      [...root.querySelectorAll<HTMLButtonElement>('button.word')].map(each => each.textContent)
    const button = (root: ShadowRoot, text: string) =>
      must(
        [...root.querySelectorAll<HTMLButtonElement>('button.word')].find(
          each => each.textContent === text
        )
      )

    it('are each its pieces, and none where the words are not those of the line', () => {
      expect(line.units.flat().map(piece => piece.word?.parts.join(''))).to.deep.equal([
        'Whatever',
        'comes',
        'tomorrow',
        'tomorrow',
        undefined,
      ])
      expect(withWords(LINE.units, WORDS.slice(1))).to.equal(LINE.units)
      const none = withWords([[{ lyrics: 'la ', chord: '' }]], [{ parts: [], at: [], sungIn: [] }])
      expect(none).to.deep.equal([[{ lyrics: 'la ', chord: '' }]])
      const gap = [
        [
          { lyrics: 'a', chord: 'G' },
          { lyrics: ' ', chord: 'C' },
          { lyrics: 'b', chord: '' },
        ],
      ]
      expect(withWords(gap, [word(0, 'a'), word(1, 'b')])[0]?.[2]?.word?.parts).to.deep.equal(['b'])
      expect(lineToChange({ ...line, units: line.units.slice(1, 2) })).to.not.equal(null)
    })

    it('are chosen with a tap, and typed in the same box, which offers no chord to take out', async () => {
      const { editor, root, field, type } = await open(line)
      await expect(editor).to.be.accessible(A11Y)
      expect(words(root)).to.deep.equal(['Whatever', 'comes', 'tomor', 'row'])
      button(root, 'row').click()
      await editor.updateComplete
      expect(field().value).to.equal('tomorrow')
      expect(field().getAttribute('aria-label')).to.equal('Word')
      expect(root.querySelector('.none')).to.equal(null)
      await type('tomooorrow')
      // (all in its first piece)
      expect(words(root)).to.deep.equal(['Whatever', 'comes', 'tomooorrow'])
      button(root, 'comes').click()
      await editor.updateComplete
      await type('goes')
      await expect(editor).to.be.accessible(A11Y)
      expect(editor.take()).to.deep.equal({
        chords: [],
        words: [
          { word: WORDS[1]?.at, shown: ['comes'], to: ['goes'] },
          { word: WORDS[2]?.at, shown: ['to', 'mor', 'row'], to: ['to', 'mooor', 'row'] },
        ],
      })
    })

    it('are asked where they divide, and shown with no hyphens', async () => {
      const { editor, root, type } = await open(line)
      const said = () => root.querySelector('.error')?.textContent
      button(root, 'Whatever').click()
      await editor.updateComplete
      await type('Everyone')
      expect(editor.take()).to.equal(null)
      await editor.updateComplete
      expect(said()).to.equal('This word is sung on 3 notes. Show where it divides, like mer-cy.')
      await type('Eve-ry-bo-dy')
      expect(editor.take()).to.equal(null)
      await editor.updateComplete
      expect(said()).to.contain('another number of syllables')
      await type('two words')
      expect(editor.take()).to.equal(null)
      await editor.updateComplete
      expect(said()).to.contain('Type one word')
      await type('')
      expect(words(root)[0]).to.equal('–')
      await type('Ev-ery-one')
      expect(words(root)[0]).to.equal('Everyone')
      expect(editor.take()?.words[0]?.to).to.deep.equal(['Ev', 'ery', 'one'])
    })

    it('are chosen first in a line with no chords, and say where else they are sung', async () => {
      const sung = { ...word(0, 'la'), sungIn: ['Verse 1', 'Verse 2'] }
      const { root, field } = await open({
        ...LINE,
        units: withWords([[{ lyrics: 'la', chord: '' }]], [sung]),
      })
      expect(field().value).to.equal('la')
      expect(root.querySelector('.sung-in')?.textContent).to.contain('Verse 1 and Verse 2')
    })
  })
})
