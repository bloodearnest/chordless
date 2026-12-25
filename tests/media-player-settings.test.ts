import { expect } from '@open-wc/testing'
import '../src/components/media-player-settings.ts'
import { PadSetUploadedEvent } from '../src/components/pad-set-upload.ts'
import { A11Y, waitUntil } from './test-helpers.ts'

const { describe, it, afterEach } = window

describe('media-player-settings', () => {
  let settings

  afterEach(() => settings?.remove())

  it('saves the click settings, and says so', async () => {
    localStorage.removeItem('media-settings')
    settings = document.createElement('media-player-settings')
    document.body.appendChild(settings)
    await settings.updateComplete
    const heard: unknown[] = []
    document.addEventListener('media-player-settings:change', event =>
      heard.push((event as Event & { settings: unknown }).settings)
    )

    const downbeat = settings.shadowRoot.querySelector('#emphasise-downbeat')
    expect(downbeat.checked).to.equal(true)
    downbeat.click()
    await settings.updateComplete
    expect(downbeat.checked).to.equal(false)

    const below = settings.shadowRoot.querySelector('#double-click-below-bpm')
    expect(below.value).to.equal('72')
    below.value = '75'
    below.dispatchEvent(new Event('input'))
    // A half-typed number is left alone
    below.value = '7'
    below.dispatchEvent(new Event('input'))

    const saved = JSON.parse(localStorage.getItem('media-settings') ?? '{}')
    expect(saved).to.include({ emphasiseDownbeat: false, doubleClickBelowBpm: 75 })
    expect(heard).to.have.length(2)
    localStorage.removeItem('media-settings')
  })

  it('shows the chosen pad set when the list of pad sets arrives with it', async () => {
    settings = document.createElement('media-player-settings')
    document.body.appendChild(settings)
    await settings.updateComplete
    // Let its own loading of the pad sets finish first
    await new Promise(resolve => setTimeout(resolve, 50))

    // As if the pad sets just loaded, with Warm Pads the active one
    settings._padSets.list = [{ id: 'drive-warm', name: 'Warm Pads' }]
    settings._padSets.activeId = 'drive-warm'
    settings.requestUpdate()
    await settings.updateComplete

    const select = settings.shadowRoot.querySelector('#padset-select')
    expect(select.value).to.equal('drive-warm')
  })

  it('shows the pad sets of each space under its name', async () => {
    settings = document.createElement('media-player-settings')
    document.body.appendChild(settings)
    await settings.updateComplete
    await new Promise(resolve => setTimeout(resolve, 50))

    settings._padSets.list = [
      { id: 'mine', name: 'Warm Pads', spaceId: 'me', spaceName: 'Pat Church' },
      { id: 'ours', name: 'Church Pads', spaceId: 'team-1', spaceName: 'St Mark’s' },
    ]
    settings._padSets.activeId = 'ours'
    settings.requestUpdate()
    await settings.updateComplete

    const select = settings.shadowRoot.querySelector('#padset-select')
    const groups = [...select.querySelectorAll('optgroup')].map(group => [
      group.label,
      [...group.querySelectorAll('option')].map(option => option.textContent.trim()),
    ])
    expect(groups).to.deep.equal([
      ['Pat Church', ['Warm Pads']],
      ['St Mark’s', ['Church Pads']],
    ])
    expect(select.value).to.equal('ours')
  })

  it('is accessible', async () => {
    settings = document.createElement('media-player-settings')
    document.body.appendChild(settings)
    await settings.updateComplete
    await expect(settings).to.be.accessible(A11Y)
  })

  async function show() {
    localStorage.removeItem('media-settings')
    settings = document.createElement('media-player-settings')
    document.body.appendChild(settings)
    await settings.updateComplete
    // (its pad sets' first load ends before a test sets them by hand: a load that ended after would put them back)
    await waitUntil(() => !settings._padSets.loading, 'the pad sets loaded')
    return settings
  }
  const checkbox = (id: string) => settings.shadowRoot.querySelector(`#${id}`) as HTMLInputElement
  const saved = () => JSON.parse(localStorage.getItem('media-settings') ?? '{}')

  it('saves each setting', async () => {
    await show()
    for (const [id, key] of [
      ['media-player-on', 'mediaPlayerEnabled'],
      ['pads-on', 'padsEnabled'],
      ['metronome-on', 'metronomeEnabled'],
      ['stereo-split', 'stereoSplitEnabled'],
      ['double-click', 'autoDoubleClick'],
    ] as const) {
      // Off and on again: a setting under one that is off cannot be changed
      for (let press = 0; press < 2; press++) {
        const was = settings[key]
        checkbox(id).click()
        await settings.updateComplete
        expect(settings[key], id).to.equal(!was)
        expect(saved()[key], id).to.equal(!was)
        expect(checkbox(id).checked, id).to.equal(!was)
      }
    }
    localStorage.removeItem('media-settings')
  })

  it('greys out, and disables, what depends on a setting that is off', async () => {
    await show()
    const off = () =>
      [...settings.shadowRoot.querySelectorAll('.setting.disabled')].map(row => {
        const control = row.querySelector('input, select')
        expect(control.disabled, control.id).to.equal(true)
        return control.id
      })
    const click = ['stereo-split', 'emphasise-downbeat', 'double-click', 'double-click-below-bpm']
    expect(off()).to.deep.equal([])

    checkbox('double-click').click()
    await settings.updateComplete
    expect(off()).to.deep.equal(['double-click-below-bpm'])

    checkbox('metronome-on').click()
    await settings.updateComplete
    expect(off()).to.deep.equal(click)

    checkbox('pads-on').click()
    await settings.updateComplete
    expect(off()).to.deep.equal([...click, 'max-pad-volume', 'padset-select'])

    checkbox('media-player-on').click()
    await settings.updateComplete
    expect(off()).to.deep.equal([
      'metronome-on',
      ...click,
      'pads-on',
      'max-pad-volume',
      'padset-select',
    ])
    localStorage.removeItem('media-settings')
  })

  it('has the loudest the pads can be, half unless it is chosen', async () => {
    localStorage.removeItem('media-settings')
    await show()
    const select = settings.shadowRoot.querySelector('#max-pad-volume')
    expect(select.value).to.equal('50')
    select.value = '80'
    select.dispatchEvent(new Event('change'))
    expect(JSON.parse(localStorage.getItem('media-settings') ?? '{}').maxPadVolume).to.equal(80)
    localStorage.removeItem('media-settings')
  })

  it("folds the click's settings, and the pads', away only where it is asked to", async () => {
    await show()
    expect(settings.shadowRoot.querySelector('details')).to.equal(null)
    settings.folds = true
    await settings.updateComplete
    const [fold, pads] = settings.shadowRoot.querySelectorAll('details')
    expect([...pads.querySelectorAll('select')].map(select => select.id)).to.deep.equal([
      'max-pad-volume',
      'padset-select',
    ])
    expect([...fold.querySelectorAll('input')].map(input => input.id)).to.deep.equal([
      'stereo-split',
      'emphasise-downbeat',
      'double-click',
      'double-click-below-bpm',
    ])
    // Changing a setting leaves it as the person has it
    fold.open = true
    checkbox('stereo-split').click()
    await settings.updateComplete
    expect(fold.open).to.equal(true)
    localStorage.removeItem('media-settings')
  })

  it('shows what the pad sets are doing: preparing, or an error', async () => {
    await show()
    settings._padSets.switching = true
    settings._padSets.error = 'Could not load'
    settings.requestUpdate()
    await settings.updateComplete
    expect(settings.shadowRoot.textContent).to.contain('Preparing pad set')
    expect(settings.shadowRoot.querySelector('.padset-message.error').textContent).to.contain(
      'Could not load'
    )
    localStorage.removeItem('media-settings')
  })

  it('switches to the pad set chosen', async () => {
    await show()
    const chosen: string[] = []
    settings._padSets.list = [{ id: 'drive-warm', name: 'Warm Pads' }]
    settings._padSets.select = async (id: string) => {
      chosen.push(id)
    }
    settings.requestUpdate()
    await settings.updateComplete
    const select = settings.shadowRoot.querySelector('#padset-select') as HTMLSelectElement
    select.value = 'drive-warm'
    select.dispatchEvent(new Event('change'))
    expect(chosen).to.deep.equal(['drive-warm'])
    localStorage.removeItem('media-settings')
  })

  it('puts the pad set selection back when a pad set cannot be switched to', async () => {
    await show()
    settings._padSets.list = [
      { id: 'drive-cold', name: 'Cold Pads' },
      { id: 'drive-warm', name: 'Warm Pads' },
    ]
    settings._padSets.activeId = 'drive-cold'
    settings._padSets.select = async () => {
      throw new Error('no network')
    }
    settings.requestUpdate()
    await settings.updateComplete
    const select = settings.shadowRoot.querySelector('#padset-select') as HTMLSelectElement
    select.value = 'drive-warm'
    select.dispatchEvent(new Event('change'))
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(select.value).to.equal('drive-cold')
    localStorage.removeItem('media-settings')
  })

  describe('the click track and the pads', () => {
    it('puts the click track above the pads', async () => {
      settings = document.createElement('media-player-settings')
      document.body.appendChild(settings)
      await settings.updateComplete
      const labels = [...settings.shadowRoot.querySelectorAll('.setting-label')].map(label =>
        label.textContent.trim()
      )
      expect(labels.indexOf('Enable Metronome')).to.be.greaterThan(-1)
      expect(labels.indexOf('Enable Metronome')).to.be.lessThan(labels.indexOf('Enable Pads'))
    })
  })

  describe('uploading a pad set from the pad select', () => {
    const open = async (uploads: boolean) => {
      settings = document.createElement('media-player-settings')
      settings.uploads = uploads
      document.body.appendChild(settings)
      await settings.updateComplete
      await new Promise(resolve => setTimeout(resolve, 50))
      settings._padSets.list = [{ id: 'drive-warm', name: 'Warm Pads' }]
      settings._padSets.activeId = 'drive-warm'
      settings._padSets.loading = false
      settings.requestUpdate()
      await settings.updateComplete
      return settings.shadowRoot.querySelector('#padset-select')
    }
    const choose = async (select, value: string) => {
      select.value = value
      select.dispatchEvent(new Event('change'))
      await settings.updateComplete
    }

    it('offers no upload where the page does not ask for it, and points to the page', async () => {
      const select = await open(false)
      expect([...select.options].map(option => option.textContent.trim())).to.deep.equal([
        'Warm Pads',
      ])
      settings._padSets.list = []
      settings.requestUpdate()
      await settings.updateComplete
      expect(settings.shadowRoot.textContent).to.contain('Media Player page')
    })

    it('ends the select with "Upload a new pad set…", which opens the form under it', async () => {
      const select = await open(true)
      expect([...select.options].map(option => option.textContent.trim())).to.deep.equal([
        'Warm Pads',
        'Upload a new pad set…',
      ])
      expect(settings.shadowRoot.querySelector('pad-set-upload')).to.equal(null)

      await choose(select, 'upload-a-new-pad-set')
      expect(settings.shadowRoot.querySelector('pad-set-upload')).to.not.equal(null)
      expect(select.value).to.equal('upload-a-new-pad-set')
    })

    it('closes the form again when a pad set is chosen after all', async () => {
      const select = await open(true)
      await choose(select, 'upload-a-new-pad-set')
      settings._padSets.select = async () => {}
      await choose(select, 'drive-warm')
      expect(settings.shadowRoot.querySelector('pad-set-upload')).to.equal(null)
      expect(select.value).to.equal('drive-warm')
    })

    it('closes the form, and reads the pad sets again, when one has been uploaded', async () => {
      const select = await open(true)
      await choose(select, 'upload-a-new-pad-set')
      let reloaded = 0
      settings._padSets.load = async () => {
        reloaded++
      }
      settings.shadowRoot.querySelector('pad-set-upload').dispatchEvent(new PadSetUploadedEvent())
      await settings.updateComplete
      expect(reloaded).to.equal(1)
      expect(settings.shadowRoot.querySelector('pad-set-upload')).to.equal(null)
    })

    it('can be uploaded to when there are no pad sets yet, and says how', async () => {
      const select = await open(true)
      settings._padSets.list = []
      settings._padSets.activeId = ''
      settings.requestUpdate()
      await settings.updateComplete
      expect(settings.shadowRoot.textContent).to.contain('Upload a new pad set…')
      expect([...select.options].map(option => option.textContent.trim())).to.deep.equal([
        'No pad sets yet',
        'Upload a new pad set…',
      ])
      await choose(select, 'upload-a-new-pad-set')
      expect(settings.shadowRoot.querySelector('pad-set-upload')).to.not.equal(null)
      expect([...select.options].map(option => option.textContent.trim())).to.deep.equal([
        'Upload a new pad set…',
      ])
    })
  })
})
