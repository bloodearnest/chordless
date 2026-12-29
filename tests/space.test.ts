import { expect } from '@open-wc/testing'
import { getDefaultSpaceId, setDefaultSpaceId } from '../src/js/spaces/default-space.ts'
import {
  createSpace,
  deleteSpace as deleteSpaceAndData,
  ensureDefaultSpace,
  ensurePersonalSpace,
  forgetCurrentSpaceKeys,
  getOrCreateDefaultSpace,
  getSpaceByName,
  listSpaces,
  renameSpace,
} from '../src/js/spaces/space.ts'
import { SpaceDB } from '../src/js/spaces/space-db.ts'
import { must } from './must.ts'
import { suppressConsoleLogs } from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

describe('the default space, made on a first visit', () => {
  beforeEach(async () => {
    // As on a first visit: no default one yet
    for (const space of await listSpaces()) {
      if (space.name === 'Personal') await deleteSpace(space.id)
    }
  })

  it('creates the default space once when called twice at the same time', async () => {
    const [first, second] = await Promise.all([
      getOrCreateDefaultSpace(),
      getOrCreateDefaultSpace(),
    ])
    expect(first.name).to.equal('Personal')
    expect(second.id).to.equal(first.id)
    const personal = (await listSpaces()).filter(space => space.name === 'Personal')
    expect(personal).to.have.length(1)
  })

  it('refuses a name already in use with a ConstraintError, not a bare null', async () => {
    const { name } = await getOrCreateDefaultSpace()
    let error: Error | null = null
    try {
      await createSpace(name)
    } catch (caught) {
      error = caught as Error
    }
    expect(error?.name).to.equal('ConstraintError')
  })
})

describe('ensurePersonalSpace', () => {
  const team = { id: 'team-1', role: 'writer' as const }
  const space = (over: Partial<import('../src/js/data-types.ts').Space>) => ({
    id: crypto.randomUUID(),
    name: 'x',
    createdDate: '2026-11-17T00:00:00Z',
    modifiedDate: '2026-11-17T00:00:00Z',
    ...over,
  })
  beforeEach(async () => {
    for (const each of await listSpaces()) {
      if (each.name === 'Personal') await deleteSpace(each.id)
    }
  })

  it('leaves a device with no spaces alone: first use makes the Personal one, an invite does not', async () => {
    await ensurePersonalSpace([])
    expect(await getSpaceByName('Personal')).to.equal(undefined)
  })

  it('makes a Personal space for a device that has only Teams', async () => {
    await ensurePersonalSpace([space({ name: 'Choir', team })])
    expect(await getSpaceByName('Personal')).to.not.equal(undefined)
  })

  it('makes nothing when the person has a space of their own, whatever it is called', async () => {
    await ensurePersonalSpace([space({ name: 'Choir', team }), space({ name: 'Bea Singer' })])
    expect(await getSpaceByName('Personal')).to.equal(undefined)
  })

  it('reads the spaces itself when not given them, and makes only one when asked twice', async () => {
    await ensurePersonalSpace()
    await ensurePersonalSpace([space({ name: 'Choir', team })])
    await ensurePersonalSpace([space({ name: 'Choir', team })])
    expect((await listSpaces()).filter(each => each.name === 'Personal').length).to.be.at.most(1)
  })
})

describe('what the current space left in the browser', () => {
  const KEYS = [
    'current-space-id',
    'current-space-name',
    'current-space-read-only',
    'current-organisation-id',
    'current-organisation-name',
    'current-organisation-read-only',
  ]

  it('is forgotten: nothing reads it any more', () => {
    for (const key of KEYS) localStorage.setItem(key, 'x')
    forgetCurrentSpaceKeys()
    for (const key of KEYS) expect(localStorage.getItem(key), key).to.equal(null)
  })
})

describe('finding a space', () => {
  const unique = name => `${name} ${crypto.randomUUID().slice(0, 8)}`

  it('is by name', async () => {
    const space = await createSpace(unique('Named'))
    expect(must(await getSpaceByName(space.name)).id).to.equal(space.id)
    expect(await getSpaceByName(unique('Nobody'))).to.equal(undefined)
  })

  it('gives the default space chosen, for what no space was asked for', async () => {
    const before = getDefaultSpaceId()
    const space = await createSpace(unique('Chosen'))
    setDefaultSpaceId(space.id)
    try {
      expect((await ensureDefaultSpace()).id).to.equal(space.id)
    } finally {
      setDefaultSpaceId(before)
    }
  })
})

