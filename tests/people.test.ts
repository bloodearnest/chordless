import { expect } from '@open-wc/testing'
import type { Person } from '../src/js/data-types.ts'
import { ChordlessDB } from '../src/js/db.ts'
import { getDefaultSpaceId, setDefaultSpaceId } from '../src/js/spaces/default-space.ts'
import { duplicatesOf, NEW_PERSON } from '../src/js/spaces/leaders.ts'
import {
  chosenMeId,
  dedupePeople,
  deletePerson,
  getSignedInUser,
  getSpacePeople,
  identifyMe,
  mergePersonInto,
  newPerson,
  personFor,
  personForMember,
  settleLeader,
} from '../src/js/spaces/people.ts'
import { createSpace, deleteSpace, updateSpace } from '../src/js/spaces/space.ts'
import { SpaceDB } from '../src/js/spaces/space-db.ts'
import { isUlid, ulid } from '../src/js/ulid.ts'
import { makeSetlist } from './builders.ts'
import { installFakeAuthWorker } from './fake-auth-worker.ts'
import { must } from './must.ts'

const { describe, it, beforeEach, afterEach } = window

const NOW = '2026-10-29T10:00:00.000Z'
const person = (over: Partial<Person> & { id: string; name: string }): Person => ({
  emails: [],
  modifiedDate: NOW,
  ...over,
})

describe('newPerson', () => {
  it('is named by the name, or by the address when it has none, and is nobody for neither', () => {
    const made = newPerson({ name: ' Nat ', email: 'NAT@example.com' }, NOW)
    expect(made).to.deep.equal({
      id: made?.id,
      name: 'Nat',
      emails: ['nat@example.com'],
      modifiedDate: NOW,
    })
    expect(isUlid(made?.id ?? '')).to.equal(true)
    expect(newPerson({ email: 'nat@example.com' })?.name).to.equal('nat@example.com')
    expect(newPerson({ name: 'Visiting Vic' })?.emails).to.deep.equal([])
    expect(newPerson({})).to.equal(null)
  })
})

describe('an address taken off a person', () => {
  it('can be given to someone else without making them the person it was taken from', () => {
    const ann = personFor([], { name: 'Ann', email: 'ann@example.com' }, NOW)?.person as Person
    // (Ann takes the address off her record, and it is later wanted for another person)
    const other = personFor(
      [{ ...ann, emails: [] }],
      { name: 'A Different Ann', email: 'ann@example.com' },
      NOW
    )
    expect(other?.person.name).to.equal('A Different Ann')
    expect(other?.person.id).to.not.equal(ann.id)
  })

  it('is no one’s id: two people made for one address at once are two people, which `dedupePeople` joins', () => {
    expect(newPerson({ email: 'twin@example.com' }, NOW)?.id).to.not.equal(
      newPerson({ email: 'twin@example.com' }, NOW)?.id
    )
  })
})

describe('duplicatesOf', () => {
  const early = ulid(Date.now() + 5_000_000)
  const late = ulid(Date.now() + 6_000_000)

  it('keeps the person made before ULIDs, else the first made, and joins the rest into them', () => {
    const legacy = person({
      id: '3f2a9c10-7b1e-4d55-9a6c-0e8f12345678',
      name: 'Ann',
      emails: ['ann@example.com'],
    })
    const one = person({ id: early, name: 'Ann S', emails: ['ANN@example.com'] })
    const two = person({ id: late, name: 'Ann S', emails: ['ann@example.com'] })
    expect(duplicatesOf([two, one, legacy])).to.deep.equal([
      { from: early, into: legacy.id },
      { from: late, into: legacy.id },
    ])
    expect(duplicatesOf([two, one])).to.deep.equal([{ from: late, into: early }])
    // (the same answer whatever order the people are in: that is how devices agree)
    expect(duplicatesOf([one, two])).to.deep.equal(duplicatesOf([two, one]))
  })

  it('joins people through others they share an address with', () => {
    const a = person({ id: 'a-person', name: 'A', emails: ['x@example.com'] })
    const b = person({ id: 'b-person', name: 'B', emails: ['x@example.com', 'y@example.com'] })
    const c = person({ id: 'c-person', name: 'C', emails: ['y@example.com'] })
    expect(duplicatesOf([c, b, a])).to.deep.equal([
      { from: 'b-person', into: 'a-person' },
      { from: 'c-person', into: 'a-person' },
    ])
  })

  it('leaves alone people with no address in common, people with none, and those merged or deleted', () => {
    const people = [
      person({ id: 'a', name: 'A', emails: ['a@example.com'] }),
      person({ id: 'b', name: 'B', emails: ['b@example.com'] }),
      person({ id: 'c', name: 'Same', emails: [] }),
      person({ id: 'd', name: 'Same', emails: [] }),
      person({ id: 'e', name: 'E', emails: ['a@example.com'], mergedInto: 'a' }),
      person({ id: 'f', name: 'F', emails: ['b@example.com'], deleted: true }),
    ]
    expect(duplicatesOf(people)).to.deep.equal([])
  })
})

