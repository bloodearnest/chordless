import { expect } from '@open-wc/testing'
import {
  clearAllSongUserPrefs,
  clearSongUserPrefs,
  getAllSongUserPrefs,
  getSongUserPrefs,
  setSongUserPref,
} from '../src/js/library/song-user-prefs.ts'
import { suppressConsoleLogs } from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

describe('song user preferences for the media player', () => {
  const space = 'test-org'
  const song = 'ccli-1'

  beforeEach(() => localStorage.removeItem(`song-prefs-${space}`))
  afterEach(() => localStorage.removeItem(`song-prefs-${space}`))

  it('keeps the double click beside the pad set', () => {
    setSongUserPref(song, space, 'doubleClick', true)
    setSongUserPref(song, space, 'padSetId', 'drive-warm')
    expect(getSongUserPrefs(song, space)).to.deep.equal({
      doubleClick: true,
      padSetId: 'drive-warm',
    })
  })

  describe('what was kept for a song before: a capo (the setlist’s now), and how its sections are shown', () => {
    const sectionDefaults = { 0: { hideMode: 'hide', isCollapsed: false, isHidden: true } }
    const keep = (prefs: object) =>
      localStorage.setItem(`song-prefs-${space}`, JSON.stringify(prefs))

    it('is not read, and a song with nothing else has no preferences', () => {
      keep({
        [song]: { capo: 4, sectionDefaults, doubleClick: true },
        'ccli-2': { sectionDefaults },
      })
      expect(getSongUserPrefs(song, space)).to.deep.equal({ doubleClick: true })
      expect(getSongUserPrefs('ccli-2', space)).to.equal(null)
      expect(getAllSongUserPrefs(space)).to.deep.equal({ [song]: { doubleClick: true } })
    })

    it('goes when the song’s preferences are next saved or set', () => {
      keep({ [song]: { capo: 4, sectionDefaults }, 'ccli-2': { sectionDefaults, padSetId: 'x' } })
      setSongUserPref(song, space, 'doubleClick', false)
      setSongUserPref('ccli-2', space, 'doubleClick', true)
      expect(JSON.parse(localStorage.getItem(`song-prefs-${space}`) ?? '')).to.deep.equal({
        [song]: { doubleClick: false },
        'ccli-2': { padSetId: 'x', doubleClick: true },
      })
    })
  })

  it('keeps a "no" different from no choice', () => {
    setSongUserPref(song, space, 'doubleClick', false)
    expect(getSongUserPrefs(song, space)?.doubleClick).to.equal(false)
  })

  it('clears one choice without touching the others', () => {
    setSongUserPref(song, space, 'padSetId', 'x')
    setSongUserPref(song, space, 'doubleClick', true)
    setSongUserPref(song, space, 'doubleClick', undefined)
    expect(getSongUserPrefs(song, space)).to.deep.equal({ padSetId: 'x' })
  })

  it('drops a song left with no preferences', () => {
    setSongUserPref(song, space, 'padSetId', 'drive-warm')
    setSongUserPref(song, space, 'padSetId', undefined)
    expect(getSongUserPrefs(song, space)).to.equal(null)
  })

  it('has nothing to clear where nothing was ever chosen', () => {
    setSongUserPref(song, space, 'padSetId', undefined)
    expect(getSongUserPrefs(song, space)).to.equal(null)
    expect(getAllSongUserPrefs(space)).to.deep.equal({})
  })

  it('is per song', () => {
    setSongUserPref(song, space, 'doubleClick', true)
    expect(getSongUserPrefs('ccli-2', space)).to.equal(null)
  })

  describe('with nothing to say who they are for', () => {
    it('reads, writes and clears nothing', () => {
      expect(getSongUserPrefs('', space)).to.equal(null)
      expect(getSongUserPrefs(song, '')).to.equal(null)
      setSongUserPref('', space, 'doubleClick', true)
      setSongUserPref(song, '', 'doubleClick', true)
      clearSongUserPrefs('', space)
      expect(getAllSongUserPrefs('')).to.deep.equal({})
      clearAllSongUserPrefs('')
      expect(localStorage.getItem(`song-prefs-${space}`)).to.equal(null)
    })
  })

  describe('all of a space', () => {
    it('lists every song, and clears them all', () => {
      setSongUserPref('a', space, 'padSetId', '1')
      setSongUserPref('b', space, 'padSetId', '2')
      expect(getAllSongUserPrefs(space)).to.deep.equal({
        a: { padSetId: '1' },
        b: { padSetId: '2' },
      })
      clearSongUserPrefs('a', space)
      expect(Object.keys(getAllSongUserPrefs(space))).to.deep.equal(['b'])
      clearAllSongUserPrefs(space)
      expect(getAllSongUserPrefs(space)).to.deep.equal({})
    })
  })

  describe('when what is stored is damaged', () => {
    beforeEach(() => localStorage.setItem(`song-prefs-${space}`, '{not json'))

    it('finds none, and says so', () => {
      expect(getSongUserPrefs(song, space)).to.equal(null)
      expect(getAllSongUserPrefs(space)).to.deep.equal({})
    })

    it('leaves it alone rather than lose it, when setting or clearing', () => {
      setSongUserPref(song, space, 'padSetId', 'x')
      clearSongUserPrefs(song, space)
      expect(localStorage.getItem(`song-prefs-${space}`)).to.equal('{not json')
    })
  })

  describe('when storage is blocked', () => {
    const realRemove = Storage.prototype.removeItem
    afterEach(() => {
      Storage.prototype.removeItem = realRemove
    })

    it('copes with not being able to clear everything', () => {
      Storage.prototype.removeItem = () => {
        throw new Error('blocked')
      }
      expect(() => clearAllSongUserPrefs(space)).to.not.throw()
    })
  })
})
