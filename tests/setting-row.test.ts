import { expect, fixture, html } from '@open-wc/testing'
import { LitElement } from 'lit'
import { renderCheckboxSetting, renderSetting } from '../src/components/setting-row.ts'
import { fieldStyles, settingStyles } from '../src/components/shared-styles.ts'
import { must } from './must.ts'
import { A11Y } from './test-helpers.ts'

const { describe, it } = window

/** A panel with a row of each kind, in a shadow root as the app has them */
class TestSettings extends LitElement {
  static override styles = [settingStyles, fieldStyles]
  changes: boolean[] = []
  override render() {
    return html`<div class="settings">
      ${renderCheckboxSetting(
        { id: 'plain', label: 'Keep awake', description: 'While a setlist is open' },
        true,
        on => this.changes.push(on)
      )}
      ${renderCheckboxSetting(
        { id: 'off', label: 'Off', indent: true, disabled: true },
        false,
        on => this.changes.push(on)
      )}
      ${renderSetting(
        { id: 'choice', label: 'Songs ready ahead' },
        html`<select id="choice"><option>Automatic</option></select>`
      )}
      ${renderSetting(
        { id: 'wide', label: 'Pad set' },
        html`<select id="wide" class="field"><option>Warm</option></select>`,
        { wide: true }
      )}
    </div>`
  }
}
customElements.define('test-settings', TestSettings)

describe('setting-row', () => {
  const show = async (width: string) => {
    const box = await fixture<HTMLElement>(
      html`<div style="width: ${width}"><test-settings></test-settings></div>`
    )
    const el = must(box.querySelector<TestSettings>('test-settings'))
    await el.updateComplete
    const root = must(el.shadowRoot)
    return { el, find: <T extends HTMLElement>(what: string) => must(root.querySelector<T>(what)) }
  }

  it('turns a checkbox with a tap anywhere on its row, and says what it is now', async () => {
    const { el, find } = await show('300px')
    find('#plain-text').click()
    expect(find<HTMLInputElement>('#plain').checked).to.equal(false)
    find('label[for="plain"]').click()
    expect(el.changes).to.deep.equal([false, true])
  })

  it('leaves a disabled setting alone', async () => {
    const { el, find } = await show('300px')
    find('label[for="off"]').click()
    expect(el.changes).to.deep.equal([])
    expect(find('label[for="off"]').className).to.equal('setting checkbox indent disabled')
  })

  it('has rows big enough to tap, and as wide as the panel, on a phone', async () => {
    const { el } = await show('240px')
    const rows = [...must(el.shadowRoot).querySelectorAll<HTMLElement>('.setting')]
    expect(rows).to.have.length(4)
    for (const row of rows) {
      expect(row.offsetHeight, row.textContent ?? '').to.be.at.least(44)
      expect(row.scrollWidth, row.textContent ?? '').to.be.at.most(row.clientWidth)
    }
  })

  it('puts a control beside its words, and a wide one under them', async () => {
    const { find } = await show('600px')
    const top = (what: string) => find(what).getBoundingClientRect().top
    const bottom = (what: string) => find(what).getBoundingClientRect().bottom
    expect(top('#choice')).to.be.lessThan(bottom('label[for="choice"]'))
    expect(top('#wide')).to.be.at.least(bottom('label[for="wide"]'))
  })

  it('is accessible, with a checkbox named by its label alone', async () => {
    const { el, find } = await show('300px')
    await expect(el).to.be.accessible(A11Y)
    const input = find('#plain')
    expect(find(`#${input.getAttribute('aria-labelledby')}`).textContent).to.equal('Keep awake')
    expect(find(`#${input.getAttribute('aria-describedby')}`).textContent).to.equal(
      'While a setlist is open'
    )
    expect(find('#off').hasAttribute('aria-describedby')).to.equal(false)
  })
})
