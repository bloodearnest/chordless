/**
 * One church's page (church-page.ts and the parts it is made of): its details, teams and people, the dialogs for changing a
 * person and inviting someone, and the rule that a change to a church is made online or not at all.
 */
import { expect } from '@open-wc/testing'
import type { ChurchDetailsDialog } from '../src/components/church-details-dialog.ts'
import { readChurchDetails } from '../src/components/church-fields.ts'
import type { ChurchInviteDialog } from '../src/components/church-invite-dialog.ts'
import type { ChurchPage } from '../src/components/church-page.ts'
import '../src/components/church-page.ts'
import type { ChurchPeople } from '../src/components/church-people.ts'
import type { ChurchPersonDialog } from '../src/components/church-person-dialog.ts'
import type { ChurchTeamDialog } from '../src/components/church-team-dialog.ts'
import type { ChurchTeams } from '../src/components/church-teams.ts'
import type {
  ChurchInfo,
  ChurchMember,
  ChurchPendingInvite,
  ChurchTeam,
} from '../src/js/spaces/church-client.ts'
import { must } from './must.ts'
import { clearToasts, shownToast, waitUntil } from './test-helpers.ts'

const { describe, it, afterEach } = window
const elements: ChurchPage[] = []
afterEach(() => {
  for (const element of elements.splice(0)) element.remove()
  clearToasts()
})

const aChurch = (role: 'admin' | 'writer' | 'reader' = 'admin'): ChurchInfo => ({
  id: 'c',
  name: 'St Mary',
  country: 'GB',
  city: 'York',
  postcode: null,
  ccliLicence: '123',
  licences: {},
  role,
})
const team = (id: string, name: string, people: string[] = [], archived = false): ChurchTeam => ({
  id,
  name,
  archivedAt: archived ? '2026-11-01' : null,
  followed: 1,
  people,
})
const member = (id: string, name: string | null, role: ChurchMember['role'] = 'writer') =>
  ({ id, name, role, joinedAt: '2026-11-22' }) as ChurchMember

function setup(role: 'admin' | 'writer' | 'reader' = 'admin') {
  const churches: ChurchInfo[] = [aChurch(role)]
  const teams: ChurchTeam[] = []
  const members: ChurchMember[] = []
  const invites: ChurchPendingInvite[] = []
  const checked: boolean[] = []
  const visited: string[] = []
  const calls: string[] = []
  const element = document.createElement('church-page')
  element.churchId = 'c'
  element.go = url => void visited.push(url)
  elements.push(element)
  element.authenticated = async () => true
  element.checkTeams = async options => {
    checked.push(Boolean(options?.force))
    return { added: [] }
  }
  element.api = {
    ...element.api,
    list: async () => [...churches],
    teams: async () => teams.map(each => ({ ...each })),
    members: async () => [...members],
    invites: async () => [...invites],
    cancelInvite: async (_id, id) => {
      calls.push(`cancel ${id}`)
      invites.splice(
        invites.findIndex(each => each.id === id),
        1
      )
    },
    update: async (_id, details) => {
      calls.push(`update ${details.name}`)
      return { id: 'c' }
    },
    addTeam: async (_id, name) => {
      calls.push(`addTeam ${name}`)
      teams.push(team('new', name))
      return { id: 'new' }
    },
    archiveTeam: async (_id, id) => void calls.push(`archive ${id}`),
    restoreTeam: async (_id, id) => void calls.push(`restore ${id}`),
    setTeamColour: async (_id, id, colour) => void calls.push(`colour ${id} ${colour}`),
    renameTeam: async (_id, id, name) => void calls.push(`rename ${id} ${name}`),
    deleteTeam: async (_id, id) => void calls.push(`delete ${id}`),
    addToTeam: async (_id, id, account) => void calls.push(`on ${id} ${account}`),
    removeFromTeam: async (_id, id, account) => void calls.push(`off ${id} ${account}`),
    setRole: async (_id, account, role) => void calls.push(`role ${account} ${role}`),
    removeMember: async (_id, account) => void calls.push(`remove ${account}`),
    invite: async (_id, teams, email, role) => {
      calls.push(`invite ${teams.join('+')} ${email} ${role}`)
      return {
        code: `code-${teams.join('-')}`,
        expiresAt: '2026-12-01',
        emailed: teams.includes('a'),
      }
    },
  }
  element.confirm = async () => true
  document.body.append(element)
  return { element, churches, teams, members, invites, checked, visited, calls }
}

async function ready(element: ChurchPage) {
  await waitUntil(() => !element._loading, 'the church to load')
  await element.updateComplete
}
const part = <T extends Element>(element: ChurchPage, selector: string) =>
  must(element.shadowRoot?.querySelector<T>(selector))
const buttons = (root: ParentNode | null | undefined, selector = 'button') => [
  ...(root?.querySelectorAll<HTMLButtonElement>(selector) ?? []),
]
const labelled = (root: ParentNode | null | undefined, text: string) =>
  must(buttons(root).find(button => button.textContent?.trim() === text))
const submit = (form: HTMLFormElement) =>
  form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))

