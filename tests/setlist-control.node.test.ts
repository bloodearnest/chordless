import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { Person, Setlist, SetlistEntry } from '../src/js/data-types.ts'
import {
  changeIsFor,
  controlsSetlist,
  isSomeoneElses,
  leadsSetlist,
} from '../src/js/setlist/setlist-control.ts'
import { mayChangeSetlist } from '../src/js/spaces/team-roles.ts'
import { setlistContent, setlistContentHash, withLocalSongs } from '../src/js/sync/setlist-hash.ts'

const NOW = '2026-11-14T10:00:00.000Z'
const ann: Person = { id: 'ann', name: 'Ann', emails: ['ann@example.com'], modifiedDate: NOW }
const bob: Person = { id: 'bob', name: 'Bob', emails: ['bob@example.com'], modifiedDate: NOW }
const people = [ann, bob]
const setlist = (over: Partial<Setlist> = {}) => ({
  id: 's1',
  leaderId: 'bob',
  createdBy: 'ann@example.com',
  ...over,
})
const team = (role: 'owner' | 'admin' | 'writer' | 'reader') =>
  ({ team: { role } }) as Parameters<typeof controlsSetlist>[1]
const me = { email: 'ann@example.com', chosenPersonId: null }

describe('who a change is for', () => {
  const church = (role: 'writer' | 'reader', more = {}) =>
    ({ team: { role, churchId: 'c', followed: true }, ...more }) as Parameters<
      typeof changeIsFor
    >[1]
  it('is everyone’s in one’s own space and in a setlist one leads, asked about in another’s, and one’s own without the say', () => {
    assert.equal(changeIsFor(setlist(), {}, people, me), 'everyone')
    assert.equal(
      changeIsFor(setlist({ leaderId: 'ann' }), church('writer'), people, me),
      'everyone'
    )
    assert.equal(changeIsFor(setlist(), church('writer'), people, me), 'ask')
    assert.equal(changeIsFor(setlist(), church('reader'), people, me), 'me')
    // (nothing changed in a space that does not sync back would reach anyone)
    assert.equal(changeIsFor(setlist({ leaderId: 'ann' }), church('writer', { readOnly: true }), people, me), 'me') // biome-ignore format: one line
  })
})

describe('mayChangeSetlist', () => {
  it('is for everyone in a personal space, and admins and owners in a team', () => {
    assert.equal(mayChangeSetlist(null, false), true)
    assert.equal(mayChangeSetlist('owner', false), true)
    assert.equal(mayChangeSetlist('admin', false), true)
  })
  it('is a worship leader’s for what they lead or made, and a team member’s for nothing', () => {
    assert.equal(mayChangeSetlist('writer', false), false)
    assert.equal(mayChangeSetlist('writer', true), true)
    assert.equal(mayChangeSetlist('writer', false, true), true)
    assert.equal(mayChangeSetlist('reader', true), false)
    assert.equal(mayChangeSetlist('reader', false, true), false)
  })
})

describe('leadsSetlist', () => {
  it('knows the leader by address or by the person chosen', () => {
    assert.equal(leadsSetlist({ leaderId: 'ann' }, people, me), true)
    assert.equal(leadsSetlist({ leaderId: 'bob' }, people, me), false)
    assert.equal(
      leadsSetlist({ leaderId: 'bob' }, people, { email: null, chosenPersonId: 'bob' }),
      true
    )
    // (someone else was chosen, or someone who is not among the people any more)
    for (const chosenPersonId of ['ann', 'gone'])
      assert.equal(
        leadsSetlist({ leaderId: 'bob' }, people, { email: null, chosenPersonId }),
        false
      )
    assert.equal(leadsSetlist({ leaderId: undefined }, people, me), false)
    assert.equal(
      leadsSetlist({ leaderId: 'ann' }, people, { email: null, chosenPersonId: null }),
      false
    )
  })
})

describe('controlsSetlist', () => {
  it('is, in a church’s team, an admin’s, its leader’s, and the worship leaders’ who are on the team', () => {
    const church = (role: 'writer' | 'admin' | 'reader', followed?: boolean) => ({
      team: {
        id: 'team',
        churchId: 'church',
        role,
        ...(followed === undefined ? {} : { followed }),
      },
    })
    assert.equal(controlsSetlist(setlist(), church('writer', true), people, me), true)
    assert.equal(controlsSetlist(setlist(), church('writer', false), people, me), false)
    assert.equal(
      controlsSetlist(setlist({ leaderId: 'ann' }), church('writer', false), people, me),
      true
    )
    assert.equal(controlsSetlist(setlist(), church('admin', false), people, me), true)
    assert.equal(controlsSetlist(setlist(), church('reader', true), people, me), false)
    // (a device from before it was kept who is on the team)
    assert.equal(controlsSetlist(setlist(), church('writer'), people, me), true)
    assert.equal(controlsSetlist(setlist(), church('admin'), people, me), true)
    assert.equal(controlsSetlist(setlist(), church('reader'), people, me), false)
  })
  it('is always yours in a personal space', () => {
    assert.equal(controlsSetlist(setlist(), undefined, people, me), true)
    assert.equal(controlsSetlist(setlist(), {} as never, people, me), true)
  })
  it('follows the role in a team', () => {
    assert.equal(controlsSetlist(setlist(), team('admin'), people, me), true)
    assert.equal(controlsSetlist(setlist(), team('writer'), people, me), false)
    assert.equal(controlsSetlist(setlist({ leaderId: 'ann' }), team('writer'), people, me), true)
    assert.equal(controlsSetlist(setlist({ leaderId: 'ann' }), team('reader'), people, me), false)
  })
  it('falls back to the creator when the leader cannot be found, and only then', () => {
    assert.equal(
      controlsSetlist(setlist({ leaderId: undefined }), team('writer'), people, me),
      true
    )
    assert.equal(controlsSetlist(setlist({ leaderId: 'gone' }), team('writer'), people, me), true)
    assert.equal(
      controlsSetlist(setlist({ leaderId: undefined }), team('writer'), people, {
        email: 'cat@example.com',
        chosenPersonId: null,
      }),
      false
    )
    assert.equal(
      controlsSetlist(setlist({ leaderId: undefined }), team('reader'), people, me),
      false
    )
  })
})

