import { expect } from '@open-wc/testing'
import { type HelpSection, helpFor } from '../src/js/app/help-content.ts'
import type { Route } from '../src/js/app/router.ts'

const { describe, it } = window

describe('helpFor', () => {
  it('has the overview help for a setlist or share overview, and the song help for a song', () => {
    for (const route of [
      { name: 'setlist', setlistId: 'a', songIndex: -1 },
      { name: 'share', fileId: 'f', songIndex: -1 },
    ] as const satisfies Route[])
      expect(helpFor(route)?.title).to.equal('Setlist Overview')
    for (const route of [
      { name: 'setlist', setlistId: 'a', songIndex: 0 },
      { name: 'setlist', setlistId: 'a', songIndex: 2 },
      { name: 'share', fileId: 'f', songIndex: 1 },
    ] as const satisfies Route[])
      expect(helpFor(route)?.title).to.equal('Setlist Song')
  })

  it('has the library help for the song library, searched or on a song', () => {
    for (const route of [
      { name: 'songs' },
      { name: 'songs', search: 'grace' },
      { name: 'songs', songUuid: 'u' },
    ] as const satisfies Route[])
      expect(helpFor(route)?.title).to.equal('Song Library')
  })

  it('has help for the setlists, importing, this device, the account and a church, headed as their pages are', () => {
    for (const [route, title] of [
      [{ name: 'home' }, 'Setlists'],
      [{ name: 'home', shared: true }, 'Setlists'],
      [{ name: 'import-song' }, 'Import Songs'],
      [{ name: 'import-setlist' }, 'Import a Setlist'],
      [{ name: 'import-setlist', importId: 'i' }, 'Import a Setlist'],
      [{ name: 'device' }, 'This device'],
      [{ name: 'account' }, 'Account and Teams'],
      [{ name: 'church', churchId: 'c' }, 'Church'],
      [{ name: 'church-activity', churchId: 'c' }, 'Activity'],
    ] as const satisfies [Route, string][])
      expect(helpFor(route)?.title).to.equal(title)
  })

  it('has none for the other pages, nor for adding a lead sheet, which says what to do itself', () => {
    for (const route of [
      { name: 'import-song', songUuid: 'u' },
      { name: 'about' },
      { name: 'not-found', path: '/x' },
    ] as const satisfies Route[])
      expect(helpFor(route)).to.equal(undefined)
    expect(helpFor(null)).to.equal(undefined)
  })

  it('has sections with something to say', () => {
    for (const route of [
      { name: 'home' },
      { name: 'import-song' },
      { name: 'import-setlist' },
      { name: 'device' },
      { name: 'account' },
      { name: 'church', churchId: 'c' },
      { name: 'church-activity', churchId: 'c' },
      { name: 'songs' },
      { name: 'setlist', setlistId: 'a', songIndex: -1 },
      { name: 'setlist', setlistId: 'a', songIndex: 0 },
    ] as const satisfies Route[]) {
      const page = helpFor(route)
      expect(page?.intro.length, page?.title).to.be.greaterThan(0)
      for (const section of page?.sections ?? []) checkSection(section)
    }
  })
})

function checkSection(section: HelpSection) {
  expect(section.heading).to.not.equal('')
  for (const item of section.items ?? []) {
    expect(item.text).to.not.equal('')
  }
}