describe('a church’s page', () => {
  it('shows the church’s name, role and place, and its licence', async () => {
    const { element } = setup()
    await ready(element)
    const head = part(element, '.head')
    expect(head.querySelector('h2')?.textContent).to.equal('St Mary')
    expect(head.textContent).to.contain('Admin')
    expect(head.textContent).to.contain('York, United Kingdom')
    expect(head.textContent).to.contain('123')
    expect(element.shadowRoot?.querySelector('a.back')?.getAttribute('href')).to.equal('/account')
  })

  it('reminds an admin to add the CCLI number while there is none, and nobody else', async () => {
    const { element, churches } = setup()
    churches[0].ccliLicence = null
    await ready(element)
    expect(part(element, '.head').textContent).to.contain('Add your CCLI licence number')
    const reader = setup('reader')
    reader.churches[0].ccliLicence = null
    await ready(reader.element)
    expect(part(reader.element, '.head').textContent).not.to.contain('Add your CCLI')
  })

  it('says so when the church is not one the person is a member of', async () => {
    const { element } = setup()
    element.churchId = 'gone'
    await ready(element)
    await element.load()
    await element.updateComplete
    expect(element.shadowRoot?.querySelector('#church-missing')).to.exist
    expect(element.shadowRoot?.querySelector('a[href="/account"]')).to.exist
    expect(element.shadowRoot?.querySelector('church-people')).to.equal(null)
  })

  it('shows a sign-in prompt when the person is not signed in, and survives not being able to ask', async () => {
    const { element } = setup()
    element.authenticated = async () => false
    await ready(element)
    await element.load()
    await element.updateComplete
    expect(element.shadowRoot?.textContent).to.contain('Sign in')
    expect(element.shadowRoot?.querySelector('a[href="/join"]')).to.exist
    element.authenticated = async () => {
      throw new Error('offline')
    }
    await element.load()
    expect(element._loading).to.equal(false)
  })

  it('shows a reader the teams and the people, and no way to change anything', async () => {
    const { element, teams, members } = setup('reader')
    teams.push(team('t', 'Morning'), team('old', 'Old', [], true))
    members.push(member('a', 'Pat', 'admin'))
    await ready(element)
    const teamsPart = part<ChurchTeams>(element, 'church-teams')
    await teamsPart.updateComplete
    expect(teamsPart.shadowRoot?.textContent).to.contain('Morning')
    expect(teamsPart.shadowRoot?.querySelector('form')).to.equal(null)
    expect(buttons(teamsPart.shadowRoot)).to.have.length(0)
    const people = part<ChurchPeople>(element, 'church-people')
    await people.updateComplete
    expect(people.shadowRoot?.textContent).to.contain('Pat')
    expect(buttons(people.shadowRoot)).to.have.length(0)
    expect(element.shadowRoot?.querySelector('.edit-details')).to.equal(null)
    expect(element.shadowRoot?.querySelector('church-person-dialog')).to.equal(null)
    expect(element.shadowRoot?.querySelector('church-invite-dialog')).to.equal(null)
  })
})

