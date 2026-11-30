import { expect, waitUntil } from '@open-wc/testing'
import type { ChurchConsole } from '../src/components/church-console.ts'
import '../src/components/church-console.ts'
import { SpaceGoneEvent } from '../src/components/space-manager.ts'
import type { ChurchInfo, ChurchMember, ChurchTeam } from '../src/js/church-client.ts'
import type { Space } from '../src/js/data-types.ts'
import {
  acceptTeam,
  declinedTeams,
  declineTeam,
  TeamSpacesAddedEvent,
} from '../src/js/team-memberships.ts'
import { must } from './must.ts'
import { clearToasts, shownToast } from './test-helpers.ts'

const { describe, it, afterEach } = window
const elements: ChurchConsole[] = []
afterEach(() => {
  for (const element of elements.splice(0)) element.remove()
})

function setup(churchId = 'c') {
  const churches: ChurchInfo[] = []
  const teams: ChurchTeam[] = []
  const members: ChurchMember[] = []
  const checked: boolean[] = []
  const visited: string[] = []
  const element = document.createElement('church-console')
  element.churchId = churchId
  element.go = url => void visited.push(url)
  elements.push(element)
  element.authenticated = async () => true
  element.checkTeams = async options => {
    checked.push(Boolean(options?.force))
    return { added: [], declined: [] }
  }
  element.api = {
    ...element.api,
    list: async () => [...churches],
    teams: async () => [...teams],
    members: async () => [...members],
    create: async details => {
      churches.push({ ...details, id: 'church', role: 'admin' })
      teams.push({ id: 'team', name: details.name, archivedAt: null, followed: 1 })
      members.push({ id: 'admin', name: 'Pat', role: 'admin', joinedAt: '2026-11-22' })
      return { id: 'church' }
    },
    addTeam: async (_id, name) => {
      teams.push({ id: 'other', name, archivedAt: null, followed: 0 })
      return { id: 'other' }
    },
    invite: async () => ({ code: 'secret', expiresAt: '2026-12-01' }),
  }
  document.body.append(element)
  return { element, churches, teams, members, checked, visited }
}

async function ready(element: ChurchConsole) {
  await waitUntil(() => !element._loading, 'churches to load')
  await element.updateComplete
}
function setInput(form: HTMLFormElement, name: string, value: string) {
  const input = must(form.querySelector<HTMLInputElement>(`[name="${name}"]`))
  input.value = value
}
function submit(form: HTMLFormElement) {
  form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
}

describe('the country of a church', () => {
  it('is chosen from a list of countries, named in the person’s language, with a prompt first', async () => {
    const { element } = setup('')
    await ready(element)
    const select = must(
      element.shadowRoot?.querySelector<HTMLSelectElement>('details form select[name="country"]')
    )
    const options = [...select.options]
    expect(options).to.have.length(250)
    expect(options[0].value).to.equal('')
    expect(options[0].disabled).to.equal(true)
    expect(options.find(option => option.value === 'GB')?.textContent).to.match(/United Kingdom/i)
    expect(options.find(option => option.value === 'US')?.textContent).to.match(/United States/i)
    // (the name is shown, the code is what is sent)
    select.value = 'GB'
    expect(select.value).to.equal('GB')
  })

  it('is the one the browser’s language names, and nothing chosen when it names none', async () => {
    const languages = Object.getOwnPropertyDescriptor(Navigator.prototype, 'languages')
    const asked = async (tags: string[]) => {
      Object.defineProperty(navigator, 'languages', { configurable: true, value: tags })
      const { element } = setup('')
      await ready(element)
      return must(
        element.shadowRoot?.querySelector<HTMLSelectElement>('details form select[name="country"]')
      ).value
    }
    try {
      expect(await asked(['en-GB', 'en'])).to.equal('GB')
      expect(await asked(['en'])).to.equal('')
    } finally {
      Reflect.deleteProperty(navigator, 'languages')
      if (languages) Object.defineProperty(Navigator.prototype, 'languages', languages)
    }
  })
})

