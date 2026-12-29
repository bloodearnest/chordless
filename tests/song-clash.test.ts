import { expect, fixture, html } from '@open-wc/testing'
import '../src/components/song-clash.ts'
import type { SongClash } from '../src/components/song-clash.ts'
import { setRouter } from '../src/js/app/navigation.ts'
import { LibraryClashChanged } from '../src/js/sync/library-song-sync.ts'
import type { ClashListItem, ClashPageData } from '../src/js/sync/song-clash-page.ts'
import { waitUntil } from './test-helpers.ts'

const { describe, it, afterEach } = window

const CHART = '{title: Song}\n{comment: Verse 1}\n[G]Amazing grace\n[C]how sweet the sound'

const side = (chart: string, overrides: Partial<ClashPageData['device']> = {}) => ({
  chart,
  key: 'G',
  title: 'Song',
  variantLabel: '',
  isDefault: true,
  origin: 'songselect',
  ...overrides,
})

const data = (overrides: Partial<ClashPageData> = {}): ClashPageData => ({
  uuid: 's1',
  title: 'Song',
  kind: 'chart',
  library: "Grace Church's library",
  shownVersion: 3,
  device: side(`${CHART}\n[G]Hold the last chord`),
  other: side(`${CHART.replace('sweet', 'lovely')}`),
  canSend: true,
  ...overrides,
})

type Choice = Parameters<SongClash['choose']>[1]

/** The page, with what it reads and does given: and what it was asked to choose */
async function page(
  clash: ClashPageData | undefined,
  options: { choose?: SongClash['choose']; uuid?: string; list?: ClashListItem[] } = {}
) {
  const chosen: Choice[] = []
  let loads = 0
  const element = await fixture<SongClash>(html`<song-clash
    .uuid=${options.uuid ?? 's1'}
    .load=${async () => {
      loads++
      return clash
    }}
    .choose=${
      options.choose ??
      (async (_data: ClashPageData, choice: Choice) => {
        chosen.push(choice)
      })
    }
    .list=${async () => options.list ?? []}
  ></song-clash>`)
  await element.updateComplete
  await new Promise(resolve => setTimeout(resolve))
  await element.updateComplete
  return { element, chosen, loads: () => loads }
}

const buttons = (element: SongClash) =>
  [...(element.shadowRoot?.querySelectorAll('button.btn') ?? [])] as HTMLButtonElement[]
const text = (element: SongClash) => element.shadowRoot?.textContent?.replace(/\s+/g, ' ') ?? ''

