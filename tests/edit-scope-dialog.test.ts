/** The question asked before a change to a setlist someone else leads (edit-scope-dialog.ts): for everyone, or only for yourself */
import { expect, fixture, html } from '@open-wc/testing'
import type { EditScopeDialog, EditScopeQuestion } from '../src/components/edit-scope-dialog.ts'
import '../src/components/edit-scope-dialog.ts'
import { must } from './must.ts'
import { A11Y } from './test-helpers.ts'

const { describe, it } = window

describe('edit-scope-dialog', () => {
  const ask = async (question: EditScopeQuestion) => {
    const element = await fixture<EditScopeDialog>(html`<edit-scope-dialog></edit-scope-dialog>`)
    const answer = element.choose(question)
    await element.updateComplete
    return { element, answer }
  }
  const button = (element: EditScopeDialog, id: string) =>
    element.shadowRoot?.querySelector<HTMLButtonElement>(`#${id}`)
  const modal = (element: EditScopeDialog) => must(element._modal.value)

  it('says whose setlist it is, and answers with who the change is for', async () => {
    const { element, answer } = await ask({ leader: 'Ruth' })
    expect(modal(element).heading).to.equal('This is Ruth’s setlist')
    await expect(element).to.be.accessible(A11Y)
    must(button(element, 'scope-everyone')).click()
    expect(await answer).to.equal('everyone')

    const again = element.choose({ leader: 'Ruth' })
    await element.updateComplete
    must(button(element, 'scope-me')).click()
    expect(await again).to.equal('me')
  })

  it('has no answer when it is closed, or asked again before it had one', async () => {
    const { element, answer } = await ask({})
    expect(modal(element).heading).to.equal('This is someone else’s setlist')
    const second = element.choose({})
    expect(await answer).to.equal(undefined)
    await element.updateComplete
    modal(element).close()
    expect(await second).to.equal(undefined)
  })

  it('offers no “just for me” for what has no personal form', async () => {
    const { element, answer } = await ask({ leader: 'Ruth', sharedOnly: true })
    expect(button(element, 'scope-me')).to.equal(null)
    must(button(element, 'scope-everyone')).click()
    expect(await answer).to.equal('everyone')
  })
})
