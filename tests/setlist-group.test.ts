import { expect, fixture, html } from '@open-wc/testing'
import '../src/components/setlist-group.ts'
import type { SetlistGroup } from '../src/components/setlist-group.ts'

import { must } from './must.ts'

const { describe, it } = window

describe('setlist-group', () => {
  const rows = (group: SetlistGroup) =>
    Array.from(group.shadowRoot?.querySelectorAll<HTMLAnchorElement>('.setlist-button') ?? [])

  it('lists its setlists under the heading, each linking to the setlist', async () => {
    const group = await fixture<SetlistGroup>(html`<setlist-group heading="2026"></setlist-group>`)
    group.setlists = [
      { id: 'a', name: 'Harvest', songCount: 3 },
      { id: 'b', displayName: '25 Oct - Harvest', name: 'x', url: '/setlist/custom', songCount: 1 },
    ] as SetlistGroup['setlists']
    await group.updateComplete

    expect(group.shadowRoot?.querySelector('.group-header')?.textContent?.trim()).to.equal('2026')
    expect(rows(group).map(row => row.getAttribute('href'))).to.deep.equal([
      '/setlist/a',
      '/setlist/custom',
    ])
    expect(rows(group).map(row => row.querySelector('.setlist-name')?.textContent)).to.deep.equal([
      'Harvest',
      '25 Oct - Harvest',
    ])
    expect(
      rows(group).map(row => row.querySelector('.setlist-song-count')?.textContent?.trim())
    ).to.deep.equal(['3 songs', '1 song'])
  })

  it('names the leader under a setlist that has one', async () => {
    const group = await fixture<SetlistGroup>(html`<setlist-group heading="2026"></setlist-group>`)
    group.setlists = [
      { id: 'a', name: 'Harvest', leader: 'Ann' },
      { id: 'b', name: 'Advent', leader: '' },
    ] as SetlistGroup['setlists']
    await group.updateComplete

    expect(rows(group).map(row => row.querySelector('.setlist-leader')?.textContent)).to.deep.equal(
      ['Ann', undefined]
    )
  })

  it('tags a setlist with its space in one colour, beside the song count, when it is told', async () => {
    const group = await fixture<SetlistGroup>(html`<setlist-group heading="2026"></setlist-group>`)
    group.setlists = [
      {
        id: 'a',
        name: 'Harvest',
        leader: 'Ann',
        type: 'Church Service',
        space: 'Gateway',
        spaceColour: '#2477ad',
      },
      { id: 'b', name: 'Advent' },
    ] as SetlistGroup['setlists']
    await group.updateComplete

    const meta = rows(group).map(row =>
      row.querySelector('.setlist-meta')?.textContent?.replace(/\s+/g, ' ').trim()
    )
    expect(meta).to.deep.equal(['Ann · Church Service', undefined])
    const tag = must(rows(group)[0].querySelector<HTMLElement>('.setlist-end .setlist-space'))
    expect(tag.textContent).to.equal('Gateway')
    expect(tag.style.getPropertyValue('--tag')).to.equal('#2477ad')
    expect(tag.nextElementSibling?.classList.contains('setlist-song-count')).to.equal(true)
    expect(rows(group)[1].querySelector('.setlist-space')).to.equal(null)
  })

  it('tags a setlist whose space has no colour with no colour of its own', async () => {
    const group = await fixture<SetlistGroup>(html`<setlist-group heading="2026"></setlist-group>`)
    group.setlists = [{ id: 'a', name: 'Harvest', space: 'Gateway' }] as SetlistGroup['setlists']
    await group.updateComplete
    const tag = must(rows(group)[0].querySelector<HTMLElement>('.setlist-space'))
    expect(tag.textContent).to.equal('Gateway')
    expect(tag.style.getPropertyValue('--tag')).to.equal('')
  })

  it('writes a tag’s name in black or white, whichever reads on its colour', async () => {
    const group = await fixture<SetlistGroup>(html`<setlist-group heading="2026"></setlist-group>`)
    group.setlists = [
      { id: 'a', name: 'Dark', space: 'Gateway', spaceColour: '#2477ad' },
      { id: 'b', name: 'Light', space: 'Youth', spaceColour: '#ffff00' },
    ] as SetlistGroup['setlists']
    await group.updateComplete
    const text = (at: number) =>
      must(rows(group)[at].querySelector<HTMLElement>('.setlist-space')).style.getPropertyValue(
        '--tag-text'
      )
    expect(text(0)).to.equal('#ffffff')
    expect(text(1)).to.equal('#000000')
  })

  it('names the type of service, unless it is Other', async () => {
    const group = await fixture<SetlistGroup>(html`<setlist-group heading="2026"></setlist-group>`)
    group.setlists = [
      { id: 'a', type: 'Church Service', leader: 'Ann' },
      { id: 'b', type: 'Event' },
      { id: 'c', type: 'Other', leader: 'Bob' },
    ] as SetlistGroup['setlists']
    await group.updateComplete

    expect(
      rows(group).map(row => row.querySelector('.setlist-meta')?.textContent?.trim())
    ).to.deep.equal(['Ann · Church Service', 'Event', 'Bob'])
  })

  it('counts the songs itself when it is not told how many, and says 0 for none', async () => {
    const group = await fixture<SetlistGroup>(html`<setlist-group heading="2026"></setlist-group>`)
    group.setlists = [
      { id: 'a', songs: [{}, {}] },
      { id: 'b' },
    ] as unknown as SetlistGroup['setlists']
    await group.updateComplete
    expect(
      rows(group).map(row => row.querySelector('.setlist-song-count')?.textContent?.trim())
    ).to.deep.equal(['2 songs', '0 songs'])
    expect(rows(group).map(row => row.querySelector('.setlist-name')?.textContent)).to.deep.equal([
      '',
      '',
    ])
  })

  it('opens and closes when the heading is pressed', async () => {
    const group = await fixture<SetlistGroup>(html`<setlist-group heading="2026"></setlist-group>`)
    const header = group.shadowRoot?.querySelector('.group-header') as HTMLButtonElement
    expect(header.getAttribute('aria-expanded')).to.equal('false')
    header.click()
    await group.updateComplete
    expect(group.expanded).to.equal(true)
    expect(header.getAttribute('aria-expanded')).to.equal('true')
    header.click()
    await group.updateComplete
    expect(group.expanded).to.equal(false)
  })
})
