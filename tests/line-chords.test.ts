/** A line's chords over its words, and what is typed for them (line-chords.ts) */
import { expect, fixture, html } from '@open-wc/testing'
import type { LineChordsEditor } from '../src/components/line-chords.ts'
import '../src/components/line-chords.ts'
import { type LineChords, lineToChange } from '../src/js/line-chords.ts'
import type { ChordAt } from '../src/js/sheet-chords.ts'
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
    expect(editor.take()).to.deep.equal([])
    await type('d')
    expect(chords().map(each => each.textContent)).to.deep.equal(['d', 'F#m', 'd'])
    await choose(1)
    must(root.querySelector<HTMLElement>('.none')).click()
    await editor.updateComplete
    expect(chords()[1]?.textContent).to.equal('–')
    expect(chords()[1]?.getAttribute('aria-label')).to.equal('No chord')
    expect(editor.take()).to.deep.equal([
      { at: BM, to: 'D' },
      { at: FM, to: null },
    ])
    await type('F#m')
    await choose(0)
    await type('bm')
    expect(editor.take()).to.deep.equal([])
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
    expect(editor.take()).to.deep.equal([{ at: BM, to: 'E' }])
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
})
