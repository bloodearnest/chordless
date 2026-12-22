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
})