describe('church administration', () => {
  it('creates a church, goes to its page, shows its first team and invites someone to it', async () => {
    const { element, churches, teams, visited } = setup('')
    await ready(element)
    const creation = must(element.shadowRoot?.querySelector<HTMLFormElement>('details form'))
    setInput(creation, 'name', 'St Mary')
    setInput(creation, 'country', 'GB')
    setInput(creation, 'city', 'York')
    submit(creation)
    await waitUntil(() => churches.length === 1 && visited.length === 1, 'church to be created')
    expect(visited).to.deep.equal(['/account/church/church'])
    // (the page of the church it went to)
    element.churchId = 'church'
    await element.load()
    await element.updateComplete
    expect(element._teams).to.have.length(1)
    expect(element.shadowRoot?.textContent).to.contain('St Mary')
    expect(element.shadowRoot?.textContent).to.contain('Add your CCLI licence number')
    const form = must(
      element.shadowRoot?.querySelector<HTMLFormElement>('form:has(input[name="team"])')
    )
    setInput(form, 'team', 'Evening')
    submit(form)
    await waitUntil(() => teams.length === 2 && !element._busy, 'team to be created')
    await element.updateComplete
    const invite = must(
      element.shadowRoot?.querySelector<HTMLFormElement>('form:has(input[name="email"])')
    )
    setInput(invite, 'email', 'sam@example.com')
    submit(invite)
    await waitUntil(() => element._invite !== '', 'invitation to be made')
    expect(new URL(element._invite).pathname).to.equal('/join/secret')
    await element.updateComplete
    expect(element.shadowRoot?.querySelector('a[href="/account"]')).to.exist
    expect(element.shadowRoot?.querySelector('invite-send')).to.exist
    expect(element.shadowRoot?.textContent).to.contain('sam@example.com')
  })

  it('shows a reader their teams and no administration controls, and no way to join one', async () => {
    const { element, churches, teams } = setup()
    churches.push({
      id: 'c',
      name: 'Church',
      country: 'GB',
      city: 'York',
      postcode: null,
      ccliLicence: null,
      licences: {},
      role: 'reader',
    })
    teams.push({ id: 't', name: 'Morning', archivedAt: null, followed: 1 })
    await ready(element)
    expect(element.shadowRoot?.textContent).not.to.contain('Add team')
    expect(element.shadowRoot?.querySelector('input[type="checkbox"]')).to.equal(null)
    expect(element.shadowRoot?.querySelector('.team-people')).to.equal(null)
  })

  it('lets an admin put a member of the church on a team, and take them off', async () => {
    const { element, churches, teams, members } = setup()
    churches.push({
      id: 'c',
      name: 'Church',
      country: 'GB',
      city: 'York',
      postcode: null,
      ccliLicence: null,
      licences: {},
      role: 'admin',
    })
    teams.push({ id: 't', name: 'Morning', archivedAt: null, followed: 1, people: ['a'] })
    members.push(
      { id: 'a', name: 'Pat', role: 'admin', joinedAt: '2026-11-22' },
      { id: 'b', name: null, email: 'b@example.com', role: 'writer', joinedAt: '2026-11-22' }
    )
    const done: string[] = []
    element.api = {
      ...element.api,
      addToTeam: async (_church, _team, account) => void done.push(`add ${account}`),
      removeFromTeam: async (_church, _team, account) => void done.push(`remove ${account}`),
    }
    await ready(element)
    const row = must(element.shadowRoot?.querySelector('.team-people'))
    expect(row.textContent).to.contain('Pat')
    expect(row.textContent).to.contain('b@example.com')
    must(
      Array.from(row.querySelectorAll('button')).find(
        button => button.textContent?.trim() === 'Remove'
      )
    ).click()
    await waitUntil(() => done.length === 1 && !element._busy)
    const select = must(row.querySelector('select'))
    select.value = 'b'
    select.dispatchEvent(new Event('change'))
    await waitUntil(() => done.length === 2)
    // (choosing nothing does nothing)
    select.value = ''
    select.dispatchEvent(new Event('change'))
    expect(done).to.deep.equal(['remove a', 'add b'])
  })

  it('manages church settings, roles, teams and an invitation', async () => {
    const { element, churches, teams, members } = setup()
    churches.push({
      id: 'c',
      name: 'Church',
      country: 'GB',
      city: 'York',
      postcode: null,
      ccliLicence: '123',
      licences: {},
      role: 'admin',
    })
    teams.push({ id: 't', name: 'Morning', archivedAt: null, followed: 1 })
    members.push({ id: 'a', name: 'Pat', role: 'admin', joinedAt: '2026-11-22' })
    const actions: string[] = []
    element.api = {
      ...element.api,
      update: async () => {
        actions.push('save')
        return { id: 'c' }
      },
      archiveTeam: async () => {
        actions.push('archive')
      },
      restoreTeam: async () => {
        actions.push('restore')
      },
      deleteTeam: async () => {
        actions.push('delete')
      },
      removeMember: async () => {
        actions.push('remove')
      },
      setRole: async () => {
        actions.push('role')
      },
    }
    element.confirm = async () => true
    element.copyText = async () => {
      actions.push('copy')
    }
    await ready(element)
    const church = churches[0]
    const team = teams[0]
    const member = members[0]
    const settings = must(element.shadowRoot?.querySelector<HTMLFormElement>('section form'))
    element.save({ preventDefault() {}, currentTarget: settings } as unknown as Event, church)
    await waitUntil(() => !element._busy && actions.includes('save'))
    await element.archive(church, team)
    await element.deleteTeam(church, team)
    await element.removeMember(church, member)
    const select = document.createElement('select')
    select.innerHTML = '<option value="admin">Admin</option><option value="reader">Reader</option>'
    select.value = 'reader'
    await element.changeRole(church, member, { currentTarget: select } as unknown as Event)
    element._invite = 'https://example.com'
    await element.copyInvite()
    expect(actions).to.deep.equal(['save', 'archive', 'delete', 'remove', 'role', 'copy'])
  })

  it('accepts an invitation from the browser fragment', async () => {
    const { element } = setup()
    element.api = { ...element.api, join: async () => ({ churchId: 'c', teamId: 't' }) }
    history.replaceState(history.state, '', '#team=t&code=secret')
    try {
      await ready(element)
      element.join()
      await waitUntil(() => element._joined)
      expect(new URL(location.href).hash).to.equal('')
    } finally {
      history.replaceState(history.state, '', location.pathname)
    }
  })

  it('warns about a matching licence and lets the person cancel', async () => {
    const { element, churches } = setup('')
    element.api = {
      ...element.api,
      matches: async () => [{ name: 'St Mary', city: 'York', country: 'GB' }],
    }
    let message = ''
    element.confirm = async text => {
      message = text
      return false
    }
    await ready(element)
    const form = must(element.shadowRoot?.querySelector<HTMLFormElement>('details form'))
    setInput(form, 'name', 'Church')
    setInput(form, 'country', 'GB')
    setInput(form, 'city', 'York')
    setInput(form, 'ccliLicence', '123')
    submit(form)
    await waitUntil(() => message !== '' && !element._busy)
    expect(message).to.match(/St Mary \(York, United Kingdom\)/)
    expect(churches).to.have.length(0)
  })

  it('offers to delete an archived team, and only an archived one, after asking', async () => {
    const { element, churches, teams } = setup()
    churches.push({
      id: 'c',
      name: 'Church',
      country: 'GB',
      city: 'York',
      postcode: null,
      ccliLicence: null,
      licences: {},
      role: 'admin',
    })
    teams.push({ id: 'live', name: 'Live', archivedAt: null, followed: 0 })
    teams.push({ id: 'old', name: 'Old', archivedAt: '2026-11-01', followed: 0 })
    const deleted: string[] = []
    let asked = ''
    element.api = { ...element.api, deleteTeam: async (_church, id) => void deleted.push(id) }
    element.confirm = async message => {
      asked = message
      return true
    }
    await ready(element)
    const rows = Array.from(element.shadowRoot?.querySelectorAll('.row') ?? [])
    const buttons = (row: Element) =>
      Array.from(row.querySelectorAll('button')).map(b => b.textContent?.trim())
    expect(buttons(rows[0]).includes('Delete')).to.equal(false)
    const row = rows.find(each => each.textContent?.includes('Old'))
    const button = Array.from(must(row).querySelectorAll('button')).find(
      b => b.textContent?.trim() === 'Delete'
    )
    element.confirm = async () => false
    await element.deleteTeam(churches[0], teams[1])
    expect(deleted).to.deep.equal([])
    element.confirm = async message => {
      asked = message
      return true
    }
    must(button).click()
    await waitUntil(() => deleted.length === 1)
    expect(deleted).to.deep.equal(['old'])
    expect(asked).to.contain('cannot be undone')
  })

  it('sets this device up for a team as part of making it, not at a later check', async () => {
    const { element, churches, checked } = setup()
    churches.push({
      id: 'c',
      name: 'Church',
      country: 'GB',
      city: 'York',
      postcode: null,
      ccliLicence: null,
      licences: {},
      role: 'admin',
    })
    await ready(element)
    await element.run(async () => {})
    expect(checked).to.deep.equal([true])
  })

  it('shows a member by name, else by address, else by id', async () => {
    const { element, churches, members } = setup()
    churches.push({
      id: 'c',
      name: 'Church',
      country: 'GB',
      city: 'York',
      postcode: null,
      ccliLicence: null,
      licences: {},
      role: 'admin',
    })
    members.push(
      { id: 'a', name: 'Pat', role: 'admin', joinedAt: '2026-11-22' },
      { id: 'b', name: null, email: 'b@example.com', role: 'writer', joinedAt: '2026-11-22' },
      { id: 'c', name: null, role: 'reader', joinedAt: '2026-11-22' }
    )
    await ready(element)
    const shown = Array.from(element.shadowRoot?.querySelectorAll('.row span') ?? []).map(each =>
      each.textContent?.trim()
    )
    expect(shown).to.include.members(['Pat', 'b@example.com', 'c'])
  })

  it('does not offer a reader to delete an archived team', async () => {
    const { element, churches, teams } = setup()
    churches.push({
      id: 'c',
      name: 'Church',
      country: 'GB',
      city: 'York',
      postcode: null,
      ccliLicence: null,
      licences: {},
      role: 'reader',
    })
    teams.push({ id: 'old', name: 'Old', archivedAt: '2026-11-01', followed: 0 })
    await ready(element)
    const labels = Array.from(element.shadowRoot?.querySelectorAll('.row button') ?? []).map(b =>
      b.textContent?.trim()
    )
    expect(labels).to.not.include('Delete')
  })

  it('handles failures and cancelled changes without leaving the console busy', async () => {
    const { element, churches, teams, members } = setup()
    churches.push({
      id: 'c',
      name: 'Church',
      country: 'GB',
      city: 'York',
      postcode: null,
      ccliLicence: null,
      licences: {},
      role: 'admin',
    })
    teams.push({ id: 't', name: 'Team', archivedAt: null, followed: 1 })
    members.push({ id: 'a', name: null, role: 'admin', joinedAt: '2026-11-22' })
    await ready(element)
    element._busy = true
    let called = false
    await element.run(async () => {
      called = true
    })
    expect(called).to.equal(false)
    element._busy = false
    element.confirm = async () => false
    await element.archive(churches[0], teams[0])
    await element.removeMember(churches[0], members[0])
    const select = document.createElement('select')
    select.innerHTML = '<option value="admin">Admin</option><option value="reader">Reader</option>'
    select.value = 'reader'
    await element.changeRole(churches[0], members[0], { currentTarget: select } as unknown as Event)
    expect(select.value).to.equal('admin')
    await element.run(async () => {
      throw new Error('offline')
    })
    element.copyText = async () => {
      throw new Error('clipboard unavailable')
    }
    await element.copyInvite()
    expect(element._busy).to.equal(false)
  })

  it('uses the confirmation dialog and shows a sign-in prompt', async () => {
    const { element } = setup()
    await ready(element)
    const modal = must(element._confirm.value)
    modal.ask = async () => true
    expect(await element.confirm('Continue?')).to.equal(true)
    expect(modal.message).to.equal('Continue?')
    element.authenticated = async () => false
    await element.load()
    await element.updateComplete
    expect(element.shadowRoot?.textContent).to.contain('Sign in')
    // (a code is typed with or without being signed in: the page it opens signs them in)
    expect(element.shadowRoot?.querySelector('a[href="/join"]')?.textContent).to.contain(
      'I have an invite code'
    )
    element.authenticated = async () => {
      throw new Error('offline')
    }
    await element.load()
    expect(element._loading).to.equal(false)
  })

  it('handles empty form fields', async () => {
    const { element, churches } = setup()
    const church = {
      name: 'Church',
      country: 'GB',
      city: 'York',
      postcode: null,
      ccliLicence: null,
      licences: {},
      role: 'reader' as const,
    }
    churches.push({ ...church, id: 'a' }, { ...church, id: 'b' })
    element.churchId = 'a'
    await ready(element)
    const form = document.createElement('form')
    expect(element.details(form).name).to.equal('')
    element.addTeam({ preventDefault() {}, currentTarget: form } as unknown as Event, churches[0])
    await waitUntil(() => !element._busy)
    element.invite({ preventDefault() {}, currentTarget: form } as unknown as Event, churches[0])
    await waitUntil(() => !element._busy)
    element.join()
    const previous = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async () => {} },
    })
    try {
      await element.copyText('invitation')
    } finally {
      if (previous) Object.defineProperty(navigator, 'clipboard', previous)
      else Reflect.deleteProperty(navigator, 'clipboard')
    }
  })
})