describe('a church’s teams', () => {
  it('lists the live teams with how many are on each, and the archived ones in a group of their own', async () => {
    const { element, teams } = setup()
    teams.push(
      team('t', 'Morning', ['a', 'b']),
      team('u', 'Evening', ['a']),
      team('old', 'Old', [], true)
    )
    await ready(element)
    const part_ = part<ChurchTeams>(element, 'church-teams')
    await part_.updateComplete
    const root = must(part_.shadowRoot)
    const live = [...root.querySelectorAll('section > ul > li')].map(li =>
      li.textContent?.replace(/\s+/g, ' ').trim()
    )
    expect(live).to.deep.equal(['Morning 2 people Edit', 'Evening 1 person Edit'])
    const group = must(root.querySelector('details'))
    expect(group.open).to.equal(false)
    expect(group.querySelector('summary')?.textContent).to.contain('Archived teams (1)')
    expect(group.textContent).to.contain('Old')
  })

  it('adds a team', async () => {
    const { element, calls } = setup()
    await ready(element)
    const teamsPart = part<ChurchTeams>(element, 'church-teams')
    const form = must(teamsPart.shadowRoot?.querySelector<HTMLFormElement>('form'))
    must(form.querySelector<HTMLInputElement>('input[name="team"]')).value = 'Evening'
    submit(form)
    await waitUntil(
      () => calls.includes('addTeam Evening') && !element._busy,
      'the team to be made'
    )
    await element.updateComplete
    expect(element._teams.map(each => each.name)).to.include('Evening')
  })

  describe('and changing one in its dialog', () => {
    async function opened() {
      const context = setup()
      context.teams.push(
        { ...team('t', 'Morning'), colour: '#d0661f' },
        team('old', 'Old', [], true)
      )
      await ready(context.element)
      const root = must(part<ChurchTeams>(context.element, 'church-teams').shadowRoot)
      const dialog = part<ChurchTeamDialog>(context.element, 'church-team-dialog')
      must(root.querySelector<HTMLButtonElement>('li[data-team="t"] .edit')).click()
      await waitUntil(() => dialog._modal.value?.open, 'the dialog')
      await dialog.updateComplete
      return { ...context, root, dialog }
    }
    const nameField = (dialog: ChurchTeamDialog) =>
      must(dialog.shadowRoot?.querySelector<HTMLInputElement>('input[name="name"]'))
    const colourInput = (dialog: ChurchTeamDialog) =>
      must(dialog.shadowRoot?.querySelector<HTMLInputElement>('input[type="color"]'))
    /** What the browser's picker does when a colour is let go */
    const chooseColour = (dialog: ChurchTeamDialog, colour: string) => {
      const input = colourInput(dialog)
      input.value = colour
      input.dispatchEvent(new Event('change', { bubbles: true }))
    }

    it('has the team’s name, and a new one is saved, and the dialog closes', async () => {
      const { element, dialog, calls } = await opened()
      expect(nameField(dialog).value).to.equal('Morning')
      nameField(dialog).value = 'Sunday Worship'
      submit(must(dialog.shadowRoot?.querySelector('form')))
      await waitUntil(
        () => calls.includes('rename t Sunday Worship') && !element._busy,
        'the change'
      )
      await waitUntil(() => dialog._modal.value?.open === false, 'the dialog to close')
    })

    it('does nothing when the name is the same, and closes', async () => {
      const { element, dialog, calls } = await opened()
      nameField(dialog).value = '  Morning '
      submit(must(dialog.shadowRoot?.querySelector('form')))
      await waitUntil(() => dialog._modal.value?.open === false, 'the dialog to close')
      expect(calls).to.deep.equal([])
      expect(element._busy).to.equal(false)
    })

    it('stays open, and says so, when the name could not be changed', async () => {
      const { element, dialog } = await opened()
      element.api = {
        ...element.api,
        renameTeam: async () => {
          throw new Error('offline')
        },
      }
      nameField(dialog).value = 'Evening'
      submit(must(dialog.shadowRoot?.querySelector('form')))
      await waitUntil(() => shownToast()?.kind === 'error', 'the failure')
      expect(dialog._modal.value?.open).to.equal(true)
    })

    it('shows the team’s colour, sets any other, and takes the choice back with Use the default', async () => {
      const { element, dialog, calls } = await opened()
      expect(colourInput(dialog).value).to.equal('#d0661f')
      chooseColour(dialog, '#123456')
      await waitUntil(
        () => calls.includes('colour t #123456') && !element._busy,
        'the colour to be set'
      )
      must(dialog.shadowRoot?.querySelector<HTMLButtonElement>('.use-default')).click()
      await waitUntil(
        () => calls.includes('colour t null') && !element._busy,
        'the colour to be cleared'
      )
      // (the dialog stays open: more may be changed)
      expect(dialog._modal.value?.open).to.equal(true)
    })

    it('starts a team with no colour at the first of the palette, with no way to go back to the default', async () => {
      const { dialog } = await opened()
      dialog.team = team('u', 'Evening')
      await dialog.updateComplete
      expect(colourInput(dialog).value).to.equal('#2477ad')
      expect(dialog.shadowRoot?.querySelector('.use-default')).to.equal(null)
    })

    it('archives the team after asking, and closes; if not confirmed it stays and nothing is archived', async () => {
      const { element, dialog, calls } = await opened()
      element.confirm = async () => false
      labelled(dialog.shadowRoot, 'Archive').click()
      await new Promise(resolve => setTimeout(resolve, 20))
      expect(calls).to.deep.equal([])
      expect(dialog._modal.value?.open).to.equal(true)
      let asked = ''
      element.confirm = async message => {
        asked = message
        return true
      }
      labelled(dialog.shadowRoot, 'Archive').click()
      await waitUntil(() => calls.includes('archive t'), 'the team to be archived')
      expect(asked).to.contain('Morning')
      await waitUntil(() => dialog._modal.value?.open === false, 'the dialog to close')
    })

    it('shows a team’s colour as a dot in its row, and none for a team with no colour', async () => {
      const { root } = await opened()
      expect(root.querySelector('li[data-team="t"] .dot')).to.exist
      expect(root.querySelector('li[data-team="old"] .dot')).to.equal(null)
    })

    it('asks for no name when the form has none, and for nothing at all when there is no team', async () => {
      const { dialog } = await opened()
      const asked: string[] = []
      dialog.addEventListener('church-team-dialog:change', event => {
        const { action, name } = event as unknown as { action: string; name: string }
        asked.push(`${action} ${name}`)
      })
      dialog._save({
        preventDefault() {},
        currentTarget: document.createElement('form'),
      } as unknown as Event)
      expect(asked).to.deep.equal(['rename '])
      dialog.team = null
      dialog._save({
        preventDefault() {},
        currentTarget: document.createElement('form'),
      } as unknown as Event)
      dialog._archive()
      dialog._colour('#112233')
      expect(asked).to.have.length(1)
    })

    it('is not offered for an archived team, or to anyone but an admin', async () => {
      const { root } = await opened()
      expect(root.querySelector('li[data-team="old"] .edit')).to.equal(null)
      const other = setup('writer')
      other.teams.push(team('t', 'Morning'))
      await ready(other.element)
      expect(
        must(part<ChurchTeams>(other.element, 'church-teams').shadowRoot).querySelector('.edit')
      ).to.equal(null)
      expect(other.element.shadowRoot?.querySelector('church-team-dialog')).to.equal(null)
    })
  })

  it('brings an archived team back, and deletes one for good only after asking, and only an archived one', async () => {
    const { element, teams, calls } = setup()
    teams.push(team('live', 'Live'), team('old', 'Old', [], true))
    await ready(element)
    const root = must(part<ChurchTeams>(element, 'church-teams').shadowRoot)
    // (the live team is changed in its dialog, and cannot be deleted)
    const live = must(root.querySelector('li[data-team="live"]'))
    expect(buttons(live).map(button => button.textContent?.trim())).to.deep.equal(['Edit'])
    const old = must(root.querySelector('li[data-team="old"]'))
    expect(buttons(old).map(button => button.textContent?.trim())).to.deep.equal([
      'Restore',
      'Delete',
    ])

    element.confirm = async () => false
    labelled(old, 'Delete').click()
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(calls).to.deep.equal([])

    let asked = ''
    element.confirm = async message => {
      asked = message
      return true
    }
    labelled(old, 'Delete').click()
    await waitUntil(() => calls.includes('delete old'), 'the team to be deleted')
    expect(asked).to.contain('cannot be undone')

    labelled(
      must(
        must(part<ChurchTeams>(element, 'church-teams').shadowRoot).querySelector(
          'li[data-team="old"]'
        )
      ),
      'Restore'
    ).click()
    await waitUntil(() => calls.includes('restore old'), 'the team to be restored')
  })
})

