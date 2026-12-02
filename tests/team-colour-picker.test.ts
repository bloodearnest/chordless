import { expect, fixture, html } from '@open-wc/testing'
import {
  TeamColourChangeEvent,
  type TeamColourPicker,
} from '../src/components/team-colour-picker.ts'
import '../src/components/team-colour-picker.ts'
import { TEAM_COLOURS } from '../src/js/team-colours.ts'

const { describe, it } = window

const swatches = (el: TeamColourPicker) => [...(el.shadowRoot?.querySelectorAll('button') ?? [])]

describe('team colour picker', () => {
  it('offers the palette, named, with the chosen colour pressed', async () => {
    const el = await fixture<TeamColourPicker>(
      html`<team-colour-picker team-name="Youth" colour=${TEAM_COLOURS[3].toUpperCase()}></team-colour-picker>`
    )
    expect(swatches(el)).to.have.length(TEAM_COLOURS.length)
    expect(swatches(el).map(swatch => swatch.getAttribute('aria-label'))).to.include('Purple')
    expect(swatches(el).map(swatch => swatch.getAttribute('aria-pressed'))).to.deep.equal(
      TEAM_COLOURS.map((_, at) => String(at === 3))
    )
    expect(el.shadowRoot?.querySelector('[role="group"]')?.getAttribute('aria-label')).to.equal(
      'Colour of Youth'
    )
  })

  it('says which colour was chosen, and none when the chosen one is pressed again', async () => {
    const el = await fixture<TeamColourPicker>(
      html`<team-colour-picker colour=${TEAM_COLOURS[1]}></team-colour-picker>`
    )
    const chosen: (string | null)[] = []
    el.addEventListener(TeamColourChangeEvent.type, event =>
      chosen.push((event as TeamColourChangeEvent).colour)
    )
    swatches(el)[0].click()
    swatches(el)[1].click()
    expect(chosen).to.deep.equal([TEAM_COLOURS[0], null])
  })

  it('has nothing pressed for a team with no colour, and cannot be pressed when disabled', async () => {
    const el = await fixture<TeamColourPicker>(
      html`<team-colour-picker disabled></team-colour-picker>`
    )
    expect(swatches(el).some(swatch => swatch.getAttribute('aria-pressed') === 'true')).to.equal(
      false
    )
    expect(swatches(el).every(swatch => swatch.disabled)).to.equal(true)
  })
})