describe('isSomeoneElses', () => {
  it('is a team’s setlist that another person leads, or made if nobody can be found to lead it', () => {
    assert.equal(isSomeoneElses(setlist(), team('writer'), people, me), true)
    assert.equal(isSomeoneElses(setlist(), team('admin'), people, me), true)
    assert.equal(isSomeoneElses(setlist({ leaderId: 'ann' }), team('writer'), people, me), false)
    assert.equal(isSomeoneElses(setlist({ leaderId: 'gone' }), team('writer'), people, me), false)
    assert.equal(
      isSomeoneElses(
        setlist({ leaderId: undefined, createdBy: 'bob@example.com' }),
        team('writer'),
        people,
        me
      ),
      true
    )
    // (not signed in: nothing says that they made it)
    assert.equal(
      isSomeoneElses(setlist({ leaderId: undefined }), team('writer'), people, {
        email: null,
        chosenPersonId: null,
      }),
      true
    )
  })
  it('is never one of your own space', () => {
    assert.equal(isSomeoneElses(setlist(), undefined, people, me), false)
    assert.equal(isSomeoneElses(setlist(), {} as never, people, me), false)
  })
})

describe('songs added for this device alone', () => {
  const entry = (songId: string, local = false): SetlistEntry =>
    ({
      order: 0,
      songId,
      songUuid: songId,
      key: 'G',
      tempo: 100,
      notes: '',
      ...(local ? { local: true } : {}),
    }) as SetlistEntry
  const full = (songs: SetlistEntry[]) =>
    ({
      id: 's1',
      title: 'x',
      songs: songs.map((each, order) => ({ ...each, order })),
    }) as unknown as Setlist

  it('are not in what is stored in Drive, and do not change its hash', () => {
    const shared = full([entry('a'), entry('b')])
    const mine = full([entry('a'), entry('x', true), entry('b')])
    assert.deepEqual(
      setlistContent(mine).songs.map(each => [each.songId, each.order]),
      [
        ['a', 0],
        ['b', 1],
      ]
    )
    assert.equal(setlistContentHash(mine), setlistContentHash(shared))
  })

  it('keep D1 bookkeeping out of Drive content and its hash', () => {
    const shared = full([entry('a')])
    const synced = {
      ...shared,
      version: 2,
      spaceDataBody: { future: true },
      songs: shared.songs.map(song => ({ ...song, spaceDataExtra: { future: true } })),
    }
    assert.deepEqual(setlistContent(synced), shared)
    assert.equal(setlistContentHash(synced), setlistContentHash(shared))
    assert.deepEqual(synced.songs[0].spaceDataExtra, { future: true })
  })

  it('are put back after the song they followed, or last', () => {
    const local = full([entry('a'), entry('x', true), entry('b'), entry('y', true)]).songs
    const merged = withLocalSongs(full([entry('a'), entry('c'), entry('b')]).songs, local)
    assert.deepEqual(
      merged.map(each => each.songId),
      ['a', 'x', 'c', 'b', 'y']
    )
    assert.deepEqual(
      merged.map(each => each.order),
      [0, 1, 2, 3, 4]
    )
    const without = withLocalSongs(full([entry('c')]).songs, local)
    assert.deepEqual(
      without.map(each => each.songId),
      ['c', 'x', 'y']
    )
  })

  it('are put back last when nothing is before them', () => {
    const local = full([entry('x', true), entry('a')]).songs
    const merged = withLocalSongs(full([entry('a')]).songs, local)
    assert.deepEqual(
      merged.map(each => each.songId),
      ['a', 'x']
    )
  })

  it('give way to the same song when the leader adds it too, and change nothing when there are none', () => {
    const remote = full([entry('a'), entry('x')]).songs
    const merged = withLocalSongs(remote, full([entry('a'), entry('x', true)]).songs)
    assert.deepEqual(
      merged.map(each => each.songId),
      ['a', 'x']
    )
    assert.equal(withLocalSongs(remote, undefined), remote)
    assert.equal(withLocalSongs(remote, full([entry('a')]).songs), remote)
  })
})