describe('the people of a church', () => {
  it('shows each person by name, else by address, else by id, with the teams they are on', async () => {
    const { element, teams, members } = setup()
    teams.push(
      team('t', 'Morning', ['a']),
      team('u', 'Evening', ['a', 'b']),
      team('old', 'Old', ['a'], true)
    )
    members.push(
      member('a', 'Pat', 'admin'),
      { ...member('b', null), email: 'b@example.com' },
      member('c', null, 'reader')
    )
    await ready(element)
    const people = part<ChurchPeople>(element, 'church-people')
    await people.updateComplete
    const row = (id: string) =>
      must(people.shadowRoot?.querySelector<HTMLElement>(`[data-member="${id}"]`))
    expect(row('a').querySelector('.name')?.textContent?.trim()).to.equal('Pat')
    expect(row('b').querySelector('.name')?.textContent?.trim()).to.equal('b@example.com')
    expect(row('c').querySelector('.name')?.textContent?.trim()).to.equal('c')
    expect(row('a').querySelector('.role')?.textContent?.trim()).to.equal('Admin')
    expect(row('c').querySelector('.role')?.textContent?.trim()).to.equal('Team member')
    // (the live teams only: an archived team is not one they are on)
    expect([...row('a').querySelectorAll('.chip')].map(chip => chip.textContent)).to.deep.equal([
      'Morning',
      'Evening',
    ])
    expect([...row('b').querySelectorAll('.chip')].map(chip => chip.textContent)).to.deep.equal([
      'Evening',
    ])
    expect(row('c').querySelector('.chip')).to.equal(null)
    expect(row('c').textContent).to.contain('No team')
  })

  it('marks the person looking at the page', async () => {
    const { element, members } = setup()
    members.push({ ...member('a', 'Pat', 'admin'), me: 1 }, member('b', 'Sam'))
    await ready(element)
    const people = part<ChurchPeople>(element, 'church-people')
    await people.updateComplete
    expect(people.shadowRoot?.querySelector('[data-member="a"] .you')?.textContent).to.equal(
      '(you)'
    )
    expect(people.shadowRoot?.querySelector('[data-member="b"] .you')).to.equal(null)
  })

  it('has a name, role and teams column for an admin, and a name and role for anyone else', async () => {
    const { element, members } = setup()
    members.push(member('a', 'Pat'))
    await ready(element)
    const people = part<ChurchPeople>(element, 'church-people')
    await people.updateComplete
    const heads = (root: ParentNode | null | undefined) =>
      [...(root?.querySelectorAll('[role="columnheader"]') ?? [])].map(each =>
        each.textContent?.trim()
      )
    expect(heads(people.shadowRoot)).to.deep.equal(['Name', 'Role', 'Teams', 'Actions'])
    const reader = setup('reader')
    reader.members.push(member('a', 'Pat'))
    await ready(reader.element)
    const readers = part<ChurchPeople>(reader.element, 'church-people')
    await readers.updateComplete
    expect(heads(readers.shadowRoot)).to.deep.equal(['Name', 'Role'])
  })

  it('has Edit for each person and Invite only when there is a live team to invite to', async () => {
    const { element, teams, members } = setup()
    members.push(member('a', 'Pat'))
    await ready(element)
    const people = part<ChurchPeople>(element, 'church-people')
    await people.updateComplete
    expect(people.shadowRoot?.querySelector('.invite')).to.equal(null)
    teams.push(team('t', 'Morning'))
    await element.load()
    // (loading again makes the table again)
    const again = part<ChurchPeople>(element, 'church-people')
    await again.updateComplete
    expect(again.shadowRoot?.querySelector('.invite')).to.exist
    expect(again.shadowRoot?.querySelector('.edit')?.getAttribute('aria-label')).to.equal(
      'Edit Pat'
    )
  })
})

