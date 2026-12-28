import { expect, fixture, html } from '@open-wc/testing'
import '../src/components/annotation-editor.ts'
import type {
  AnnotationEditor,
  AnnotationEditorRequest,
} from '../src/components/annotation-editor.ts'

import type { LineChordsEditor } from '../src/components/line-chords.ts'
import type { LineChords } from '../src/js/line-chords.ts'
import { A11Y, waitUntil } from './test-helpers.ts'

const { describe, it } = window

const request = (set: Partial<AnnotationEditorRequest> = {}): AnnotationEditorRequest => ({
  anchorElement: document.body,
  about: '“grace”',
  text: '',
  kind: 'private',
  canShare: true,
  isNew: true,
  ...set,
})

describe('annotation-editor', () => {
  async function open(set: Partial<AnnotationEditorRequest> = {}) {
    const editor = await fixture<AnnotationEditor>(html`<annotation-editor></annotation-editor>`)
    const answer = editor.edit(request(set))
    await editor.updateComplete
    const root = editor.shadowRoot as ShadowRoot
    await new Promise(resolve => requestAnimationFrame(resolve))
    const dialog = root.querySelector('dialog') as HTMLDialogElement
    const text = root.querySelector('textarea') as HTMLTextAreaElement
    const radio = (label: string) =>
      Array.from(root.querySelectorAll<HTMLLabelElement>('label'))
        .find(each => each.textContent?.trim() === label)
        ?.querySelector('input') as HTMLInputElement
    const button = (label: string) =>
      Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find(
        each => each.textContent?.trim() === label
      )
    return { editor, answer, dialog, text, radio, button }
  }

  const type = (text: HTMLTextAreaElement, value: string) => {
    text.value = value
    text.dispatchEvent(new Event('input'))
  }

  it('opens on a new annotation for this setlist and just the user, and answers with what was written', async () => {
    const { answer, dialog, text, radio, button } = await open()
    expect(dialog.open).to.equal(true)
    expect(dialog.getAttribute('aria-label')).to.equal('Annotation')
    expect(radio('Just me').checked).to.equal(true)
    expect(button('Delete')).to.equal(undefined)
    type(text, '  softly ')
    button('Done')?.click()
    expect(await answer).to.deep.equal({
      action: 'save',
      text: 'softly',
      kind: 'private',
      changes: { chords: [], words: [] },
    })
    expect(dialog.open).to.equal(false)
  })

  it('answers with null when cancelled or dismissed', async () => {
    const first = await open()
    first.button('Cancel')?.click()
    expect(await first.answer).to.equal(null)
    const second = await open()
    second.dialog.close()
    expect(await second.answer).to.equal(null)
  })

  it('edits an existing annotation as it is, and can delete it', async () => {
    const { answer, text, radio, button } = await open({
      isNew: false,
      text: 'repeat 4×',
      kind: 'shared',
    })
    expect(text.value).to.equal('repeat 4×')
    expect(radio('Everyone').checked).to.equal(true)
    button('Delete')?.click()
    expect(await answer).to.deep.equal({ action: 'delete', changes: { chords: [], words: [] } })
  })

  it('shares with everyone only for those who can, and says what everyone is', async () => {
    const reader = await open({ canShare: false })
    expect(reader.radio('Everyone').disabled).to.equal(true)
    expect(reader.dialog.textContent).to.contain(
      'Only people who can edit the setlist can share an annotation with everyone.'
    )
    reader.button('Cancel')?.click()

    const writer = await open()
    expect(writer.radio('Everyone').disabled).to.equal(false)
    expect(writer.dialog.querySelector('.hint')).to.equal(null)
    writer.radio('Everyone').click()
    await writer.editor.updateComplete
    expect(writer.radio('Everyone').checked).to.equal(true)
    expect(writer.radio('Just me').checked).to.equal(false)
    expect(writer.dialog.querySelector('.hint')?.textContent).to.equal(
      'Everyone who has this setlist sees it.'
    )
    writer.radio('Just me').click()
    await writer.editor.updateComplete
    expect(writer.radio('Just me').checked).to.equal(true)
    expect(writer.radio('Everyone').checked).to.equal(false)
    writer.radio('Everyone').click()
    await writer.editor.updateComplete
    writer.button('Done')?.click()
    expect(await writer.answer).to.deep.equal({
      action: 'save',
      text: '',
      kind: 'shared',
      changes: { chords: [], words: [] },
    })
  })

  it('has no choice of where it is shown: an annotation is for this song in this setlist', async () => {
    const { dialog, button } = await open()
    expect(dialog.textContent).to.not.contain('Shown in')
    expect(dialog.textContent).to.not.contain('Always')
    button('Cancel')?.click()
  })

  it('saves with Ctrl+Enter, and a second request replaces the first (which is answered null)', async () => {
    const { editor, answer, text } = await open()
    type(text, 'drop out')
    text.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }))
    expect(await answer).to.deep.include({ action: 'save', text: 'drop out' })
    const later = editor.edit(request())
    const latest = editor.edit(request({ text: 'again' }))
    expect(await later).to.equal(null)
    await editor.updateComplete
    ;((editor.shadowRoot as ShadowRoot).querySelector('dialog') as HTMLDialogElement).close()
    expect(await latest).to.equal(null)
  })

  describe('on a line whose chords can be changed', () => {
    const at = { bar: 0, index: 0 }
    const chords: LineChords = {
      units: [[{ lyrics: 'grace', chord: 'G', at }]],
      frame: { key: 'G', capo: 0, nashville: false, nashvilleMinor: 'relative-major' },
    }
    const parts = ({ editor, dialog }: Awaited<ReturnType<typeof open>>) => {
      const line = dialog.querySelector('line-chords') as LineChordsEditor
      return {
        line,
        details: dialog.querySelector('details') as HTMLDetailsElement,
        seenBy: dialog.querySelector('fieldset') as HTMLFieldSetElement,
        field: () => line.shadowRoot?.querySelector('input') as HTMLInputElement,
        focused: () => editor.shadowRoot?.activeElement?.localName,
        async unfold() {
          ;(dialog.querySelector('summary') as HTMLElement).click()
          await editor.updateComplete
          await line.updateComplete
          await Promise.resolve()
        },
      }
    }

    it('is the annotation first, with the chords folded away; a chord typed there goes with it', async () => {
      const opened = await open({ chords })
      const { details, seenBy, field, focused, unfold } = parts(opened)
      expect(details.open).to.equal(false)
      expect(focused()).to.equal('textarea')
      await expect(opened.editor).to.be.accessible(A11Y)
      await unfold()
      expect(details.open).to.equal(true)
      expect(focused()).to.equal('line-chords')
      // (who sees it is asked once there is something to see)
      expect(seenBy.hidden).to.equal(true)
      await expect(opened.editor).to.be.accessible(A11Y)
      type(opened.text, 'softly')
      await opened.editor.updateComplete
      expect(seenBy.hidden).to.equal(false)
      field().value = 'em'
      field().dispatchEvent(new Event('input'))
      opened.button('Done')?.click()
      expect(await opened.answer).to.deep.equal({
        action: 'save',
        text: 'softly',
        kind: 'private',
        changes: { chords: [{ at, to: 'Em' }], words: [] },
      })
    })

    it('stays open for the next line, at its chords, until it is folded', async () => {
      const opened = await open({ chords })
      const { details, focused, unfold } = parts(opened)
      await unfold()
      opened.button('Cancel')?.click()
      await opened.answer
      const again = opened.editor.edit(request({ chords: { ...chords } }))
      await waitUntil(
        () => opened.dialog.open && focused() === 'line-chords',
        'it is at the chords'
      )
      expect(details.open).to.equal(true)
      await unfold()
      expect(details.open).to.equal(false)
      opened.button('Cancel')?.click()
      await again
    })

    it('is done with Enter in the chord’s box, but not on a chord or with what is no chord', async () => {
      const opened = await open({ chords, isNew: false, text: 'softly' })
      const { line, field, details, unfold } = parts(opened)
      const enter = (on: Element | null | undefined) =>
        on?.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true })
        )
      await unfold()
      enter(line.shadowRoot?.querySelector('button'))
      field().dispatchEvent(
        new KeyboardEvent('keydown', { key: 'a', bubbles: true, composed: true })
      )
      field().value = 'hello'
      field().dispatchEvent(new Event('input'))
      await unfold()
      for (const label of ['Done', 'Delete']) opened.button(label)?.click()
      await opened.editor.updateComplete
      await line.updateComplete
      expect(opened.dialog.open).to.equal(true)
      expect(details.open).to.equal(true)
      expect(line.shadowRoot?.querySelector('.error')).to.not.equal(null)
      field().value = 'D'
      field().dispatchEvent(new Event('input'))
      enter(field())
      expect(await opened.answer).to.deep.include({
        text: 'softly',
        changes: { chords: [{ at, to: 'D' }], words: [] },
      })
    })

    it('says that there are words to change, where there are', async () => {
      const word = { parts: ['grace'], at: [{ bar: 0, voice: 0, event: 0, row: 0 }], sungIn: [] }
      const units = [[{ lyrics: 'grace', chord: 'G', at, word }]]
      const opened = await open({ chords: { ...chords, units } })
      expect(opened.dialog.querySelector('summary')?.textContent).to.equal('Edit chords and words')
      opened.button('Cancel')?.click()
      const alone = await open({ chords: { ...chords, units }, chordsOnly: true })
      expect(alone.dialog.querySelector('h2')?.textContent).to.equal('Chords and words of “grace”')
      alone.button('Cancel')?.click()
    })

    it('has only them where there are no annotations', async () => {
      const opened = await open({ chords, chordsOnly: true })
      expect(opened.text).to.equal(null)
      expect(opened.dialog.querySelector('details')).to.equal(null)
      expect(parts(opened).line.sungIn(at)).to.deep.equal([])
      opened.button('Cancel')?.click()
      expect(await opened.answer).to.equal(null)
    })
  })

  describe('where it opens', () => {
    const screen = (width: number, height: number) => {
      const was = [window.innerWidth, window.innerHeight]
      Object.defineProperty(window, 'innerWidth', { value: width, configurable: true })
      Object.defineProperty(window, 'innerHeight', { value: height, configurable: true })
      return () => {
        Object.defineProperty(window, 'innerWidth', { value: was[0], configurable: true })
        Object.defineProperty(window, 'innerHeight', { value: was[1], configurable: true })
      }
    }
    const beside = (top: number) => {
      const target = document.createElement('div')
      target.style.cssText = `position: fixed; left: 30px; top: ${top}px; width: 40px; height: 20px`
      document.body.append(target)
      return target
    }

    it('is at the top of a narrow screen, clear of the keyboard', async () => {
      const restore = screen(500, 700)
      try {
        const { dialog, button } = await open({ anchorElement: beside(400) })
        expect(dialog.style.top).to.equal('3rem')
        button('Cancel')?.click()
      } finally {
        restore()
      }
    })

    it('is under what was pressed on a wide screen, or over it if there is no room under', async () => {
      const restore = screen(1200, 2000)
      const low = beside(1900)
      const high = beside(100)
      try {
        const under = await open({ anchorElement: high })
        expect(Number.parseFloat(under.dialog.style.top)).to.be.closeTo(126, 1)
        under.button('Cancel')?.click()
        const over = await open({ anchorElement: low })
        expect(Number.parseFloat(over.dialog.style.top)).to.be.lessThan(1900)
        over.button('Cancel')?.click()
      } finally {
        restore()
        low.remove()
        high.remove()
      }
    })
  })

  describe('with an annotation to delete', () => {
    it('keeps all three buttons inside the dialog, which does not overflow sideways', async () => {
      const { dialog } = await open({ isNew: false, text: 'repeat 4×', kind: 'shared' })
      const box = dialog.getBoundingClientRect()
      const buttons = Array.from(dialog.querySelectorAll<HTMLButtonElement>('.actions button'))
      expect(buttons.map(each => each.textContent?.trim())).to.deep.equal([
        'Delete',
        'Cancel',
        'Done',
      ])
      for (const button of buttons) {
        const at = button.getBoundingClientRect()
        expect(at.left, button.textContent ?? '').to.be.at.least(box.left)
        expect(at.right, button.textContent ?? '').to.be.at.most(box.right)
        expect(at.bottom, button.textContent ?? '').to.be.at.most(box.bottom)
      }
      expect(dialog.scrollWidth).to.be.at.most(dialog.clientWidth)
      dialog.close()
    })
  })
})