describe('song-clash', () => {
  let went: string[] = []
  afterEach(() => setRouter(null))
  const routed = () => {
    went = []
    setRouter({
      navigate: async url => {
        went.push(url)
        return true
      },
    })
  }

  it('names the song and where the other version is, and shows only the lines that differ', async () => {
    const { element } = await page(data())
    expect(text(element)).to.contain('"Song" was changed in two places')
    expect(text(element)).to.contain(
      "This device and Grace Church's library each have their own version"
    )
    const lines = [...(element.shadowRoot?.querySelectorAll('.lines') ?? [])]
    expect(lines.map(group => group.querySelector('h3')?.textContent)).to.deep.equal([
      'Only on this device',
      "Only in Grace Church's library",
    ])
    expect(lines[0].querySelector('pre')?.textContent).to.contain('Hold the last chord')
    expect(lines[0].querySelector('pre')?.textContent).to.contain('how sweet the sound')
    expect(lines[1].querySelector('pre')?.textContent).to.contain('how lovely the sound')
    expect(element.shadowRoot?.querySelector('details chart-diff'), 'the whole charts are there to open').to.not.equal(null) // biome-ignore format: one line
    expect(element.shadowRoot?.querySelector('details')?.open).to.equal(false)
  })

  it('counts the lines it does not show, and the whole charts are one press away', async () => {
    const many = Array.from({ length: 12 }, (_, index) => `line ${index}`).join('\n')
    const { element } = await page(data({ device: side(many), other: side('') }))
    expect(text(element)).to.contain('…and 4 more lines')
  })

  it("sends this device's version when that is chosen, and then goes to the song", async () => {
    routed()
    const { element, chosen } = await page(data())
    expect(buttons(element)[0].textContent?.trim()).to.equal('Use the version on this device')
    buttons(element)[0].click()
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(chosen).to.deep.equal([{ choice: 'device', keepDevice: true }])
    expect(went).to.deep.equal(['/songs/s1'])
  })

  it("takes the library's version, keeping this device's chart as another version, unless told not to", async () => {
    routed()
    const { element, chosen } = await page(data())
    const [, library] = buttons(element)
    expect(library.textContent?.trim()).to.equal("Use the version in Grace Church's library")
    const [keep, discard] = [...(element.shadowRoot?.querySelectorAll('input[type=radio]') ?? [])] as HTMLInputElement[] // biome-ignore format: one line
    expect(keep.checked, 'keeping is the default').to.equal(true)
    expect(text(element)).to.not.contain("can't be undone")
    library.click()
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(chosen).to.deep.equal([{ choice: 'library', keepDevice: true }])
    expect(discard.checked).to.equal(false)
  })

  it('says what discarding loses, on the button and beside it, before it is done', async () => {
    routed()
    const { element, chosen } = await page(data())
    const radios = [
      ...(element.shadowRoot?.querySelectorAll('input[type=radio]') ?? []),
    ] as HTMLInputElement[]
    radios[1].click()
    await element.updateComplete
    const [, library] = buttons(element)
    expect(library.textContent?.trim()).to.equal(
      "Discard and use the version in Grace Church's library"
    )
    expect(library.classList.contains('danger')).to.equal(true)
    expect(text(element)).to.contain(
      'This device\'s changes to "Song" will be deleted. This can\'t be undone.'
    )
    expect(chosen, 'nothing is done by choosing to discard').to.deep.equal([])
    library.click()
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(chosen).to.deep.equal([{ choice: 'library', keepDevice: false }])
  })

  it('has nothing to keep or discard when only the details differ, and lists what does', async () => {
    const same = side(CHART)
    const { element } = await page(
      data({
        kind: 'details',
        device: { ...same, key: 'D', origin: 'songselect' },
        other: { ...same, key: 'A', origin: 'manual' },
      })
    )
    expect(
      element.shadowRoot?.querySelector('input[type=radio]'),
      'no choice of keeping a chart'
    ).to.equal(null)
    expect(element.shadowRoot?.querySelector('.lines'), 'no lines of a chart').to.equal(null)
    const rows = [...(element.shadowRoot?.querySelectorAll('tbody tr') ?? [])].map(row =>
      [...row.children].map(cell => cell.textContent?.trim())
    )
    expect(rows).to.deep.equal([
      ['Key', 'D', 'A'],
      ['Where it came from', 'SongSelect', 'Typed or pasted'],
    ])
    expect(text(element)).to.contain('The details on this device are replaced.')
  })

  it("offers only the library's version to someone who may not write to it", async () => {
    const { element } = await page(data({ canSend: false }))
    expect(buttons(element).map(button => button.textContent?.trim())).to.deep.equal([
      "Use the version in Grace Church's library",
    ])
  })

  it('lists every detail that differs, with the origins in words', async () => {
    const same = side(CHART)
    const { element } = await page(
      data({
        kind: 'details',
        device: {
          ...same,
          title: 'Old name',
          variantLabel: '',
          isDefault: false,
          origin: 'songselect-lead-sheet',
        },
        other: {
          ...same,
          title: 'New name',
          variantLabel: 'Acoustic',
          isDefault: true,
          origin: null,
        },
      })
    )
    const rows = [...(element.shadowRoot?.querySelectorAll('tbody tr') ?? [])].map(row =>
      [...row.children].map(cell => cell.textContent?.trim())
    )
    expect(rows).to.deep.equal([
      ['Title', 'Old name', 'New name'],
      ['Name of this variant', 'None', 'Acoustic'],
      ['Shown first', 'No', 'Yes'],
      ['Where it came from', 'SongSelect lead sheet', 'None'],
    ])
    const origins = async (device: string | null, other: string | null) => {
      const { element: shown } = await page(
        data({
          kind: 'details',
          device: { ...same, origin: device },
          other: { ...same, origin: other },
        })
      )
      return [...(shown.shadowRoot?.querySelectorAll('tbody tr td') ?? [])].map(cell =>
        cell.textContent?.trim()
      )
    }
    expect(await origins('file', 'paste')).to.deep.equal(['A file', 'Typed or pasted'])
    expect(await origins('a-new-source', 'manual')).to.deep.equal([
      'a-new-source',
      'Typed or pasted',
    ])
  })

  it('says what discarding loses only while it is chosen, and keeps the version when that is chosen again', async () => {
    const { element } = await page(data())
    const radios = () => [...(element.shadowRoot?.querySelectorAll('input[type=radio]') ?? [])] as HTMLInputElement[] // biome-ignore format: one line
    radios()[1].click()
    await element.updateComplete
    expect(text(element)).to.contain("can't be undone")
    radios()[0].click()
    await element.updateComplete
    expect(text(element)).to.not.contain("can't be undone")
    expect(buttons(element)[1].textContent?.trim()).to.equal(
      "Use the version in Grace Church's library"
    )
  })

  it('offers to try a choice again when it could not be made, and does it', async () => {
    routed()
    let tries = 0
    const { element } = await page(data(), {
      choose: async () => {
        if (++tries === 1) throw new Error('offline')
      },
    })
    buttons(element)[0].click()
    await new Promise(resolve => setTimeout(resolve, 30))
    expect(tries).to.equal(1)
    const toast = document.querySelector('app-toast') as HTMLElement
    const again = [...(toast.shadowRoot?.querySelectorAll('button') ?? [])].find(button =>
      button.textContent?.includes('Try again')
    )
    expect(again, 'the toast offers to try again').to.not.equal(undefined)
    again?.click()
    await new Promise(resolve => setTimeout(resolve, 30))
    expect(tries, 'and it does').to.equal(2)
    expect(went).to.deep.equal(['/songs/s1'])
  })

  it('says the list could not be read, when it cannot', async () => {
    const element = await fixture<SongClash>(html`<song-clash
      .uuid=${''}
      .list=${async () => {
        throw new Error('offline')
      }}
    ></song-clash>`)
    await new Promise(resolve => setTimeout(resolve, 20))
    await element.updateComplete
    expect(text(element)).to.contain('could not be compared')
  })

  it('says so, and offers the way back, when the song does not need a choice', async () => {
    const { element } = await page(undefined)
    expect(text(element)).to.contain('This song does not need a choice now.')
    expect(element.shadowRoot?.querySelector('a')?.getAttribute('href')).to.equal('/songs/s1')
    expect(buttons(element)).to.have.length(0)
  })

  it('shows what the library has now, to choose over, when it changed while the person looked', async () => {
    const { element, loads } = await page(data(), {
      choose: async () => {
        throw new LibraryClashChanged()
      },
    })
    buttons(element)[0].click()
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(loads(), 'it is read again').to.equal(2)
    expect(buttons(element), 'and the choice is there again').to.have.length(2)
    expect(buttons(element)[0].disabled).to.equal(false)
  })

  it('stays on the page, with the choice open, when a choice could not be made', async () => {
    routed()
    const { element } = await page(data(), {
      choose: async () => {
        throw new Error('offline')
      },
    })
    buttons(element)[1].click()
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(went, 'it did not go anywhere').to.deep.equal([])
    expect(buttons(element)[1].disabled, 'and it can be tried again').to.equal(false)
  })

  it('keeps the buttons off while a choice is being made', async () => {
    routed()
    let finish: (() => void) | undefined
    const { element } = await page(data(), {
      choose: () => new Promise<void>(resolve => (finish = resolve)),
    })
    buttons(element)[0].click()
    await element.updateComplete
    expect(buttons(element).map(button => button.disabled)).to.deep.equal([true, true])
    expect(went).to.deep.equal([])
    if (!finish) throw new Error('The choice never started')
    finish()
    await waitUntil(() => went.length > 0, 'navigation after choosing a version')
    expect(went).to.deep.equal(['/songs/s1'])
  })

  it('lists the songs waiting for a choice, each a link to its page, or says there are none', async () => {
    const listed = await page(undefined, {
      uuid: '',
      list: [{ uuid: 'a b', title: 'Song', library: 'your library' }],
    })
    const link = listed.element.shadowRoot?.querySelector('li a')
    expect(link?.getAttribute('href')).to.equal('/songs/a%20b?clash')
    expect(link?.textContent).to.contain('Choose a version of "Song"')
    expect(link?.textContent).to.contain('your library')
    const empty = await page(undefined, { uuid: '', list: [] })
    expect(text(empty.element)).to.contain('No songs are waiting for a choice.')
  })

  it('says the two could not be compared, and the changes are safe, when they cannot be read', async () => {
    const element = await fixture<SongClash>(html`<song-clash
      .uuid=${'s1'}
      .load=${async () => {
        throw new Error('offline')
      }}
    ></song-clash>`)
    await new Promise(resolve => setTimeout(resolve, 20))
    await element.updateComplete
    expect(text(element)).to.contain('could not be compared. Your changes on this device are safe.')
  })
})