describe('the invitations that have not been accepted', () => {
  const invite = (
    id: string,
    email: string,
    teams: ChurchPendingInvite['teams']
  ): ChurchPendingInvite => ({
    id,
    email,
    role: 'writer',
    teams,
    createdAt: '2026-12-01T10:00:00.000Z',
    expiresAt: '2026-12-08T10:00:00.000Z',
    emailed: true,
  })
  const rows = (element: ChurchPage) => [
    ...(part<ChurchPeople>(element, 'church-people').shadowRoot?.querySelectorAll<HTMLElement>(
      '[data-invite]'
    ) ?? []),
  ]

  it('are listed in the people table for an admin, with the teams and when they run out', async () => {
    const { element, members, invites } = setup()
    members.push(member('a', 'Pat', 'admin'))
    invites.push(
      invite('i1', 'sam@example.com', [
        { id: 't', name: 'Sunday Worship' },
        { id: 'u', name: 'Youth' },
      ]),
      invite('i2', 'lee@example.com', [])
    )
    await ready(element)
    await part<ChurchPeople>(element, 'church-people').updateComplete
    const shown = rows(element)
    expect(shown.map(row => row.dataset.invite)).to.deep.equal(['i1', 'i2'])
    expect(shown[0].querySelector('.name')?.textContent).to.contain('sam@example.com')
    expect(shown[0].querySelector('.badge')?.textContent).to.equal('Invited')
    // (the day, as the browser's language writes it: "8 Dec" or "Dec 8")
    expect(shown[0].querySelector('.expires')?.textContent).to.match(/^Expires (8 Dec|Dec 8)/)
    expect(shown[0].querySelector('.role')?.textContent?.trim()).to.equal('Worship leader')
    expect([...shown[0].querySelectorAll('.chip')].map(chip => chip.textContent)).to.deep.equal([
      'Sunday Worship',
      'Youth',
    ])
    expect(shown[1].textContent).to.contain('No team')
    // (they come after the people)
    const all = [
      ...(part<ChurchPeople>(element, 'church-people').shadowRoot?.querySelectorAll('.person') ??
        []),
    ]
    expect(all.at(-1)).to.equal(shown[1])
  })

  it('are not asked for, or shown, when the person is not an admin', async () => {
    const { element, members, invites } = setup('writer')
    members.push(member('a', 'Pat', 'admin'))
    invites.push(invite('i1', 'sam@example.com', []))
    let asked = 0
    element.api = {
      ...element.api,
      invites: async () => {
        asked++
        return [...invites]
      },
    }
    await ready(element)
    await element.load()
    expect(asked).to.equal(0)
    expect(rows(element)).to.have.length(0)
  })

  it('are cancelled after asking, and gone from the table, and not if the person does not confirm', async () => {
    const { element, members, invites, calls } = setup()
    members.push(member('a', 'Pat', 'admin'))
    invites.push(invite('i1', 'sam@example.com', [{ id: 't', name: 'Sunday Worship' }]))
    await ready(element)
    const people = part<ChurchPeople>(element, 'church-people')
    await people.updateComplete
    const button = () =>
      must(people.shadowRoot?.querySelector<HTMLButtonElement>('[data-invite="i1"] .cancel'))
    expect(button().getAttribute('aria-label')).to.equal('Cancel the invitation to sam@example.com')
    element.confirm = async () => false
    button().click()
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(calls).to.deep.equal([])
    let asked = ''
    element.confirm = async message => {
      asked = message
      return true
    }
    button().click()
    await waitUntil(
      () => calls.includes('cancel i1') && !element._busy,
      'the invitation to be cancelled'
    )
    expect(asked).to.contain('sam@example.com')
    await waitUntil(() => rows(element).length === 0, 'the row to go')
  })

  it('leave the page as it is when they cannot be listed (an older Worker)', async () => {
    const { element, members } = setup()
    members.push(member('a', 'Pat', 'admin'))
    element.api = {
      ...element.api,
      invites: async () => {
        throw new Error('404')
      },
    }
    await ready(element)
    expect(part<ChurchPeople>(element, 'church-people').shadowRoot?.textContent).to.contain('Pat')
    expect(rows(element)).to.have.length(0)
  })

  it('are disabled to cancel while offline, like every other change', async () => {
    const { element, members, invites } = setup()
    members.push(member('a', 'Pat', 'admin'))
    invites.push(invite('i1', 'sam@example.com', []))
    await ready(element)
    const online = Object.getOwnPropertyDescriptor(Navigator.prototype, 'onLine')
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
    try {
      window.dispatchEvent(new Event('offline'))
      await element.updateComplete
      const people = part<ChurchPeople>(element, 'church-people')
      await people.updateComplete
      expect(
        must(people.shadowRoot?.querySelector<HTMLButtonElement>('.cancel')).disabled
      ).to.equal(true)
    } finally {
      Reflect.deleteProperty(navigator, 'onLine')
      if (online) Object.defineProperty(Navigator.prototype, 'onLine', online)
      window.dispatchEvent(new Event('online'))
    }
  })
})