describe('the list of churches, and one church’s page', () => {
  const church = (id: string, role: 'admin' | 'writer' | 'reader' = 'admin'): ChurchInfo => ({
    id,
    name: `Church ${id}`,
    country: 'GB',
    city: 'York',
    postcode: null,
    ccliLicence: '123',
    licences: {},
    role,
  })

  it('lists the churches, each linking to its own page, with where to make one', async () => {
    const { element, churches } = setup('')
    churches.push(church('a'), church('b', 'reader'))
    await ready(element)
    const links = [
      ...(element.shadowRoot?.querySelectorAll<HTMLAnchorElement>('#churches a') ?? []),
    ]
    expect(links.map(link => link.getAttribute('href'))).to.deep.equal([
      '/account/church/a',
      '/account/church/b',
    ])
    expect(element.shadowRoot?.querySelector('details form')).to.exist
    // (the details of a church are on its page, not in the list)
    expect(element.shadowRoot?.querySelector('#churches input')).to.equal(null)
  })

  it('says so when the church is not one the person is a member of', async () => {
    const { element, churches } = setup('gone')
    churches.push(church('a'))
    await ready(element)
    expect(element.shadowRoot?.querySelector('#church-missing')).to.exist
    expect(element.shadowRoot?.querySelector('a[href="/account"]')).to.exist
  })

  it('goes to the church it was joined to', async () => {
    const { element, visited } = setup('')
    element.api = { ...element.api, join: async () => ({ churchId: 'joined', teamId: 't' }) }
    window.history.replaceState(null, '', '#team=t&code=secret')
    try {
      await ready(element)
      element.join()
      await waitUntil(() => visited.length === 1, 'the page of the church')
      expect(visited).to.deep.equal(['/account/church/joined'])
    } finally {
      window.history.replaceState(null, '', location.pathname)
    }
  })

  it('refuses a change when offline, and says so, rather than queueing it', async () => {
    const { element, churches, teams } = setup('a')
    churches.push(church('a'))
    teams.push({ id: 't', name: 'Morning', archivedAt: null, followed: 1 })
    await ready(element)
    const online = Object.getOwnPropertyDescriptor(Navigator.prototype, 'onLine')
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
    try {
      window.dispatchEvent(new Event('offline'))
      await element.updateComplete
      expect(element.shadowRoot?.querySelector('#offline-note')?.textContent).to.contain(
        'You need to be online'
      )
      const save = must(element.shadowRoot?.querySelector<HTMLButtonElement>('form button.btn'))
      expect(save.disabled).to.equal(true)
      let made = 0
      await element.run(async () => void made++)
      expect(made).to.equal(0)
      expect(shownToast()?.message).to.contain('You need to be online')
    } finally {
      Reflect.deleteProperty(navigator, 'onLine')
      if (online) Object.defineProperty(Navigator.prototype, 'onLine', online)
      window.dispatchEvent(new Event('online'))
      clearToasts()
    }
    await element.updateComplete
    expect(element.shadowRoot?.querySelector('#offline-note')).to.equal(null)
  })

  it('lets a member leave the church after asking, and goes to the account', async () => {
    const { element, churches, members, visited } = setup('a')
    churches.push(church('a', 'writer'))
    members.push(
      { id: 'me', name: 'Pat', role: 'writer', joinedAt: '2026-11-22', me: 1 },
      { id: 'other', name: 'Sam', role: 'admin', joinedAt: '2026-11-22', me: 0 }
    )
    const removed: string[] = []
    element.api = {
      ...element.api,
      removeMember: async (_id, account) => void removed.push(account),
    }
    await ready(element)
    const leave = must(element.shadowRoot?.querySelector<HTMLButtonElement>('#leave-church'))
    const modal = must(element._confirm.value)
    modal.ask = async () => false
    leave.click()
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(removed).to.deep.equal([])
    expect(visited).to.deep.equal([])
    modal.ask = async () => true
    leave.click()
    await waitUntil(() => visited.length === 1, 'to go to the account')
    expect(removed).to.deep.equal(['me'])
    expect(visited).to.deep.equal(['/account'])
    clearToasts()
  })

  it('offers no way to leave to someone who is not told they are a member (an older Worker)', async () => {
    const { element, churches, members } = setup('a')
    churches.push(church('a', 'writer'))
    members.push({ id: 'me', name: 'Pat', role: 'writer', joinedAt: '2026-11-22' })
    await ready(element)
    expect(element.shadowRoot?.querySelector('#leave-church')).to.equal(null)
  })
})