describe('creating the default space beside another page', () => {
  const realByName = SpaceDB.prototype.getSpaceByName
  afterEach(() => {
    SpaceDB.prototype.getSpaceByName = realByName
  })

  it('reads back the one the other page made, when the name is taken', async () => {
    const { id } = await getOrCreateDefaultSpace()
    // The first look finds nothing (the other page had not made it yet); making it is refused
    let looks = 0
    SpaceDB.prototype.getSpaceByName = function (name) {
      return looks++ === 0 ? Promise.resolve(undefined) : realByName.call(this, name)
    }
    expect((await getOrCreateDefaultSpace()).id).to.equal(id)
  })

  it('gives up when the name is taken and then cannot be found', async () => {
    await getOrCreateDefaultSpace()
    SpaceDB.prototype.getSpaceByName = () => Promise.resolve(undefined)
    let error: Error | null = null
    try {
      await getOrCreateDefaultSpace()
    } catch (caught) {
      error = caught as Error
    }
    expect(error?.name).to.equal('ConstraintError')
  })

  it('passes on any other failure', async () => {
    const realCreate = SpaceDB.prototype.createSpace
    SpaceDB.prototype.getSpaceByName = () => Promise.resolve(undefined)
    SpaceDB.prototype.createSpace = () => Promise.reject(new Error('disk full'))
    try {
      let message = ''
      try {
        await getOrCreateDefaultSpace()
      } catch (caught) {
        message = (caught as Error).message
      }
      expect(message).to.equal('disk full')
    } finally {
      SpaceDB.prototype.createSpace = realCreate
    }
  })
})

describe('renaming a space', () => {
  const unique = name => `${name} ${crypto.randomUUID().slice(0, 8)}`

  it('keeps its id', async () => {
    const space = await createSpace(unique('Before'))
    const after = unique('After')
    const renamed = await renameSpace(space.id, after)
    expect(renamed.id).to.equal(space.id)
    expect(renamed.name).to.equal(after)
  })

  it('may be given its own name again', async () => {
    const space = await createSpace(unique('Same'))
    expect((await renameSpace(space.id, space.name)).name).to.equal(space.name)
  })

  it('refuses one that is not there, or a name already in use', async () => {
    const first = await createSpace(unique('First'))
    const second = await createSpace(unique('Second'))
    let message = ''
    try {
      await renameSpace('nobody', 'x')
    } catch (error) {
      message = (error as Error).message
    }
    expect(message).to.equal('Space nobody not found')
    try {
      await renameSpace(second.id, first.name)
    } catch (error) {
      message = (error as Error).message
    }
    expect(message).to.equal(`Space "${first.name}" already exists`)
  })
})

describe('deleting a space and its data', () => {
  it('refuses one that is not there', async () => {
    let message = ''
    try {
      await deleteSpaceAndData('nobody')
    } catch (error) {
      message = (error as Error).message
    }
    expect(message).to.equal('Space nobody not found')
  })
})

/** Delete a space record directly, to reset to a first visit */
function deleteSpace(id) {
  return new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('spaces')
    open.onsuccess = () => {
      const tx = open.result.transaction(['spaces'], 'readwrite')
      tx.objectStore('spaces').delete(id)
      tx.oncomplete = () => {
        open.result.close()
        resolve()
      }
      tx.onerror = () => reject(tx.error)
    }
  })
}

describe('isOneOfMine', () => {
  it('is a Personal space, or a team the person is on, and not a church’s team they are not on', async () => {
    const { isOneOfMine } = await import('../src/js/spaces/space.ts')
    expect(isOneOfMine({})).to.equal(true)
    expect(isOneOfMine({ team: { id: 't', role: 'owner' } })).to.equal(true)
    expect(
      isOneOfMine({ team: { id: 't', role: 'writer', churchId: 'c', followed: true } })
    ).to.equal(true)
    // (a team not yet told of: it is shown until the device hears it is not the person's)
    expect(isOneOfMine({ team: { id: 't', role: 'writer', churchId: 'c' } })).to.equal(true)
    expect(
      isOneOfMine({ team: { id: 't', role: 'writer', churchId: 'c', followed: false } })
    ).to.equal(false)
  })
})