describe('changing a person', () => {
  async function opened() {
    const context = setup()
    context.teams.push(
      team('a', 'Morning', ['p']),
      team('b', 'Evening', []),
      team('old', 'Old', ['p'], true)
    )
    context.members.push(member('p', 'Pat', 'writer'), member('q', 'Sam', 'admin'))
    await ready(context.element)
    const people = part<ChurchPeople>(context.element, 'church-people')
    await people.updateComplete
    must(people.shadowRoot?.querySelector<HTMLButtonElement>('[data-member="p"] .edit')).click()
    const dialog = part<ChurchPersonDialog>(context.element, 'church-person-dialog')
    await waitUntil(() => dialog.member?.id === 'p' && dialog._modal.value?.open, 'the dialog')
    await dialog.updateComplete
    return { ...context, dialog }
  }

  it('shows their role and the live teams, ticking the ones they are on', async () => {
    const { dialog } = await opened()
    const root = must(dialog.shadowRoot)
    expect(must(root.querySelector<HTMLSelectElement>('select[name="role"]')).value).to.equal(
      'writer'
    )
    const boxes = [...root.querySelectorAll<HTMLInputElement>('input[name="team"]')]
    expect(boxes.map(box => [box.value, box.checked])).to.deep.equal([
      ['a', true],
      ['b', false],
    ])
  })

  it('changes their role and teams together, putting them on and taking them off, and closes', async () => {
    const { element, dialog, calls } = await opened()
    const root = must(dialog.shadowRoot)
    must(root.querySelector<HTMLSelectElement>('select[name="role"]')).value = 'reader'
    const [morning, evening] = [...root.querySelectorAll<HTMLInputElement>('input[name="team"]')]
    morning.checked = false
    evening.checked = true
    submit(must(root.querySelector('form')))
    await waitUntil(() => calls.length === 3 && !element._busy, 'the changes')
    expect(calls).to.deep.equal(['role p reader', 'off a p', 'on b p'])
    await waitUntil(() => dialog._modal.value?.open === false, 'the dialog to close')
  })

  it('changes nothing it was not asked to', async () => {
    const { element, dialog, calls } = await opened()
    submit(must(dialog.shadowRoot?.querySelector('form')))
    await waitUntil(
      () => dialog._modal.value?.open === false && !element._busy,
      'the dialog to close'
    )
    expect(calls).to.deep.equal([])
  })

  it('removes them from the church only after asking, and leaves the dialog open if not', async () => {
    const { element, dialog, calls } = await opened()
    element.confirm = async () => false
    labelled(dialog.shadowRoot, 'Remove from church').click()
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(calls).to.deep.equal([])
    expect(dialog._modal.value?.open).to.equal(true)
    element.confirm = async message => {
      expect(message).to.contain('Pat')
      return true
    }
    labelled(dialog.shadowRoot, 'Remove from church').click()
    await waitUntil(() => calls.includes('remove p'), 'the person to be removed')
    await waitUntil(() => dialog._modal.value?.open === false, 'the dialog to close')
  })

  it('stays open, and says so, when the change could not be made', async () => {
    const { element, dialog } = await opened()
    element.api = {
      ...element.api,
      setRole: async () => {
        throw new Error('the last admin')
      },
    }
    must(dialog.shadowRoot?.querySelector<HTMLSelectElement>('select[name="role"]')).value = 'admin'
    submit(must(dialog.shadowRoot?.querySelector('form')))
    await waitUntil(() => shownToast() !== undefined, 'the failure')
    expect(shownToast()?.kind).to.equal('error')
    expect(dialog._modal.value?.open).to.equal(true)
  })

  it('says there are no teams when the church has none live', async () => {
    const { dialog, teams } = await opened()
    for (const each of teams) each.archivedAt = '2026-11-01'
    dialog.teams = [...teams]
    await dialog.updateComplete
    expect(dialog.shadowRoot?.textContent).to.contain('no teams yet')
  })
})

