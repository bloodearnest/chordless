import { expect } from '@open-wc/testing'
import {
  describeOrigin,
  isSongSelects,
  LEAD_SHEET_SOURCE,
  songSource,
} from '../src/js/library/song-source.ts'

const { describe, it } = window

describe('a song’s source', () => {
  it('is where it came from, as recorded', () => {
    for (const source of [
      'songselect',
      'file',
      'paste',
      'manual',
      'share',
      'sample',
      'Hillsong CCLI 123',
    ]) {
      expect(songSource(source)).to.equal(source)
    }
  })

  it('is empty where only how it arrived was recorded: Google Drive, a copy, an import, the library', () => {
    for (const arrived of ['drive', 'copy', 'import', 'central-library'])
      expect(songSource(arrived)).to.equal('')
  })

  it('is empty where nothing was recorded', () => {
    expect(songSource('')).to.equal('')
    expect(songSource(null)).to.equal('')
    expect(songSource(undefined)).to.equal('')
  })

  it('is described by who imported it, when, and where it came from', () => {
    const date = new Date('2026-10-23T11:00:00Z').toLocaleDateString()
    expect(
      describeOrigin({
        importUser: 'Jo',
        importDate: '2026-10-23T11:00:00Z',
        importSource: 'songselect',
      })
    ).to.equal(`Added by Jo on ${date}, SongSelect`)
    expect(describeOrigin({ importSource: 'Hillsong' })).to.equal(
      'Not recorded who added it, Hillsong'
    )
    expect(describeOrigin({ importUser: 'Jo', importSource: 'paste' })).to.equal('Added by Jo')
    expect(describeOrigin({})).to.equal('Not recorded who added it')
  })

  it('is SongSelect for its chart and for the version made from its lead sheet', () => {
    expect(isSongSelects({ importSource: 'songselect' })).to.equal(true)
    expect(isSongSelects({ importSource: LEAD_SHEET_SOURCE })).to.equal(true)
    expect(isSongSelects({ importSource: 'paste' })).to.equal(false)
    expect(describeOrigin({ importSource: LEAD_SHEET_SOURCE })).to.equal(
      'Not recorded who added it, SongSelect'
    )
  })

  it('goes by what the library says, and never gives the date of a download as when a song was made', () => {
    const at = '2026-10-23T11:00:00Z'
    const date = new Date(at).toLocaleDateString()
    const downloaded = { importDate: '2026-12-01', importUser: null, libraryHash: 'hash' }
    expect(describeOrigin({ ...downloaded, created: { at, by: 'Ann' } })).to.equal(
      `Added by Ann on ${date}`
    )
    expect(describeOrigin({ ...downloaded, created: { at, by: null } })).to.equal(
      `Added on ${date}`
    )
    expect(describeOrigin({ ...downloaded, created: { at: null, by: 'Ann' } })).to.equal(
      'Added by Ann'
    )
    expect(describeOrigin(downloaded)).to.equal('Not recorded who added it')
  })
})