describe('personForMember', () => {
  const ann = person({ id: 'ann', name: 'Ann Smith', emails: ['ann@example.com'] })

  it('is the one person for every address the team knows a member by, and gives them all', () => {
    const typed = person({
      id: 'bea',
      name: 'bea@hotmail.example',
      emails: ['bea@hotmail.example'],
    })
    const made = personForMember(
      [ann, typed],
      {
        email: 'bea@gmail.example',
        emails: ['bea@gmail.example', 'bea@hotmail.example'],
        name: 'Bea',
      },
      NOW
    )
    expect(made?.person.id).to.equal('bea')
    expect(made?.person.emails).to.deep.equal(['bea@hotmail.example', 'bea@gmail.example'])
    expect(made?.changed).to.have.length(1)
  })

  it('changes nothing for a person who has every address already, and makes one for a stranger', () => {
    const both = person({ id: 'bea', name: 'Bea', emails: ['b@x.example', 'bea@x.example'] })
    expect(
      personForMember([both], { email: 'bea@x.example', emails: ['bea@x.example', 'b@x.example'] })
        ?.changed
    ).to.deep.equal([])
    const stranger = personForMember(
      [ann],
      { email: 'cy@x.example', emails: ['cy@x.example', 'c@y.example'], name: 'Cy' },
      NOW
    )
    expect(stranger?.person.emails).to.deep.equal(['cy@x.example', 'c@y.example'])
    expect(personForMember([], { email: '' })).to.equal(null)
  })

  it('leaves an address another person has with them, never moved', () => {
    const typed = person({ id: 'bea', name: 'Bea', emails: ['bea@x.example'] })
    const made = personForMember(
      [ann, typed],
      { email: 'bea@x.example', emails: ['bea@x.example', 'ann@example.com'] },
      NOW
    )
    expect(made?.person.id).to.equal('bea')
    expect(made?.person.emails).to.deep.equal(['bea@x.example'])
    expect(made?.changed).to.deep.equal([])
  })
})

describe('personFor', () => {
  const ann = person({ id: 'ann', name: 'Ann Smith', emails: ['ann@example.com'] })
  const vic = person({ id: 'vic', name: 'Visiting Vic' })

  it('is nobody for no name and no email', () => {
    expect(personFor([ann], { name: ' ', email: '' })).to.equal(null)
  })

  it('finds the person by email, or by name, and changes nothing', () => {
    expect(personFor([ann], { email: 'ANN@example.com' })).to.deep.equal({
      person: ann,
      changed: [],
    })
    expect(personFor([ann], { name: 'ann smith' })?.person).to.equal(ann)
  })

  it('gives a person known only by name the email they are now found by', () => {
    const made = personFor([vic], { name: 'Visiting Vic', email: 'Vic@Example.com' }, NOW)
    expect(made?.person).to.deep.equal({ ...vic, emails: ['vic@example.com'] })
    expect(made?.changed).to.deep.equal([made?.person])
  })

  it('does not take another email for a person who has one: that is someone else', () => {
    const made = personFor([ann], { name: 'Ann Smith', email: 'ann@elsewhere.org' })
    expect(made?.person).to.equal(ann)
    expect(made?.changed).to.deep.equal([])
  })

  it('makes a person with an id of its own, and finds that person again by the address, in any case', () => {
    const one = personFor([], { name: 'New Nat', email: 'nat@example.com' }, NOW)
    expect(one?.person.name).to.equal('New Nat')
    expect(one?.person.emails).to.deep.equal(['nat@example.com'])
    expect(one?.changed).to.deep.equal([one?.person])
    const again = personFor([one?.person as Person], { name: 'Nat', email: 'NAT@example.com' }, NOW)
    expect(again?.person.id).to.equal(one?.person.id)
    expect(again?.changed).to.deep.equal([])
    expect(personFor([], { email: 'nat@example.com' })?.person.name).to.equal('nat@example.com')
  })
})

