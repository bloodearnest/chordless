/** One church's page (church-view.ts): it is the church the route names */
import { expect } from '@open-wc/testing'
import type { ChurchPage } from '../src/components/church-page.ts'
import '../src/js/views/church-view.ts'
import type { ChurchView } from '../src/js/views/church-view.ts'
import { must } from './must.ts'
import { waitUntil } from './test-helpers.ts'

const { describe, it, afterEach } = window

describe('the church view', () => {
  let view: ChurchView | undefined
  afterEach(() => view?.remove())

  async function open(route: ChurchView['route']) {
    view = document.createElement('church-view')
    view.route = route
    document.body.append(view)
    await view.updateComplete
    await waitUntil(() => view?.querySelector('church-page'), 'the page')
    return must(view.querySelector<ChurchPage>('church-page'))
  }

  it('is the page of the church the route names', async () => {
    const page = await open({ name: 'church', churchId: 'church-7' })
    expect(page.churchId).to.equal('church-7')
  })

  it('is the page of no church for any other route', async () => {
    const page = await open({ name: 'account' })
    expect(page.churchId).to.equal('')
  })
})
