/**
 * Taking a space off this device (space-deletion.ts).
 */
import { expect } from '@open-wc/testing'
import { createSpace, deleteSpace, getSpaceById } from '../src/js/spaces/space.ts'
import { removeSpaceFromDevice } from '../src/js/spaces/space-deletion.ts'
import { suppressConsoleLogs } from './test-helpers.ts'

const { describe, it, afterEach } = window

suppressConsoleLogs()

describe('removing a space from the device', () => {
  const made: string[] = []

  const unique = (name: string) => `${name} ${crypto.randomUUID().slice(0, 8)}`
  async function space(name: string) {
    const created = await createSpace(unique(name))
    made.push(created.id)
    return created
  }
  const gone = async (id: string) => (await getSpaceById(id)) === undefined

  afterEach(async () => {
    for (const id of made.splice(0)) await deleteSpace(id).catch(() => {})
  })

  it('removes the space, and leaves the other spaces as they were', async () => {
    const first = await space('First')
    const second = await space('The next')
    await removeSpaceFromDevice(first)
    expect(await gone(first.id)).to.equal(true)
    expect(await gone(second.id)).to.equal(false)
  })
})
