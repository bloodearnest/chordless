/** What changed in a church's library (church-activity-view.ts): it is the church the route names */
import { expect } from '@open-wc/testing'
import type { ChurchActivity } from '../src/components/church-activity.ts'
import '../src/js/views/church-activity-view.ts'
import type { ChurchActivityView } from '../src/js/views/church-activity-view.ts'
import { must } from './must.ts'
import { waitUntil } from './test-helpers.ts'

const { describe, it, afterEach } = window

describe('the church activity view', () => {
  let view: ChurchActivityView | undefined
  afterEach(() => view?.remove())

  async function open(route: ChurchActivityView['route']) {
    view = document.createElement('church-activity-view')
    view.route = route
    document.body.append(view)
    await view.updateComplete
    await waitUntil(() => view?.querySelector('church-activity'), 'the page')
    return must(view.querySelector<ChurchActivity>('church-activity'))
  }

  it('is the activity of the church the route names', async () => {
    const page = await open({ name: 'church-activity', churchId: 'church-7' })
    expect(page.churchId).to.equal('church-7')
  })

  it('is the activity of no church for any other route', async () => {
    const page = await open({ name: 'account' })
    expect(page.churchId).to.equal('')
  })
})
