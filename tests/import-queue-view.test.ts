import { expect, fixture, html } from '@open-wc/testing'
import '../src/js/views/import-queue-view.ts'
import { suppressConsoleLogs } from './test-helpers.ts'

const { it } = window

suppressConsoleLogs()

it('import-queue-view shows the songs waiting to be imported', async () => {
  const view = await fixture(html`<import-queue-view></import-queue-view>`)
  expect(view.querySelector('app-header')).to.not.equal(null)
  expect(view.querySelector('import-queue')).to.not.equal(null)
})

it('shows the steps of the one its address names', async () => {
  const route = { name: 'import-queue', importId: '01ONE' }
  const view = await fixture(html`<import-queue-view .route=${route}></import-queue-view>`)
  expect(view.querySelector('import-queue')).to.equal(null)
  expect(view.querySelector('import-steps')?.getAttribute('import-id')).to.equal('01ONE')
})
