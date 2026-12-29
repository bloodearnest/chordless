/** A space's CCLI licence number (space-licence.ts): a chart from SongSelect gives a space with none its number. */
import { expect } from '@open-wc/testing'
import { createSpace, deleteSpace, getSpaceById } from '../src/js/spaces/space.ts'
import { noteLicence } from '../src/js/spaces/space-licence.ts'
import { suppressConsoleLogs } from './test-helpers.ts'

const { describe, it, afterEach } = window

suppressConsoleLogs()

describe('a space’s CCLI licence number', () => {
  const made: string[] = []
  afterEach(async () => {
    for (const id of made.splice(0)) await deleteSpace(id).catch(() => {})
  })

  it('is taken from a chart by a space with none, and left alone by one that has it', async () => {
    const space = await createSpace(`Licence ${crypto.randomUUID().slice(0, 8)}`)
    made.push(space.id)
    await noteLicence(space, '471102')
    const noted = await getSpaceById(space.id)
    expect(noted?.ccliLicence).to.equal('471102')
    await noteLicence(noted ?? space, '999999')
    expect((await getSpaceById(space.id))?.ccliLicence).to.equal('471102')
  })
})
