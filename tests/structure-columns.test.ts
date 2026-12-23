/** A song's structures side by side (structure-columns.ts): the library's screen and the setlist's dialog test what they put in them */
import { expect, fixture, html } from '@open-wc/testing'
import type { StructureColumns } from '../src/components/structure-columns.ts'
import '../src/components/structure-columns.ts'

const { describe, it } = window

describe('structure-columns', () => {
  it('shows nothing for a song with no structures', async () => {
    const element = await fixture<StructureColumns>(html`<structure-columns></structure-columns>`)
    expect(element.shadowRoot?.querySelector('.columns')).to.equal(null)
  })

  it('says where the lead sheet’s sections have the chart’s names', async () => {
    const structure = {
      name: 'sheet' as const,
      runs: [{ section: { id: 'v', name: 'Verse 1' }, times: 1 }],
      parts: [],
      isDefault: true,
      why: [],
      sure: true,
      chartNames: true,
    }
    const element = await fixture<StructureColumns>(
      html`<structure-columns .structures=${[structure]}></structure-columns>`
    )
    const why = () => element.shadowRoot?.querySelector('.why')?.textContent
    expect(why()).to.contain('doesn’t name its sections')
    element.structures = [{ ...structure, chartNames: false }]
    await element.updateComplete
    expect(why()).to.equal(undefined)
  })
})