describe('the signed-in user and the space’s people', () => {
  let auth: ReturnType<typeof installFakeAuthWorker>
  let before: string | null
  let spaceId: string
  let db: ChordlessDB

  beforeEach(async () => {
    auth = installFakeAuthWorker()
    before = getDefaultSpaceId()
    const space = await createSpace(`People ${crypto.randomUUID().slice(0, 8)}`)
    spaceId = space.id
    setDefaultSpaceId(space.id)
    db = new ChordlessDB(spaceId)
    await db.init()
  })

  afterEach(async () => {
    auth.uninstall()
    db.db?.close()
    await deleteSpace(spaceId)
    setDefaultSpaceId(before)
  })

  const signIn = (user: { name: string | null; email: string | null }) => {
    auth.worker.stored = {
      blob: 'blob',
      metadata: {
        access_token: 'token',
        expires_at: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
        user: { picture: null, given_name: null, family_name: null, sub: '1', ...user },
      },
      updated_at: new Date().toISOString(),
    }
  }

  const withMembers = async (members: { email: string; name?: string }[]) => {
    const spaces = new SpaceDB()
    await spaces.init()
    await spaces.updateSpace(spaceId, { members })
    spaces.db?.close()
  }

  it('uses the church account identities without creating a separate person', async () => {
    await updateSpace(spaceId, { team: { id: 'team', churchId: 'church', role: 'writer' } })
    await db.savePeople([person({ id: 'account', name: 'Ann', emails: ['ann@example.com'] })])
    signIn({ name: 'Ann', email: 'ann@example.com' })
    expect((await getSpacePeople(db)).me?.id).to.equal('account')
    auth.worker.stored = undefined
    expect((await getSpacePeople(db)).me).to.equal(null)
    expect(await db.getAllPeople()).to.have.length(1)
  })

  it('joins two people made for one member before the devices synced, and the setlists the extra one led', async () => {
    const first = person({
      id: ulid(Date.now() + 7_000_000),
      name: 'Ben',
      emails: ['ben@example.com'],
    })
    const second = person({
      id: ulid(Date.now() + 8_000_000),
      name: 'Ben',
      emails: ['ben@example.com'],
    })
    await db.savePeople([second, first])
    await db.saveSetlist(makeSetlist({ id: 'led-by-second', leaderId: second.id }))
    expect(await dedupePeople(db)).to.equal(1)
    const stored = await db.getAllPeople()
    expect(stored.find(each => each.id === second.id)?.mergedInto).to.equal(first.id)
    expect(stored.find(each => each.id === first.id)?.mergedInto).to.equal(undefined)
    expect((await db.getSetlist('led-by-second'))?.leaderId).to.equal(first.id)
    expect(await dedupePeople(db), 'nothing left to join').to.equal(0)
  })

  it('does not make a second person for a member two devices both made, when it is asked for the people', async () => {
    await withMembers([{ email: 'ben@example.com', name: 'Ben' }])
    signIn({ name: 'Ann Singer', email: 'ann@example.com' })
    await db.savePeople([
      person({ id: ulid(Date.now() + 9_000_000), name: 'Ben', emails: ['ben@example.com'] }),
      person({ id: ulid(Date.now() + 9_100_000), name: 'Ben', emails: ['ben@example.com'] }),
    ])
    const { people } = await getSpacePeople(db)
    expect(people.filter(each => each.emails.includes('ben@example.com'))).to.have.length(1)
  })

  it('is nobody when not signed in, or signed in with no address', async () => {
    expect(await getSignedInUser()).to.equal(null)
    signIn({ name: 'Ann', email: null })
    expect(await getSignedInUser()).to.equal(null)
  })

  it('is the signed-in user by address, and by name if there is one', async () => {
    signIn({ name: 'Ann Singer', email: 'Ann@Example.com' })
    expect(await getSignedInUser()).to.deep.equal({ email: 'ann@example.com', name: 'Ann Singer' })
    signIn({ name: null, email: 'ann@example.com' })
    expect(await getSignedInUser()).to.deep.equal({
      email: 'ann@example.com',
      name: 'ann@example.com',
    })
  })

  it('has a person for each member of the space and for the signed-in user, stored, by name', async () => {
    await withMembers([{ email: 'ben@example.com', name: 'Ben' }, { email: 'cat@example.com' }])
    signIn({ name: 'Ann Singer', email: 'ann@example.com' })

    const { people, me } = await getSpacePeople(db)

    expect(me?.name).to.equal('Ann Singer')
    expect(me?.emails).to.deep.equal(['ann@example.com'])
    expect(people.map(each => each.name)).to.deep.equal(['Ann Singer', 'Ben', 'cat@example.com'])
    expect((await db.getAllPeople()).map(each => each.name).sort()).to.deep.equal([
      'Ann Singer',
      'Ben',
      'cat@example.com',
    ])
  })

  it('names the signed-in member by their Google name when only their address was known', async () => {
    // (an invite typed in by address: the members list has them with no name)
    await withMembers([{ email: 'ann@example.com' }])
    signIn({ name: 'Ann Singer', email: 'ann@example.com' })

    const { me, people } = await getSpacePeople(db)

    expect(me?.name).to.equal('Ann Singer')
    expect(people.map(each => each.name)).to.deep.equal(['Ann Singer'])
    expect((await db.getAllPeople()).map(each => each.name)).to.deep.equal(['Ann Singer'])
  })

  it('keeps a name someone gave the signed-in member, over their Google name', async () => {
    await db.savePeople([person({ id: 'ann', name: 'Annie', emails: ['ann@example.com'] })])
    await withMembers([{ email: 'ann@example.com' }])
    signIn({ name: 'Ann Singer', email: 'ann@example.com' })

    const { me } = await getSpacePeople(db)

    expect(me?.name).to.equal('Annie')
  })

  it('does not make them twice, or change the name someone has been given', async () => {
    await withMembers([{ email: 'ben@example.com', name: 'Ben' }])
    signIn({ name: 'Ann Singer', email: 'ann@example.com' })
    const first = await getSpacePeople(db)
    const ben = must(first.people.find(each => each.name === 'Ben'))
    await db.savePeople([{ ...ben, name: 'Benjamin' }])

    const again = await getSpacePeople(db)

    expect(again.people.map(each => each.name)).to.deep.equal(['Ann Singer', 'Benjamin'])
    expect(await db.getAllPeople()).to.have.length(2)
  })

  it('gives the signed-in user the person already led by their name', async () => {
    const [vic] = [person({ id: 'vic', name: 'Ann Singer' })]
    await db.savePeople([vic])
    signIn({ name: 'Ann Singer', email: 'ann@example.com' })

    const { me, people } = await getSpacePeople(db)

    expect(me?.id).to.equal('vic')
    expect(people).to.have.length(1)
    expect(me?.emails).to.deep.equal(['ann@example.com'])
  })

  it('leaves out people merged into others, and has just the members when nobody is signed in', async () => {
    await withMembers([{ email: 'ben@example.com', name: 'Ben' }])
    await db.savePeople([person({ id: 'gone', name: 'Old Ben', mergedInto: 'x' })])
    const { people, me } = await getSpacePeople(db)
    expect(me).to.equal(null)
    expect(people.map(each => each.name)).to.deep.equal(['Ben'])
  })

  describe('merging and deleting people', () => {
    const tom = person({ id: 'tom', name: 'Tom S.', emails: ['tom@home.org'] })
    const tomSmith = person({ id: 'tom-smith', name: 'Tom Smith', emails: ['tom@work.org'] })
    const earlier = person({ id: 'earlier', name: 'T. Smith', mergedInto: 'tom' })

    it('merges one person into another: the addresses, the setlists and earlier merges follow', async () => {
      await db.savePeople([tom, tomSmith, earlier])
      await db.saveSetlist(makeSetlist({ id: 'a', leaderId: 'tom' }))
      await db.saveSetlist(makeSetlist({ id: 'b', leaderId: 'earlier' }))
      await db.saveSetlist(makeSetlist({ id: 'c', leaderId: 'tom-smith' }))
      await db.saveSetlist(makeSetlist({ id: 'd' }))

      expect(await mergePersonInto(db, 'tom', 'tom-smith')).to.equal(true)

      const leaders = Object.fromEntries(
        (await db.getAllSetlists()).map(each => [each.id, each.leaderId])
      )
      expect(leaders).to.deep.equal({
        a: 'tom-smith',
        b: 'tom-smith',
        c: 'tom-smith',
        d: undefined,
      })
      expect(must(await db.getPerson('tom-smith')).emails).to.deep.equal([
        'tom@work.org',
        'tom@home.org',
      ])
      expect(must(await db.getPerson('tom')).mergedInto).to.equal('tom-smith')
      expect(must(await db.getPerson('earlier')).mergedInto).to.equal('tom-smith')
    })

    it('does not merge a person into themselves, or one who is not there', async () => {
      await db.savePeople([tom])
      expect(await mergePersonInto(db, 'tom', 'tom')).to.equal(false)
      expect(await mergePersonInto(db, 'tom', 'nobody')).to.equal(false)
    })

    it('deletes a person who leads nothing, who is then neither listed nor found', async () => {
      await db.savePeople([tom, tomSmith])
      await db.saveSetlist(makeSetlist({ id: 'a', leaderId: 'tom-smith' }))

      expect(await deletePerson(db, 'tom')).to.equal(true)

      expect(must(await db.getPerson('tom')).deleted).to.equal(true)
      expect((await getSpacePeople(db)).people.map(each => each.name)).to.deep.equal(['Tom Smith'])
      expect(await deletePerson(db, 'tom')).to.equal(false)
    })

    it('does not delete a person who leads a setlist, or one who is not there', async () => {
      await db.savePeople([tom])
      await db.saveSetlist(makeSetlist({ id: 'a', leaderId: 'tom' }))
      expect(await deletePerson(db, 'tom')).to.equal(false)
      expect(await deletePerson(db, 'nobody')).to.equal(false)
      expect(must(await db.getPerson('tom')).deleted).to.equal(undefined)
    })

    it('makes a deleted person again when they are a member of the space', async () => {
      await withMembers([{ email: 'ben@example.com', name: 'Ben' }])
      const first = await getSpacePeople(db)
      const ben = must(first.people.find(each => each.name === 'Ben'))
      expect(await deletePerson(db, ben.id)).to.equal(true)

      const again = await getSpacePeople(db)

      expect(again.people.map(each => each.name)).to.deep.equal(['Ben'])
    })
  })

  describe('which person is the one using the app', () => {
    const key = () => `chordless:me:${spaceId}`
    afterEach(() => localStorage.removeItem(key()))
    const ann = person({ id: 'ann', name: 'Ann Singer', emails: ['ann@work.org'] })

    it('is made for the signed-in account when nobody has its address or name', async () => {
      await db.savePeople([person({ id: 'ben', name: 'Ben', emails: ['ben@example.com'] })])
      signIn({ name: 'Cat Jones', email: 'cat@example.com' })

      const { me, askWho, people } = await getSpacePeople(db)

      expect(me?.name).to.equal('Cat Jones')
      expect(me?.emails).to.deep.equal(['cat@example.com'])
      expect(askWho).to.equal(false)
      expect(people).to.have.length(2)
    })

    it('is asked, and no other person made, when a person of that name has other addresses', async () => {
      await db.savePeople([ann])
      signIn({ name: 'Ann Singer', email: 'ann@home.org' })

      const { me, askWho, people } = await getSpacePeople(db)

      expect(me).to.equal(null)
      expect(askWho).to.equal(true)
      expect(people).to.have.length(1)
    })

    it('is the person chosen, who gains the address, and is found by it from then on', async () => {
      await db.savePeople([ann])
      signIn({ name: 'Ann Singer', email: 'ann@home.org' })

      await identifyMe(db, 'ann')

      expect(chosenMeId(spaceId)).to.equal('ann')
      expect((await must(await db.getPerson('ann'))).emails).to.deep.equal([
        'ann@work.org',
        'ann@home.org',
      ])
      const { me, askWho } = await getSpacePeople(db)
      expect(me?.id).to.equal('ann')
      expect(askWho).to.equal(false)
      localStorage.removeItem(key())
      expect((await getSpacePeople(db)).me?.id).to.equal('ann')
    })

    it('is the person chosen even when a later sign-in is with another address', async () => {
      await db.savePeople([ann])
      localStorage.setItem(key(), 'ann')
      signIn({ name: 'Somebody Else', email: 'else@example.com' })

      const { me } = await getSpacePeople(db)

      expect(me?.id).to.equal('ann')
      expect(must(await db.getPerson('ann')).emails).to.include('else@example.com')
    })

    it('is the person a chosen one was merged into', async () => {
      await db.savePeople([
        { ...ann, mergedInto: 'ann2' },
        person({ id: 'ann2', name: 'Ann S', emails: ['ann@home.org'] }),
      ])
      localStorage.setItem(key(), 'ann')
      signIn({ name: 'Ann S', email: 'ann@home.org' })

      expect((await getSpacePeople(db)).me?.id).to.equal('ann2')
    })

    it('is made from the account when none of the people is them', async () => {
      await db.savePeople([ann])
      signIn({ name: 'Ann Singer', email: 'ann@home.org' })

      await identifyMe(db, NEW_PERSON)

      const { me, people } = await getSpacePeople(db)
      expect(me?.emails).to.deep.equal(['ann@home.org'])
      expect(me?.id).to.not.equal('ann')
      expect(people).to.have.length(2)
    })

    it('is nobody to choose when nobody is signed in', async () => {
      await identifyMe(db, NEW_PERSON)
      expect(await db.getAllPeople()).to.deep.equal([])
      await identifyMe(db, 'nobody')
      expect(await db.getAllPeople()).to.deep.equal([])
    })

    it('is worked out from the account when the device cannot keep it', async () => {
      const getItem = Storage.prototype.getItem
      const setItem = Storage.prototype.setItem
      // (only the place that is kept: the rest of the app reads storage too)
      Storage.prototype.getItem = function (name: string) {
        if (name.startsWith('chordless:me:')) throw new Error('blocked')
        return getItem.call(this, name)
      }
      Storage.prototype.setItem = function (name: string, value: string) {
        if (name.startsWith('chordless:me:')) throw new Error('blocked')
        return setItem.call(this, name, value)
      }
      try {
        await db.savePeople([ann])
        signIn({ name: 'Ann Singer', email: 'ann@work.org' })
        await identifyMe(db, 'ann')
        expect(chosenMeId(spaceId)).to.equal(null)
        expect((await getSpacePeople(db)).me?.id).to.equal('ann')
      } finally {
        Storage.prototype.getItem = getItem
        Storage.prototype.setItem = setItem
      }
    })
  })

  it('has no person for a member with no address and no name', async () => {
    await withMembers([{ email: '' }, { email: 'ben@example.com', name: 'Ben' }])
    const { people } = await getSpacePeople(db)
    expect(people.map(each => each.name)).to.deep.equal(['Ben'])
  })

  it('has none, with no members and nobody signed in', async () => {
    const { people, me } = await getSpacePeople(db)
    expect(me).to.equal(null)
    expect(people).to.deep.equal([])
  })

  describe('settleLeader', () => {
    it('leaves the details as they are when no new leader was typed', async () => {
      expect(await settleLeader(db, { leaderId: 'p1', newLeader: '  ' })).to.deep.equal({
        leaderId: 'p1',
      })
      expect(await settleLeader(db, { leaderId: '' })).to.deep.equal({ leaderId: '' })
      expect(await db.getAllPeople()).to.deep.equal([])
    })

    it('makes and stores the person typed in, once however often it is typed', async () => {
      const one = await settleLeader(db, { leaderId: '', newLeader: 'Visiting Vic' })
      const two = await settleLeader(db, { leaderId: '', newLeader: 'visiting  vic' })
      expect(one.leaderId).to.be.ok
      expect(two.leaderId).to.equal(one.leaderId)
      expect(await db.getAllPeople()).to.have.length(1)
    })
  })
})
