/**
 * A Personal space's list of people (people-list.ts): the people who lead its setlists, in one table that sorts and searches,
 * with an editor for one person.
 */
import { expect } from '@open-wc/testing'
import { nothing } from 'lit'
import '../src/components/people-list.ts'
import type { PeopleList } from '../src/components/people-list.ts'
import type { Person, Space } from '../src/js/data-types.ts'
import { openSpace } from '../src/js/db.ts'
import { createSpace, deleteSpace, updateSpace } from '../src/js/spaces/space.ts'
import { must } from './must.ts'
import { clearToasts, suppressConsoleLogs, waitUntil } from './test-helpers.ts'

const { describe, it, afterEach } = window

suppressConsoleLogs()

const person = (id: string, name: string, emails: string[]): Person => ({
  id,
  name,
  emails,
  modifiedDate: '2026-11-17T00:00:00Z',
})

describe('people-list', () => {
  let list: PeopleList
  const made: string[] = []

  const text = () => (list.shadowRoot?.textContent ?? '').replace(/\s+/g, ' ')
  const rowsText = () =>
    Array.from(list.shadowRoot?.querySelectorAll('tbody tr') ?? []).map(row =>
      (row.querySelector('.name')?.textContent ?? '').trim()
    )
  const button = (label: string, within: ParentNode | null = list.shadowRoot) =>
    must(
      Array.from(within?.querySelectorAll<HTMLButtonElement>('button') ?? []).find(each =>
        each.textContent?.includes(label)
      )
    )
  const rowOf = (name: string) =>
    must(
      Array.from(list.shadowRoot?.querySelectorAll('tbody tr') ?? []).find(row =>
        row.querySelector('.name')?.textContent?.includes(name)
      )
    )
  async function until(condition: () => unknown, what: string) {
    await waitUntil(() => condition(), what, { timeout: 2000 })
    expect(condition(), what).to.be.ok
  }

  async function withPeople(shared: Space, people: Person[]) {
    const db = await openSpace(shared.id)
    try {
      await db.savePeople(people)
    } finally {
      db.db?.close()
    }
  }

  async function open(shared: Space) {
    list = document.createElement('people-list')
    list.space = shared
    document.body.append(list)
    await list.updateComplete
    await until(() => list._loaded, 'the people to be read')
    await list.updateComplete
  }

  afterEach(async () => {
    list?.remove()
    clearToasts()
    for (const id of made.splice(0)) await deleteSpace(id).catch(() => {})
  })

  it('is nothing without a space', async () => {
    list = document.createElement('people-list')
    document.body.append(list)
    await list.updateComplete
    expect(list.shadowRoot?.querySelector('table')).to.equal(null)
  })

  it('has a search box only for a long list, and says nobody matches when a search finds none', async () => {
    const created = await createSpace(`People ${crypto.randomUUID().slice(0, 8)}`)
    made.push(created.id)
    await open(created)
    expect(list.shadowRoot?.querySelector('input[type="search"]')).to.equal(null)
    const many = Array.from({ length: 9 }, (_, n) => person(`p${n}`, `Person ${n}`, []))
    await withPeople(created, many)
    await list.load()
    await list.updateComplete
    const search = must(list.shadowRoot?.querySelector<HTMLInputElement>('input[type="search"]'))
    search.value = 'person 3'
    search.dispatchEvent(new Event('input'))
    await list.updateComplete
    expect(rowsText()).to.deep.equal(['Person 3'])
    search.value = 'zzz'
    search.dispatchEvent(new Event('input'))
    await list.updateComplete
    expect(text()).to.contain('Nobody matches')
  })

  it('sorts by a column when its heading is pressed, and the other way when pressed again', async () => {
    const created = await createSpace(`People ${crypto.randomUUID().slice(0, 8)}`)
    made.push(created.id)
    await withPeople(created, [person('b', 'Bea', []), person('a', 'Ann', [])])
    await open(created)
    expect(rowsText()).to.deep.equal(['Ann', 'Bea'])
    button('Name').click()
    await list.updateComplete
    expect(rowsText()).to.deep.equal(['Bea', 'Ann'])
  })

  describe('in a Personal space', () => {
    const personal = async (updates: Partial<Space> = {}) => {
      const created = await createSpace(`Mine ${crypto.randomUUID().slice(0, 8)}`)
      made.push(created.id)
      return updateSpace(created.id, updates)
    }

    it('lists the people who lead setlists, with no roles, statuses or invites', async () => {
      const mine = await personal()
      await withPeople(mine, [
        person('ann', 'Ann Lee', ['ann@example.com']),
        person('vic', 'Visiting Vic', []),
      ])
      await open(mine)
      expect(rowsText()).to.deep.equal(['Ann Lee', 'Visiting Vic'])
      expect(text()).to.contain('People who lead setlists (2)')
      const headings = Array.from(list.shadowRoot?.querySelectorAll('th') ?? []).map(each =>
        each.textContent?.trim()
      )
      expect(headings).to.deep.equal(['Name', 'Email', 'Actions'])
      expect(text()).to.not.contain('Invite someone')
      expect(text()).to.not.contain('Not a member')
      expect(text()).to.contain('Two spellings of one person')
      expect(button('Edit', rowOf('Ann Lee'))).to.exist
    })

    it('opens an editor with a name and addresses', async () => {
      const mine = await personal()
      await withPeople(mine, [person('ann', 'Ann Lee', ['ann@example.com'])])
      await open(mine)
      button('Edit', rowOf('Ann Lee')).click()
      await until(() => list.shadowRoot?.querySelector('space-people'), 'the person')
    })

    it('says nobody leads a setlist yet, and that a search found nobody', async () => {
      await open(await personal())
      expect(text()).to.contain('Nobody leads a setlist here yet')
      list._query = 'zzz'
      await list.updateComplete
      expect(text()).to.contain('Nobody matches')
    })

    it('can be looked at but not changed when the space is view only', async () => {
      const mine = await personal({ readOnly: true })
      await withPeople(mine, [person('ann', 'Ann Lee', [])])
      await open(mine)
      expect(rowOf('Ann Lee').querySelector('button')).to.equal(null)
      expect(text()).to.contain('view only')
    })

    it('reads the people again for another space', async () => {
      const first = await personal()
      const second = await personal()
      await withPeople(first, [person('ann', 'Ann Lee', [])])
      await withPeople(second, [person('bea', 'Bea Singer', [])])
      await open(first)
      expect(rowsText()).to.deep.equal(['Ann Lee'])
      list.space = second
      await until(() => rowsText()[0] === 'Bea Singer', 'the other space’s people')
    })

    it('marks the person the device chose as the user, and sorts the other way when a heading is pressed twice', async () => {
      const mine = await personal()
      await withPeople(mine, [person('ann', 'Ann Lee', []), person('bea', 'Bea Singer', [])])
      localStorage.setItem(`chordless:me:${mine.id}`, 'bea')
      try {
        await open(mine)
        expect(text()).to.contain('you')
        expect(rowOf('Bea Singer').textContent).to.contain('you')
        expect(rowOf('Ann Lee').textContent).to.not.contain('you')
        button('Name').click()
        await list.updateComplete
        expect(rowsText()).to.deep.equal(['Bea Singer', 'Ann Lee'])
        button('Name').click()
        await list.updateComplete
        expect(rowsText()).to.deep.equal(['Ann Lee', 'Bea Singer'])
        // (another column starts again, ascending; and an editor for a person who is not there shows nothing)
        list._sortBy('role')
        expect(list._sort).to.equal('role')
        expect(list._descending).to.equal(false)
        list._editing = 'person:nobody'
        expect(list._renderEditor()).to.equal(nothing)
      } finally {
        localStorage.removeItem(`chordless:me:${mine.id}`)
      }
    })

    it('opens one person in an editor, reads the people again when they change, and closes when they are gone', async () => {
      const mine = await personal()
      await withPeople(mine, [person('ann', 'Ann Lee', []), person('bea', 'Bea Singer', [])])
      await open(mine)
      button('Edit', rowOf('Ann Lee')).click()
      await until(() => list._editor.value?.open, 'the editor')
      // (another modal's close is not this one's)
      list._onEditorClosed({ target: document.body } as unknown as Event)
      expect(list._editing).to.equal('person:ann')
      await withPeople(mine, [{ ...person('ann', 'Ann Lee', []), deleted: true }])
      list._onPeopleChanged()
      await until(() => list._editing === null, 'the editor to close for a person who is gone')
      expect(rowsText()).to.deep.equal(['Bea Singer'])
      button('Edit', rowOf('Bea Singer')).click()
      await until(() => list._editor.value?.open, 'the editor again')
      list._editor.value?.close()
      await until(() => list._editing === null, 'the close to be heard')
    })
  })
})
