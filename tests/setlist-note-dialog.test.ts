/** The dialog that writes the note on a whole setlist (setlist-note-dialog.ts) */
import { expect, fixture, html } from '@open-wc/testing'
import type { SetlistNoteDialog } from '../src/components/setlist-note-dialog.ts'
import '../src/components/setlist-note-dialog.ts'
import { must } from './must.ts'
import { A11Y } from './test-helpers.ts'

const { describe, it } = window

describe('setlist-note-dialog', () => {
  const edit = async (note: string) => {
    const element = await fixture<SetlistNoteDialog>(
      html`<setlist-note-dialog></setlist-note-dialog>`
    )
    const answer = element.edit(note)
    await element.updateComplete
    const text = must(element.shadowRoot?.querySelector('textarea'))
    const press = (id: string) =>
      must(element.shadowRoot?.querySelector<HTMLButtonElement>(`#${id}`)).click()
    const type = (value: string) => {
      text.value = value
      text.dispatchEvent(new Event('input'))
    }
    return { element, answer, text, press, type }
  }

  it('starts from the note as it is, says who will see it, and answers with what was typed', async () => {
    const { element, answer, text, press, type } = await edit('Practice at 9')
    expect(text.value).to.equal('Practice at 9')
    expect(element.shadowRoot?.querySelector('#seen-by')?.textContent).to.contain('share link')
    await expect(element).to.be.accessible(A11Y)
    type('  Practice at 10\n')
    press('save')
    expect(await answer).to.equal('Practice at 10')
  })

  it('answers with nothing written when the note is cleared, and not at all when cancelled', async () => {
    const cleared = await edit('Practice at 9')
    cleared.type(' ')
    cleared.press('save')
    expect(await cleared.answer).to.equal('')

    const cancelled = await edit('Practice at 9')
    cancelled.type('Something else')
    cancelled.press('cancel')
    expect(await cancelled.answer).to.equal(undefined)
  })

  it('gives up on the first question when it is asked again', async () => {
    const { element, answer } = await edit('One')
    void element.edit('Two')
    expect(await answer).to.equal(undefined)
  })
})
