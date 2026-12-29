/** The list of the person's churches, and where to make or join one (church-console.ts); a church's own page is church-page.test.ts */
import { expect } from '@open-wc/testing'
import type { ChurchConsole } from '../src/components/church-console.ts'
import '../src/components/church-console.ts'
import type { ChurchInfo } from '../src/js/spaces/church-client.ts'
import { must } from './must.ts'
import { clearToasts, shownToast, waitUntil } from './test-helpers.ts'

const { describe, it, afterEach } = window
const elements: ChurchConsole[] = []
afterEach(() => {
  for (const element of elements.splice(0)) element.remove()
})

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

function setup() {
  const churches: ChurchInfo[] = []
  const checked: boolean[] = []
  const visited: string[] = []
  const element = document.createElement('church-console')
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
    create: async details => {
      churches.push({ ...details, id: 'church', role: 'admin' })
      return { id: 'church' }
    },
  }
  document.body.append(element)
  return { element, churches, checked, visited }
}

async function ready(element: ChurchConsole) {
  await waitUntil(() => !element._loading, 'churches to load')
  await element.updateComplete
}
function setInput(form: HTMLFormElement, name: string, value: string) {
  must(form.querySelector<HTMLInputElement>(`[name="${name}"]`)).value = value
}
function submit(form: HTMLFormElement) {
  form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
}

describe('the country of a church', () => {
  it('is chosen from a list of countries, named in the person’s language, with a prompt first', async () => {
    const { element } = setup()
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
      const { element } = setup()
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

describe('the list of churches', () => {
  it('lists the churches, each linking to its own page, with where to make one', async () => {
    const { element, churches } = setup()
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

  it('registers a church, sets this device up for it now, and goes to its page', async () => {
    const { element, churches, checked, visited } = setup()
    await ready(element)
    const creation = must(element.shadowRoot?.querySelector<HTMLFormElement>('details form'))
    setInput(creation, 'name', 'St Mary')
    setInput(creation, 'country', 'GB')
    setInput(creation, 'city', 'York')
    submit(creation)
    await waitUntil(() => churches.length === 1 && visited.length === 1, 'church to be created')
    expect(visited).to.deep.equal(['/account/church/church'])
    expect(checked).to.deep.equal([true])
  })

  it('warns about a matching licence and lets the person cancel', async () => {
    const { element, churches } = setup()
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

  it('accepts an invitation from the browser fragment, and goes to the church it joined', async () => {
    const { element, visited } = setup()
    element.api = {
      ...element.api,
      join: async () => ({ churchId: 'joined', teamId: 't', teams: ['t'] }),
    }
    window.history.replaceState(null, '', '#team=t&code=secret')
    try {
      await ready(element)
      element.join()
      await waitUntil(() => visited.length === 1, 'the page of the church')
      expect(visited).to.deep.equal(['/account/church/joined'])
      expect(element._joined).to.equal(true)
      expect(new URL(location.href).hash).to.equal('')
    } finally {
      window.history.replaceState(null, '', location.pathname)
    }
  })

  it('does nothing about a link with no code', async () => {
    const { element, visited } = setup()
    await ready(element)
    element.join()
    expect(element._busy).to.equal(false)
    expect(visited).to.deep.equal([])
  })

  it('refuses a change when offline, and says so, rather than queueing it', async () => {
    const { element } = setup()
    await ready(element)
    const online = Object.getOwnPropertyDescriptor(Navigator.prototype, 'onLine')
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
    try {
      window.dispatchEvent(new Event('offline'))
      await element.updateComplete
      expect(element.shadowRoot?.querySelector('#offline-note')?.textContent).to.contain(
        'You need to be online'
      )
      const create = must(
        element.shadowRoot?.querySelector<HTMLButtonElement>('details form button')
      )
      expect(create.disabled).to.equal(true)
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

  it('does not start a change while one is under way, and says when one fails', async () => {
    const { element } = setup()
    await ready(element)
    element._busy = true
    let called = false
    await element.run(async () => {
      called = true
    })
    expect(called).to.equal(false)
    element._busy = false
    await element.run(async () => {
      throw new Error('offline')
    })
    expect(element._busy).to.equal(false)
    expect(shownToast()?.kind).to.equal('error')
    clearToasts()
  })

  it('uses the confirmation dialog, and shows a sign-in prompt when not signed in', async () => {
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
      'Join church with invite code'
    )
    element.authenticated = async () => {
      throw new Error('offline')
    }
    await element.load()
    expect(element._loading).to.equal(false)
    clearToasts()
  })
})
