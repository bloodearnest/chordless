/** One church's page (church-view.ts): it is the church the route names */
import { expect, waitUntil } from '@open-wc/testing'
import type { ChurchConsole } from '../src/components/church-console.ts'
import '../src/js/views/church-view.ts'
import type { ChurchView } from '../src/js/views/church-view.ts'
import { must } from './must.ts'

const { describe, it, afterEach } = window

describe('the church view', () => {
  let view: ChurchView | undefined
  afterEach(() => view?.remove())

  async function open(route: ChurchView['route']) {
    view = document.createElement('church-view')
    view.route = route
    document.body.append(view)
    await view.updateComplete
    await waitUntil(() => view?.querySelector('church-console'), 'the console')
    return must(view.querySelector<ChurchConsole>('church-console'))
  }

  it('is the page of the church the route names', async () => {
    const console = await open({ name: 'church', churchId: 'church-7' })
    expect(console.churchId).to.equal('church-7')
  })

  it('is the list of churches for any other route', async () => {
    const console = await open({ name: 'account' })
    expect(console.churchId).to.equal('')
  })
})