describe('inviting someone', () => {
  async function opened(teamCount = 2) {
    const context = setup()
    for (const id of ['a', 'b', 'c'].slice(0, teamCount)) context.teams.push(team(id, `Team ${id}`))
    context.teams.push(team('old', 'Old', [], true))
    await ready(context.element)
    const people = part<ChurchPeople>(context.element, 'church-people')
    await people.updateComplete
    must(people.shadowRoot?.querySelector<HTMLButtonElement>('.invite')).click()
    const dialog = part<ChurchInviteDialog>(context.element, 'church-invite-dialog')
    await waitUntil(() => dialog._modal.value?.open, 'the dialog')
    await dialog.updateComplete
    return { ...context, dialog }
  }
  const boxes = (dialog: ChurchInviteDialog) => [
    ...(dialog.shadowRoot?.querySelectorAll<HTMLInputElement>('input[name="team"]') ?? []),
  ]
  const fill = (dialog: ChurchInviteDialog, email: string) => {
    const form = must(dialog.shadowRoot?.querySelector<HTMLFormElement>('form'))
    must(form.querySelector<HTMLInputElement>('input[name="email"]')).value = email
    return form
  }

  it('offers the live teams, none ticked when there are several, and "All teams"', async () => {
    const { dialog } = await opened()
    expect(boxes(dialog).map(box => [box.value, box.checked])).to.deep.equal([
      ['a', false],
      ['b', false],
    ])
    labelled(dialog.shadowRoot, 'All teams').click()
    expect(boxes(dialog).every(box => box.checked)).to.equal(true)
  })

  it('has the one team ticked when there is only one, and no "All teams"', async () => {
    const { dialog } = await opened(1)
    expect(boxes(dialog).map(box => [box.value, box.checked])).to.deep.equal([['a', true]])
    expect(
      buttons(dialog.shadowRoot).some(button => button.textContent?.trim() === 'All teams')
    ).to.equal(false)
  })

  it('asks for a team when none is ticked, and invites no one', async () => {
    const { dialog, calls } = await opened()
    submit(fill(dialog, 'sam@example.com'))
    await dialog.updateComplete
    expect(dialog.shadowRoot?.querySelector('[role="alert"]')?.textContent).to.contain(
      'at least one team'
    )
    expect(calls).to.deep.equal([])
  })

  it('makes one invitation for the teams that are ticked, and shows its link to copy or send', async () => {
    const { element, dialog, calls } = await opened()
    const form = fill(dialog, ' Sam@Example.com ')
    for (const box of boxes(dialog)) box.checked = true
    must(form.querySelector<HTMLSelectElement>('select[name="role"]')).value = 'writer'
    submit(form)
    await waitUntil(() => dialog.made.length === 1 && !element._busy, 'the invitation')
    // (one invitation, with all the teams in it, however many were ticked)
    expect(calls).to.deep.equal(['invite a+b sam@example.com writer'])
    await dialog.updateComplete
    const shown = [...(dialog.shadowRoot?.querySelectorAll('.invite') ?? [])]
    expect(shown).to.have.length(1)
    expect(shown[0].textContent).to.contain('Team a and Team b')
    expect(shown[0].textContent).to.contain('We have emailed the invite')
    expect(must(shown[0].querySelector<HTMLInputElement>('input.link')).value).to.contain(
      '/join/code-a-b'
    )
    expect(dialog.shadowRoot?.querySelectorAll('invite-send')).to.have.length(1)
  })

  it('says what was not emailed, as such', async () => {
    const { element, dialog } = await opened()
    const form = fill(dialog, 'sam@example.com')
    boxes(dialog)[1].checked = true
    submit(form)
    await waitUntil(() => dialog.made.length === 1 && !element._busy, 'the invitation')
    await dialog.updateComplete
    expect(dialog.shadowRoot?.querySelector('.invite')?.textContent).to.contain(
      'could not be emailed'
    )
  })

  it('copies a link, and says so, and says when it could not', async () => {
    const { element, dialog } = await opened(1)
    submit(fill(dialog, 'sam@example.com'))
    await waitUntil(() => dialog.made.length === 1 && !element._busy, 'the invitation')
    await dialog.updateComplete
    const copied: string[] = []
    dialog.copyText = async text => void copied.push(text)
    labelled(dialog.shadowRoot, 'Copy invitation link').click()
    await waitUntil(() => copied.length === 1, 'the link to be copied')
    expect(shownToast()?.message).to.contain('copied')
    clearToasts()
    dialog.copyText = async () => {
      throw new Error('clipboard unavailable')
    }
    labelled(dialog.shadowRoot, 'Copy invitation link').click()
    await waitUntil(() => shownToast()?.kind === 'error', 'the failure')
  })

  it('starts again on an empty form for another person', async () => {
    const { element, dialog } = await opened(1)
    submit(fill(dialog, 'sam@example.com'))
    await waitUntil(() => dialog.made.length === 1 && !element._busy, 'the invitation')
    await dialog.updateComplete
    labelled(dialog.shadowRoot, 'Invite someone else').click()
    await waitUntil(() => dialog.made.length === 0, 'the form again')
    await dialog.updateComplete
    expect(
      must(dialog.shadowRoot?.querySelector<HTMLInputElement>('input[name="email"]')).value
    ).to.equal('')
  })

  it('says so, and shows no link, when the invitation could not be made', async () => {
    const { element, dialog } = await opened()
    element.api = {
      ...element.api,
      invite: async () => {
        throw new Error('too many invitations')
      },
    }
    const form = fill(dialog, 'sam@example.com')
    for (const box of boxes(dialog)) box.checked = true
    submit(form)
    await waitUntil(() => shownToast()?.kind === 'error', 'the failure')
    await dialog.updateComplete
    expect(dialog.made).to.have.length(0)
    expect(dialog.shadowRoot?.querySelector('form')).to.exist
  })
})

describe('a church’s details', () => {
  it('are changed in a dialog, by an admin, which closes when they are saved', async () => {
    const { element, calls } = setup()
    await ready(element)
    const dialog = part<ChurchDetailsDialog>(element, 'church-details-dialog')
    part<HTMLButtonElement>(element, '.edit-details').click()
    await waitUntil(() => dialog._modal.value?.open, 'the dialog')
    await dialog.updateComplete
    const form = must(dialog.shadowRoot?.querySelector<HTMLFormElement>('form'))
    expect(must(form.querySelector<HTMLInputElement>('[name="name"]')).value).to.equal('St Mary')
    must(form.querySelector<HTMLInputElement>('[name="name"]')).value = 'St Mary’s'
    submit(form)
    await waitUntil(() => calls.includes('update St Mary’s') && !element._busy, 'the change')
    await waitUntil(() => dialog._modal.value?.open === false, 'the dialog to close')
  })
})