describe('a church’s teams on this device', () => {
  const church = (): ChurchInfo => ({
    id: 'a',
    name: 'Church',
    country: 'GB',
    city: 'York',
    postcode: null,
    ccliLicence: '123',
    licences: {},
    role: 'writer',
  })
  const space = (id: string, teamId: string, name: string) =>
    ({
      id,
      name,
      createdDate: 'x',
      modifiedDate: 'x',
      team: { id: teamId, role: 'writer', churchId: 'a' },
    }) as Space

  afterEach(() => acceptTeam('away'))

  it('lists the teams that are here with their data, and the person’s teams that are not, to be added', async () => {
    const { element, churches, teams } = setup('a')
    churches.push(church())
    teams.push(
      { id: 'here', name: 'Morning', archivedAt: null, followed: 1 },
      { id: 'away', name: 'Evening', archivedAt: null, followed: 1 },
      // (a team that is not the person's, or is archived, is not theirs to add)
      { id: 'other', name: 'Not mine', archivedAt: null, followed: 0 },
      { id: 'old', name: 'Old', archivedAt: '2026-01-01', followed: 1 }
    )
    element.deviceSpaces = async () => [
      space('s-here', 'here', 'Morning'),
      { ...space('s-else', 'x', 'Elsewhere'), team: { id: 'x', role: 'writer', churchId: 'b' } },
    ]
    await ready(element)
    const root = must(element.shadowRoot)
    expect(root.querySelectorAll('[data-device]')).to.have.length(1)
    expect(root.querySelector('[data-device] .manage-data')).to.exist
    const away = [...root.querySelectorAll<HTMLElement>('[data-away]')]
    expect(away.map(row => row.dataset.away)).to.deep.equal(['away'])
    expect(away[0].textContent).to.contain('Not on this device')
  })

  it('does not list a team of the church that the person is not on', async () => {
    const { element, churches } = setup('a')
    churches.push(church())
    element.deviceSpaces = async () => [
      space('s-mine', 'mine', 'Mine'),
      {
        ...space('s-theirs', 'theirs', 'Theirs'),
        team: { id: 'theirs', role: 'writer', churchId: 'a', followed: false },
      },
    ]
    await ready(element)
    const listed = [...(element.shadowRoot?.querySelectorAll<HTMLElement>('[data-device]') ?? [])]
    expect(listed.map(row => row.dataset.device)).to.deep.equal(['s-mine'])
  })

  it('shows nothing of the device when there is nothing here or to add', async () => {
    const { element, churches } = setup('a')
    churches.push(church())
    element.deviceSpaces = async () => []
    await ready(element)
    expect(element.shadowRoot?.querySelector('#on-device')).to.equal(null)
  })

  it('puts a team that was taken off back, by asking which teams there are', async () => {
    const { element, churches, teams, checked } = setup('a')
    churches.push(church())
    teams.push({ id: 'away', name: 'Evening', archivedAt: null, followed: 1 })
    declineTeam('away')
    await ready(element)
    expect(declinedTeams()).to.include('away')
    must(element.shadowRoot?.querySelector<HTMLButtonElement>('.add-to-device')).click()
    await waitUntil(() => checked.length > 0 && !element._busy, 'the check')
    expect(declinedTeams()).to.not.include('away')
    expect(checked).to.deep.equal([true])
  })

  it('shows a team’s data in a dialogue, and closes it, and lists again, when the team is removed', async () => {
    const { element, churches, teams } = setup('a')
    churches.push(church())
    teams.push({ id: 'here', name: 'Morning', archivedAt: null, followed: 1 })
    let spaces = [space('s-here', 'here', 'Morning')]
    element.deviceSpaces = async () => spaces
    await ready(element)
    must(element.shadowRoot?.querySelector<HTMLButtonElement>('.manage-data')).click()
    await waitUntil(() => element._data !== null, 'the dialogue')
    await element.updateComplete
    expect(element.shadowRoot?.querySelector('space-manager')?.spaceId).to.equal('s-here')
    expect(element._dataModal.value?.open).to.equal(true)

    spaces = []
    element.dispatchEvent(new SpaceGoneEvent())
    await waitUntil(() => element._device.length === 0, 'the list again')
    expect(element._data).to.equal(null)
    // (closing it by hand forgets the team too, unless it was opened again)
    element._dataClosed({ target: null } as unknown as Event)
  })

  it('lists again when teams were put on the device by itself', async () => {
    const { element, churches } = setup('a')
    churches.push(church())
    let spaces: Space[] = []
    element.deviceSpaces = async () => spaces
    await ready(element)
    spaces = [space('s-new', 'new', 'New')]
    window.dispatchEvent(new TeamSpacesAddedEvent([]))
    await waitUntil(() => element._device.length === 1, 'the team to be listed')
  })
})
