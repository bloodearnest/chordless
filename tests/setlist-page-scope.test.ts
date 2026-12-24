/**
 * Someone who may change a setlist that another person leads is asked who the change is for before they do (docs/PERSONAL_LAYER.md,
 * "Who controls a setlist"): on turning on edit mode, adding a song, and editing the setlist's details.
 */
import { expect } from '@open-wc/testing'
import { type AppHeader, EditModeToggleEvent } from '../src/components/app-header.ts'
import type { EditScopeDialog } from '../src/components/edit-scope-dialog.ts'
import type { KeySelector } from '../src/components/key-selector.ts'
import type { SetlistInfoDialog } from '../src/components/setlist-info-dialog.ts'
import type { SongBar } from '../src/components/song-bar.ts'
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
    rig.page._me = async () => ({ email: 'ann@example.com', chosenPersonId: null })
    await rig.page._settleControls(setlist)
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

  it('names the leader, and changes the setlist for everyone once told to, without asking again', async () => {
    const setlist = await open()
    await rig.page.moveSong(0, 2)
    expect((await songsOf(setlist.id))[0].songId, 'nothing moves unasked').to.equal(rig.songs[0].id)

    toggle()
    await waitUntil(asking, 'the question')
    expect(dialog()._question.leader).to.equal('Ruth')
    expect(rig.page.overview.editMode).to.equal(false)
    await answer('scope-everyone')
    await waitUntil(() => rig.page.overview.editMode, 'edit mode')
    expect(rig.page.overview.component?.controls).to.equal(true)
    await rig.page.moveSong(0, 2)
    expect((await songsOf(setlist.id))[2].songId).to.equal(rig.songs[0].id)

    toggle()
    toggle()
    expect(rig.page.overview.editMode, 'at once').to.equal(true)
    // (a sync that brings a new version does not ask again either)
    await rig.page._settleControls(must(rig.page.currentSetlist))
    expect(rig.page._controls).to.equal(true)
    rig.page.overview.setEditMode(false)
  })

  it('keeps edit mode to yourself with “just for me”, and asks the next time', async () => {
    const setlist = await open()
    rig.page.showSong(0, true)
    toggle()
    await answer('scope-me')
    await waitUntil(() => document.body.classList.contains('edit-mode'), 'edit mode')
    expect(must($<KeySelector>('#key-selector')).editMode).to.equal(false)
    expect(must($<SongBar>('#song-bar')).leader).to.equal(false)
    await rig.page.handleKeyChange('A')
    expect((await songsOf(setlist.id))[0].key).to.equal('G')
    toggle()
    expect(asking()).to.equal(false)

    toggle()
    await answer('scope-everyone')
    await waitUntil(() => must($<KeySelector>('#key-selector')).editMode, 'the key to be theirs')
    expect(must($<SongBar>('#song-bar')).leader).to.equal(true)
    toggle()
  })

  it('stays out of edit mode when the question is closed', async () => {
    await open()
    toggle()
    await waitUntil(asking, 'the question')
    dialog()._modal.value?.close()
    await waitUntil(() => !asking(), 'the question to close')
    await rig.flush()
    expect(rig.page.overview.editMode).to.equal(false)
    expect(rig.page._controls).to.equal(false)
  })

  it('asks before a song is added, which is then for whoever they said', async () => {
    const setlist = await open()
    let opened = 0
    rig.page._addSongModal.open = async () => {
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
    await rig.page.showSetlistInfo()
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
    expect(rig.page._mustAsk).to.equal(true)
    await open({ leaderId: 'ann' }, { followed: false })
    expect(rig.page._controls).to.equal(true)
    expect(await rig.page.askScope()).to.equal('everyone')
    for (const team of [{ role: 'reader' }, { followed: false }] as const) {
      await open({}, team)
      expect(rig.page._mustAsk).to.equal(false)
      expect(await rig.page.askScope()).to.equal('me')
      expect(rig.page._controls).to.equal(false)
    }
  })

  it('has no answer if the page was left meanwhile', async () => {
    await open()
    const asked = rig.page.askScope()
    await waitUntil(asking, 'the question')
    rig.page.dispose()
    must(dialog().shadowRoot?.querySelector<HTMLButtonElement>('#scope-everyone')).click()
    expect(await asked).to.equal(undefined)
  })
})