describe('changing a church offline', () => {
  it('refuses, says so, and disables the controls, rather than queueing', async () => {
    const { element, teams, members, calls } = setup()
    teams.push(team('t', 'Morning'))
    members.push(member('a', 'Pat'))
    await ready(element)
    const online = Object.getOwnPropertyDescriptor(Navigator.prototype, 'onLine')
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
    try {
      window.dispatchEvent(new Event('offline'))
      await element.updateComplete
      expect(element.shadowRoot?.querySelector('#offline-note')?.textContent).to.contain(
        'You need to be online'
      )
      for (const selector of ['church-teams', 'church-people']) {
        const part_ = part<ChurchTeams | ChurchPeople>(element, selector)
        await part_.updateComplete
        expect(buttons(part_.shadowRoot).length).to.be.greaterThan(0)
        expect(buttons(part_.shadowRoot).every(button => button.disabled)).to.equal(true)
      }
      expect(part<HTMLButtonElement>(element, '.edit-details').disabled).to.equal(true)
      let made = 0
      expect(await element.run(async () => void made++)).to.equal(false)
      expect(made).to.equal(0)
      expect(calls).to.deep.equal([])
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

  it('does not start a change while one is under way', async () => {
    const { element } = setup()
    await ready(element)
    element._busy = true
    let called = false
    expect(
      await element.run(async () => {
        called = true
      })
    ).to.equal(false)
    expect(called).to.equal(false)
    element._busy = false
  })

  it('sets this device up for what was made as part of making it, not at a later check', async () => {
    const { element, checked } = setup()
    await ready(element)
    expect(await element.run(async () => {})).to.equal(true)
    expect(checked).to.deep.equal([true])
  })
})

describe('leaving a church', () => {
  it('lets a member leave after asking, and goes to the account', async () => {
    const { element, members, visited, calls } = setup('writer')
    members.push({ ...member('me', 'Pat'), me: 1 }, { ...member('other', 'Sam', 'admin'), me: 0 })
    await ready(element)
    const leave = part<HTMLButtonElement>(element, '#leave-church')
    element.confirm = async () => false
    leave.click()
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(calls).to.deep.equal([])
    expect(visited).to.deep.equal([])
    element.confirm = async () => true
    leave.click()
    await waitUntil(() => visited.length === 1, 'to go to the account')
    expect(calls).to.deep.equal(['remove me'])
    expect(visited).to.deep.equal(['/account'])
  })

  it('offers no way to leave to someone who is not told they are a member (an older Worker)', async () => {
    const { element, members } = setup('writer')
    members.push(member('me', 'Pat'))
    await ready(element)
    expect(element.shadowRoot?.querySelector('#leave-church')).to.equal(null)
  })
})

describe('the parts of the page, on their own', () => {
  const noForm = () => document.createElement('form')
  const asked = { preventDefault() {}, currentTarget: noForm() } as unknown as Event

  it('reads a form with nothing in it as a church with nothing in it', () => {
    expect(readChurchDetails(noForm())).to.deep.equal({
      name: '',
      country: '',
      city: '',
      postcode: null,
      ccliLicence: null,
      licences: {},
    })
    expect(readChurchDetails(noForm(), aChurch()).licences).to.deep.equal({})
  })

  it('asks for a team with no name when the form has none, and shows no count when it is not told who is on a team', async () => {
    const teams = document.createElement('church-teams')
    teams.admin = true
    teams.teams = [{ id: 't', name: 'Morning', archivedAt: null, followed: 1 }]
    document.body.append(teams)
    try {
      await teams.updateComplete
      expect(teams.shadowRoot?.querySelector('.count')).to.equal(null)
      let name: string | null = null
      teams.addEventListener('church-teams:request', event => {
        name = (event as unknown as { name: string }).name
      })
      teams._add(asked)
      expect(name).to.equal('')
    } finally {
      teams.remove()
    }
  })

  it('keeps a person’s role when the form has none, and does nothing with no person', async () => {
    const dialog = document.createElement('church-person-dialog')
    document.body.append(dialog)
    try {
      await dialog.updateComplete
      const sent: string[] = []
      dialog.addEventListener('church-person:change', event => {
        const { role, teams } = event as unknown as { role: string; teams: string[] }
        sent.push(`${role} ${teams.length}`)
      })
      dialog._save(asked)
      dialog._remove()
      expect(sent).to.deep.equal([])
      dialog.member = member('p', 'Pat', 'admin')
      dialog._save(asked)
      expect(sent).to.deep.equal(['admin 0'])
    } finally {
      dialog.remove()
    }
  })

  it('invites with an empty address and the lowest role when the form has neither, and copies to the clipboard', async () => {
    const dialog = document.createElement('church-invite-dialog')
    document.body.append(dialog)
    try {
      await dialog.updateComplete
      const sent: string[] = []
      dialog.addEventListener('church-invite:create', event => {
        const { email, role, teams } = event as unknown as {
          email: string
          role: string
          teams: string[]
        }
        sent.push(`${email}|${role}|${teams.join()}`)
      })
      const form = noForm()
      form.innerHTML = '<input type="checkbox" name="team" value="a" checked>'
      dialog._send({ preventDefault() {}, currentTarget: form } as unknown as Event)
      expect(sent).to.deep.equal(['|reader|a'])
      const previous = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
      const written: string[] = []
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async (text: string) => void written.push(text) },
      })
      try {
        await dialog.copyText('https://example.com/join/x')
      } finally {
        if (previous) Object.defineProperty(navigator, 'clipboard', previous)
        else Reflect.deleteProperty(navigator, 'clipboard')
      }
      expect(written).to.deep.equal(['https://example.com/join/x'])
    } finally {
      dialog.remove()
    }
  })

  it('asks the person with the confirmation dialog of the page', async () => {
    const { element } = setup()
    await ready(element)
    const modal = must(element._confirm.value)
    modal.ask = async () => true
    // (the page of a test answers for itself: this is the page's own)
    const confirmed = Object.getPrototypeOf(element).confirm.call(element, 'Continue?')
    expect(await confirmed).to.equal(true)
    expect(modal.message).to.equal('Continue?')
  })
})
