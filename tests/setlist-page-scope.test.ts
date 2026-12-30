/**
 * Someone who may change a setlist that another person leads is asked who the change is for before they do (docs/PERSONAL_LAYER.md,
 * "Who controls a setlist"): on moving, changing, adding or removing a song, and editing the setlist's details. Not on turning on edit mode.
 */
import { expect } from '@open-wc/testing'
import { type AppHeader, EditModeToggleEvent } from '../src/components/app-header.ts'
import type { AppModal } from '../src/components/app-modal.ts'
import type { EditScopeDialog } from '../src/components/edit-scope-dialog.ts'
import type { KeySelector } from '../src/components/key-selector.ts'
import type { SetlistInfoDialog } from '../src/components/setlist-info-dialog.ts'
import type { SongBar } from '../src/components/song-bar.ts'
import type { SongStructureDialog } from '../src/components/song-structure-dialog.ts'
import type { Person, Setlist, SongWithContent, Space, TeamLink } from '../src/js/data-types.ts'
import { must, useSetlistPage } from './setlist-page-harness.ts'
import { waitUntil } from './test-helpers.ts'

const { describe, it } = window

describe('the setlist page: a setlist someone else leads', () => {
  const rig = useSetlistPage()
  const { $ } = rig
  const header = () => must($<AppHeader>('#app-header'))
  const dialog = () => must($<EditScopeDialog>('#edit-scope-dialog'))
  const asking = () => Boolean(dialog()._modal.value?.open)
  const toggle = () => header().dispatchEvent(new EditModeToggleEvent())

  /** The page on a setlist Ruth leads, used by Ann, who is a worship leader on the team unless `team` says otherwise */
  async function open(overrides: Partial<Setlist> = {}, team: Partial<TeamLink> = {}) {
    const setlist = await rig.open(3, { leaderId: 'ruth', ...overrides })
    const people = [
      { id: 'ruth', name: 'Ruth', emails: [], modifiedDate: '' },
      { id: 'ann', name: 'Ann', emails: ['ann@example.com'], modifiedDate: '' },
    ] as Person[]
    await rig.db.savePeople(people)
    rig.page._space = async () =>
      ({
        id: rig.db.spaceId,
        name: 'Sunday',
        createdDate: '',
        modifiedDate: '',
        team: { id: 'team', churchId: 'church', role: 'writer', followed: true, ...team },
      }) as Space
    rig.page.access._me = async () => ({ email: 'ann@example.com', chosenPersonId: null })
    await rig.page.access.settle(setlist)
    return setlist
  }
  const answer = async (id: 'scope-me' | 'scope-everyone') => {
    await waitUntil(asking, 'the question')
    must(dialog().shadowRoot?.querySelector<HTMLButtonElement>(`#${id}`)).click()
    await waitUntil(() => !asking(), 'the question to close')
  }
  const songsOf = async (id: string) => must(await rig.db.getSetlist(id)).songs
  const delta = (): SongWithContent =>
    ({ ...rig.songs[3], metadata: { key: 'D' }, parsed: { metadata: { key: 'D' } } }) as never

  const closeQuestion = async () => {
    await waitUntil(asking, 'the question')
    dialog()._modal.value?.close()
    await waitUntil(() => !asking(), 'the question to close')
  }

  it('turns on edit mode with nothing asked, and offers what the leader has', async () => {
    await open()
    toggle()
    expect(rig.page.overview.editMode, 'at once').to.equal(true)
    expect(rig.page.overview.create(rig.page.songs).controls).to.equal(true)
    toggle()

    await rig.view(0)
    toggle()
    expect(document.body.classList.contains('edit-mode'), 'at once').to.equal(true)
    expect(asking()).to.equal(false)
    expect(must($<KeySelector>('#key-selector')).editMode).to.equal(true)
    await waitUntil(() => must($<SongBar>('#song-bar')).leader, 'the bar to offer the structure')
    // What is one's own is changed without a question
    rig.page.instrument.capoEnabled = true
    await rig.page.handleCapoChange(2)
    expect(rig.page.songs[0].currentCapo).to.equal(2)
    expect(asking()).to.equal(false)
    toggle()
  })

  it('names the leader when a song is moved, and changes the setlist once told to, without asking again', async () => {
    const setlist = await open()
    const first = rig.songs[0].id
    let moving = rig.page.moveSong(0, 2)
    await waitUntil(asking, 'the question')
    expect(dialog()._question).to.deep.equal({ leader: 'Ruth', sharedOnly: true })
    await closeQuestion()
    await moving
    expect((await songsOf(setlist.id))[0].songId, 'nothing moves if it is closed').to.equal(first)

    moving = rig.page.moveSong(0, 2)
    await answer('scope-everyone')
    await moving
    expect((await songsOf(setlist.id))[2].songId).to.equal(first)

    await rig.page.changeSongKeyInSetlist(0, 'F')
    expect((await songsOf(setlist.id))[0].key, 'not asked again').to.equal('F')
    // (a sync that brings a new version does not ask again either)
    await rig.page.access.settle(must(rig.page.currentSetlist))
    expect(rig.page.access.isFor).to.equal('everyone')
  })

  /** Each change that everyone would have, and what of the setlist it changes */
  const changes: [string, () => Promise<unknown>][] = [
    ['its key, in the overview', () => rig.page.changeSongKeyInSetlist(0, 'F')],
    ['its key, on the song', () => rig.page.handleKeyChange('F')],
    ['its tempo', () => rig.page.handleBPMChange(133)],
    ['its structure', () => rig.page.chooseSongStructure(0)],
    [
      'taking it out',
      () => rig.page.showDeleteSongConfirmation(0, rig.page.songs[0]) as Promise<unknown>,
    ],
  ]
  for (const [what, change] of changes)
    it(`asks before a change to a song that everyone would have: ${what}`, async () => {
      const setlist = await open()
      rig.page.showSong(0, true)
      must($<SongStructureDialog>('#song-structure-dialog')).choose = async () => ({
        from: 'chart',
        edited: true,
        steps: [],
      })
      must($<AppModal>('#delete-song-modal')).ask = async () => true
      const before = await songsOf(setlist.id)

      let changing = change()
      await closeQuestion()
      await changing
      expect(await songsOf(setlist.id)).to.deep.equal(before)
      expect(rig.page.songs[0].currentKey, 'nor is it shown changed').to.equal(before[0].key)

      changing = change()
      await answer('scope-everyone')
      await changing
      expect(await songsOf(setlist.id)).to.not.deep.equal(before)
    })

  it('changes the song that was meant, wherever a sync has put it while the question was open', async () => {
    const setlist = await open()
    const [first] = rig.songs
    const changing = rig.page.changeSongKeyInSetlist(0, 'F')
    await waitUntil(asking, 'the question')
    await rig.db.updateSetlist(setlist.id, stored => {
      stored.songs.push(...stored.songs.splice(0, 1))
    })
    await rig.page.applyChangedSetlist()
    await answer('scope-everyone')
    await changing
    const songs = await songsOf(setlist.id)
    expect(songs.filter(song => song.key === 'F').map(song => song.songId)).to.deep.equal([
      first.id,
    ])
  })

  it('puts back only what is one’s own when a song is reset “just for me”, and nothing if the question is closed', async () => {
    const setlist = await open()
    rig.page.showSong(0, true)
    rig.page.instrument.capoEnabled = true
    await rig.page.handleCapoChange(2)
    await rig.db.updateSetlist(setlist.id, stored => {
      stored.songs[0].key = 'F'
    })
    await rig.page.applyChangedSetlist()

    let resetting = rig.page.resetCurrentSong()
    await closeQuestion()
    await resetting
    expect(rig.page.songs[0].currentCapo).to.equal(2)

    resetting = rig.page.resetCurrentSong()
    await answer('scope-me')
    await resetting
    expect(rig.page.songs[0].currentCapo).to.equal(0)
    expect((await songsOf(setlist.id))[0].key).to.equal('F')

    resetting = rig.page.resetCurrentSong()
    await answer('scope-everyone')
    await resetting
    expect((await songsOf(setlist.id))[0].key).to.equal(rig.page.songs[0].originalKey)
  })

  it('does not ask about a song they added for themselves, nor about an annotation for everyone', async () => {
    const setlist = await open()
    await rig.addedForOneself(1)
    rig.page.showSong(1, true)
    await rig.page.handleKeyChange('F')
    expect((await songsOf(setlist.id))[1].key).to.equal('F')
    await rig.page.resetCurrentSong()
    expect((await songsOf(setlist.id))[1].key).to.equal(rig.page.songs[1].originalKey)
    expect(await rig.page.access.mayShare()).to.equal(true)
    await rig.page.setAnnotations(0, [
      { id: 'a', anchor: { kind: 'song' }, body: { kind: 'text', text: 'Slowly' } } as never,
    ])
    expect((await songsOf(setlist.id))[0].annotations?.length).to.equal(1)
    expect(asking()).to.equal(false)
  })

  it('asks before a song is added, which is then for whoever they said', async () => {
    const setlist = await open()
    let opened = 0
    must(rig.page._addSongModal).open = async () => {
      opened++
    }
    let adding = rig.page.addSong()
    await waitUntil(asking, 'the question')
    dialog()._modal.value?.close()
    await adding
    expect(opened).to.equal(0)

    adding = rig.page.addSong()
    await answer('scope-me')
    await adding
    expect(opened).to.equal(1)
    await rig.page.addSongToSetlist(delta())
    expect(must((await songsOf(setlist.id)).at(-1)).local).to.equal(true)
  })

  it('asks before the setlist’s details are edited, which are everyone’s', async () => {
    await open()
    await rig.page.details.show()
    const info = must($<SetlistInfoDialog>('#setlist-info-dialog'))
    expect(info.readonly).to.equal(false)
    const pencil = () =>
      must(info.shadowRoot?.querySelector<HTMLButtonElement>('.edit-button')).click()
    pencil()
    await waitUntil(asking, 'the question')
    expect(dialog()._question.sharedOnly).to.equal(true)
    dialog()._modal.value?.close()
    await waitUntil(() => !asking(), 'the question to close')
    expect(info._editing).to.equal(false)
    pencil()
    await answer('scope-everyone')
    await waitUntil(() => info._editing, 'the form')
    info.close()
  })

  it('asks an admin too, but not the leader, nor someone who can only change it for themselves', async () => {
    await open({}, { role: 'admin', followed: false })
    expect(rig.page.access.isFor).to.equal('ask')
    await open({ leaderId: 'ann' }, { followed: false })
    expect(rig.page.access.isFor).to.equal('everyone')
    expect(await rig.page.access.ask()).to.equal('everyone')
    for (const team of [{ role: 'reader' }, { followed: false }] as const) {
      await open({}, team)
      expect(rig.page.access.isFor).to.equal('me')
      expect(await rig.page.access.ask()).to.equal('me')
    }
  })

  it('marks the controls of a team’s song that would change it for everyone, and none where they cannot, or it is their own', async () => {
    const access = () => rig.page.access
    const song = () => rig.page.songs[0]
    await open()
    expect(access().changesForEveryone(song()), 'someone else’s, asked about').to.equal(true)
    const own = { ...song(), _setlistEntry: { ...song()._setlistEntry, local: true as const } }
    expect(access().changesForEveryone(own), 'added for oneself').to.equal(false)
    await open({}, { role: 'reader' })
    expect([access().isTeams, access().changesForEveryone(song())]).to.deep.equal([true, false])
  })

  it('has no answer if the page was left meanwhile', async () => {
    await open()
    const asked = rig.page.access.ask()
    await waitUntil(asking, 'the question')
    rig.page.dispose()
    must(dialog().shadowRoot?.querySelector<HTMLButtonElement>('#scope-everyone')).click()
    expect(await asked).to.equal(undefined)
  })
})
