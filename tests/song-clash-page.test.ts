import { expect } from '@open-wc/testing'
import type { SongRecord, Space } from '../src/js/data-types.ts'
import { libraryRoot, libraryRootOf } from '../src/js/library/library-root.ts'
import type { SongClashView } from '../src/js/sync/library-song-sync.ts'
import { clashPageData, libraryNameOf } from '../src/js/sync/song-clash-page.ts'
import type { SpaceSong } from '../src/js/sync/space-data-types.ts'
import { makeSong } from './builders.ts'

const { describe, it } = window

const space = (overrides: Partial<Space> = {}): Space => ({
  id: 'sp1',
  name: 'Mine',
  createdDate: '2026-01-01T00:00:00.000Z',
  modifiedDate: '2026-01-01T00:00:00.000Z',
  ...overrides,
})
const church = (role: 'admin' | 'writer' | 'reader', churchName?: string) =>
  space({
    team: { id: 'team-1', role, churchId: 'church-1', ...(churchName ? { churchName } : {}) },
  })
const personal = space({ server: { libraryId: 'lib 1', movedAt: '2026-01-01T00:00:00.000Z' } })

describe('where the songs of a space are, for the page that chooses between versions', () => {
  it('is a Personal space’s own library, or a church team’s, and nothing for a space not on the server', () => {
    expect(libraryRootOf(personal)?.name).to.equal('/api/v2/libraries/lib%201/songs')
    expect(libraryRootOf(church('writer'))?.name).to.equal('/api/v2/teams/team-1/library/songs')
    expect(libraryRootOf(space())).to.equal(null)
    expect(libraryRoot.team('a b').name).to.equal('/api/v2/teams/a%20b/library/songs')
  })

  it('names the other version by where it is: your library, or the church’s, by its name when it is known', () => {
    expect(libraryNameOf(personal)).to.equal('your library')
    expect(libraryNameOf(church('writer', 'Grace Church'))).to.equal("Grace Church's library")
    expect(libraryNameOf(church('writer'))).to.equal("your church's library")
  })
})

describe('what the page shows of a song that clashes', () => {
  const view = (): SongClashView => ({
    song: {
      ...makeSong({
        uuid: 's1',
        title: 'Song',
        key: 'D',
        versionLabel: 'Original',
        importSource: 'songselect',
      }),
      libraryClash: { kind: 'details', version: 3, found: '2026-12-11T10:00:00.000Z' },
    } as SongRecord,
    deviceChart: '{title: Song}\n[D]Mine',
    library: {
      song: { songUuid: 's1', title: 'Song', key: 'A', versionLabel: 'Original', isDefault: true, importSource: 'manual', version: 7 } as SpaceSong, // biome-ignore format: one line
      chart: '{title: Song}\n[A]Theirs',
    },
  })

  it('has this device’s chart and details and the library’s, the kind, and the version the choice is over', () => {
    const data = clashPageData(view(), personal)
    expect(data.uuid).to.equal('s1')
    expect(data.kind).to.equal('details')
    expect(data.library).to.equal('your library')
    expect(data.shownVersion, 'the library’s own version, not the one found').to.equal(7)
    expect(data.device).to.deep.include({
      chart: '{title: Song}\n[D]Mine',
      key: 'D',
      origin: 'songselect',
    })
    expect(data.other).to.deep.include({
      chart: '{title: Song}\n[A]Theirs',
      key: 'A',
      origin: 'manual',
    })
  })

  it('has no origin for a song that came from nowhere known, on either side', () => {
    const none = view()
    const { importSource: _device, ...song } = none.song
    const { importSource: _library, ...librarySong } = none.library.song
    const data = clashPageData({ ...none, song, library: { ...none.library, song: librarySong } } as SongClashView, personal) // biome-ignore format: one line
    expect(data.device.origin).to.equal(null)
    expect(data.other.origin).to.equal(null)
  })

  it('lets everyone but a reader of a church’s library send this device’s version', () => {
    expect(clashPageData(view(), personal).canSend).to.equal(true)
    expect(clashPageData(view(), church('admin')).canSend).to.equal(true)
    expect(clashPageData(view(), church('writer')).canSend).to.equal(true)
    expect(clashPageData(view(), church('reader')).canSend).to.equal(false)
  })
})
