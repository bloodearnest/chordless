import { expect } from '@open-wc/testing'
import '../src/components/song-section.ts'
import { measure, melodyOf } from './score-build.ts'
import { A11Y } from './test-helpers.ts'

const { describe, it, afterEach } = window

describe('song-section', () => {
  let section

  async function setUp({ hideMode = 'none', isHidden = false, editMode = true } = {}) {
    section = document.createElement('song-section')
    section.label = 'Verse 1'
    section.lines = [{ segments: [{ chord: 'G', lyrics: 'Amazing grace' }] }]
    section.hideMode = hideMode
    section.isHidden = isHidden
    section.editMode = editMode
    document.body.appendChild(section)
    await section.updateComplete
    return section
  }

  /** What each Show option is: its icon, and its name for a screen reader */
  const showOptions = () =>
    showButtons().map(button => [
      button.querySelector('app-icon').getAttribute('name'),
      button.getAttribute('aria-label'),
    ])
  const showButtons = () => [...section.shadowRoot.querySelectorAll('.section-controls button')]

  afterEach(() => section?.remove())

  describe('chords only as bars', () => {
    const placement = {
      bars: [
        {
          measure: 0,
          chords: [{ beat: 0, text: 'G', how: 'exact' }],
          beats: 4,
          beatType: 4,
          barline: 'single',
          repeatStart: false,
          ending: null,
          section: null,
        },
      ],
      matched: 1,
      total: 1,
    }

    it('shows the chords by the bar where the lead sheet has the bars', async () => {
      await setUp({ hideMode: 'lyrics', editMode: false })
      section.placement = placement
      await section.updateComplete
      expect(section.shadowRoot.querySelector('bar-grid')).to.not.equal(null)
      expect(section.shadowRoot.querySelector('.chord-segment')).to.equal(null)
    })

    it('shows them in edit mode too: it is where the section is set to chords only', async () => {
      await setUp({ hideMode: 'lyrics', editMode: true })
      section.placement = placement
      await section.updateComplete
      expect(section.shadowRoot.querySelector('bar-grid')).to.not.equal(null)
    })

    it('keeps the line of chords with no bars, or with the lyrics shown', async () => {
      await setUp({ hideMode: 'lyrics', editMode: false })
      await section.updateComplete
      expect(section.shadowRoot.querySelector('bar-grid')).to.equal(null)
      section.placement = placement
      section.hideMode = 'none'
      await section.updateComplete
      expect(section.shadowRoot.querySelector('bar-grid')).to.equal(null)
    })
  })

  describe('a section with no words, as bars', () => {
    const wordless = [{ segments: ['|', 'C', '|', 'G', '|'].map(chord => ({ chord, lyrics: '' })) }]
    const placement = {
      bars: [
        {
          measure: 0,
          chords: [{ beat: 0, text: 'C', how: 'exact' }],
          beats: 4,
          beatType: 4,
          barline: 'single',
          repeatStart: false,
          ending: null,
          section: null,
        },
      ],
      matched: 1,
      total: 1,
    }

    it('is drawn on the grid like the sections with words shown as chords, not as the chart’s own line of bars, whatever it is set to show', async () => {
      await setUp({ hideMode: 'none', editMode: false })
      section.label = 'Instrumental'
      section.lines = wordless
      section.placement = placement
      await section.updateComplete
      expect(section.shadowRoot.querySelector('bar-grid')).to.not.equal(null)
      expect(section.shadowRoot.querySelector('bar-group')).to.equal(null)
    })

    it('is on the grid when it is set to show the notes and has none to show', async () => {
      await setUp({ hideMode: 'melody', editMode: false })
      section.label = 'Outro'
      section.lines = wordless
      section.placement = placement
      await section.updateComplete
      expect(section.shadowRoot.querySelector('bar-grid')).to.not.equal(null)
      expect(section.shadowRoot.querySelector('bar-group')).to.equal(null)
    })

    it('keeps the chart’s own bars where the page has no bars for it, and shows nothing for lyrics only', async () => {
      await setUp({ hideMode: 'none', editMode: false })
      section.lines = wordless
      await section.updateComplete
      expect(section.shadowRoot.querySelector('bar-grid')).to.equal(null)
      expect(section.shadowRoot.querySelector('bar-group')).to.not.equal(null)
      section.placement = placement
      section.hideMode = 'chords'
      await section.updateComplete
      expect(section.shadowRoot.querySelector('bar-grid')).to.equal(null)
      expect(section.shadowRoot.querySelector('bar-group')).to.equal(null)
    })
  })

  it('shows a note after its label', async () => {
    await setUp()
    section.label = 'Chorus'
    section.note = '(first time a cappella)'
    await section.updateComplete
    expect(section.shadowRoot.querySelector('.section-title').textContent.trim()).to.equal('Chorus')
    expect(section.shadowRoot.querySelector('.section-note').textContent.trim()).to.equal(
      '(first time a cappella)'
    )
  })

  it('does not blur what is behind the show controls: they are opaque, so there is nothing to see, and a blur on every section is slow to draw in WebKit', async () => {
    await setUp({ editMode: false })
    const pill = section.shadowRoot.querySelector('.hide-pill')
    expect(getComputedStyle(pill).backdropFilter).to.equal('none')
  })

  it('leaves its show controls out of the page outside edit mode, so that they are not drawn on every section, and shows them in it', async () => {
    await setUp({ editMode: false })
    const controls = () => getComputedStyle(section.shadowRoot.querySelector('.section-controls'))
    expect(controls().display).to.equal('none')
    // (nor are their icons made: a component each, in every section of every song)
    expect(section.shadowRoot.querySelectorAll('.section-controls app-icon')).to.have.length(0)
    section.editMode = true
    await section.updateComplete
    expect(section.shadowRoot.querySelectorAll('.section-controls app-icon')).to.have.length(4)
    expect(controls().display).to.equal('flex')
    expect(controls().pointerEvents).to.equal('auto')
  })

  it('shows the key the song changes to at it, after its label, with ♯ and ♭ where those are chosen', async () => {
    await setUp()
    section.label = 'Chorus'
    expect(section.shadowRoot.querySelector('.section-key-change')).to.equal(null)
    section.keyChange = 'F#'
    await section.updateComplete
    expect(section.shadowRoot.querySelector('.section-key-change').textContent.trim()).to.equal(
      'Key: F#'
    )
    section.unicodeAccidentals = true
    await section.updateComplete
    expect(section.shadowRoot.querySelector('.section-key-change').textContent.trim()).to.equal(
      'Key: F♯'
    )
  })

  it('shows no note when there is none', async () => {
    await setUp()
    expect(section.shadowRoot.querySelector('.section-note')).to.equal(null)
  })

  it('shows its Show options as toggle buttons, pressed for the current one', async () => {
    await setUp({ hideMode: 'chords' })
    const group = section.shadowRoot.querySelector('.section-controls')
    expect(group.getAttribute('role')).to.equal('group')
    const pressed = showButtons().map(button => [
      button.dataset.action,
      button.getAttribute('aria-pressed'),
    ])
    expect(pressed).to.deep.equal([
      ['show-all', 'false'],
      ['show-lyrics', 'true'],
      ['show-chords', 'false'],
      ['show-none', 'false'],
    ])
    for (const button of showButtons()) {
      expect(button.hasAttribute('role'), button.dataset.action).to.equal(false)
      expect(button.hasAttribute('aria-checked'), button.dataset.action).to.equal(false)
    }
  })

  it('has no collapse chevron outside edit mode, which took a line of its own on a phone', async () => {
    await setUp({ editMode: false })
    const toggle = () => section.shadowRoot.querySelector('.section-collapse-toggle')
    expect(getComputedStyle(toggle()).display).to.equal('none')
    section.editMode = true
    await section.updateComplete
    expect(getComputedStyle(toggle()).display).to.not.equal('none')
  })

  it('sends section-action for the option pressed', async () => {
    await setUp()
    let detail: { songIndex: number; sectionIndex: number; action: string } | null = null
    section.addEventListener('song-section:action', event => {
      detail = {
        songIndex: event.songIndex,
        sectionIndex: event.sectionIndex,
        action: event.action,
      }
    })
    showButtons()[3].click()
    expect(detail).to.deep.equal({ songIndex: 0, sectionIndex: 0, action: 'show-none' })
  })

  it('takes a hidden section out of the page, and so from screen readers, outside edit mode', async () => {
    await setUp({ isHidden: true, editMode: false })
    const wrapper = section.shadowRoot.querySelector('.song-section-wrapper')
    expect(getComputedStyle(wrapper).display).to.equal('none')
  })

  it('shows a hidden section in edit mode, to screen readers too', async () => {
    await setUp({ isHidden: true, editMode: true })
    const wrapper = section.shadowRoot.querySelector('.song-section-wrapper')
    expect(getComputedStyle(wrapper).display).to.not.equal('none')
    expect(wrapper.hasAttribute('aria-hidden')).to.equal(false)
  })

  it('is accessible, in and out of edit mode', async () => {
    // Known: the heading is a <summary> containing the collapse and Show
    // buttons (nested-interactive); restructuring it is in the TODO
    // The chords icon is a drawing of a chord ("Cm7") made of SVG text, which axe takes for the button's
    // words: it is hidden from screen readers, and the button's name says what it does (label-content-name-mismatch)
    const a11y = {
      ignoredRules: [...A11Y.ignoredRules, 'nested-interactive', 'label-content-name-mismatch'],
    }
    await setUp({ editMode: true })
    // (the show controls fade in: their contrast is the one they end at)
    await Promise.all(section.shadowRoot.getAnimations().map(animation => animation.finished))
    await expect(section).to.be.accessible(a11y)
    section.editMode = false
    await section.updateComplete
    await expect(section).to.be.accessible(a11y)
  })

  describe('with notes from the lead sheet', () => {
    const melody = melodyOf('Test', [
      measure(1, ['C4:4:'], { section: 'INTRO' }),
      measure(2, ['D4:4:']),
    ])
    const withMelody = async (over = {}) => {
      await setUp(over)
      section.melody = melody
      section.melodyKey = 'C'
      section.melodyMeasures = [0, 1]
      section.displayKey = 'C'
      await section.updateComplete
    }

    it('offers Melody only where the sheet has notes for the section', async () => {
      await setUp()
      expect(showOptions()).to.deep.equal([
        ['lyrics-chords', 'Show All in Verse 1'],
        ['lyrics', 'Show Lyrics in Verse 1'],
        ['chords', 'Show Chords in Verse 1'],
        ['hidden', 'Show None in Verse 1'],
      ])
      await withMelody()
      expect(showOptions()).to.deep.equal([
        ['lyrics-chords', 'Show All in Verse 1'],
        ['lyrics', 'Show Lyrics in Verse 1'],
        ['chords', 'Show Chords in Verse 1'],
        ['treble-clef', 'Show Melody in Verse 1'],
        ['hidden', 'Show None in Verse 1'],
      ])
    })

    it('marks the part with a music note where the sheet has its notes, lit when they are shown', async () => {
      await setUp()
      expect(section.shadowRoot.querySelector('.melody-mark')).to.equal(null)
      await withMelody()
      const mark = () => section.shadowRoot.querySelector('.melody-mark')
      expect(mark().getAttribute('aria-label')).to.equal(
        'The lead sheet has the melody for this part'
      )
      expect(mark().querySelector('app-icon').getAttribute('name')).to.equal('music')
      expect(getComputedStyle(mark()).opacity).to.equal('0.6')
      section.hideMode = 'melody'
      await section.updateComplete
      expect(mark().getAttribute('aria-label')).to.equal('Showing the melody')
      expect(getComputedStyle(mark()).opacity).to.equal('1')
    })

    it('sends section-action show-melody for the option', async () => {
      await withMelody()
      let action = ''
      section.addEventListener('song-section:action', event => {
        action = event.action
      })
      showButtons()[3].click()
      expect(action).to.equal('show-melody')
    })

    it('shows the notes in place of the lines, and the option pressed', async () => {
      await withMelody({ hideMode: 'melody' })
      expect(section.shadowRoot.querySelector('score-view')).to.not.equal(null)
      expect(section.shadowRoot.querySelector('.chord-line')).to.equal(null)
      const pressed = showButtons().map(b => [b.dataset.action, b.getAttribute('aria-pressed')])
      expect(pressed).to.deep.equal([
        ['show-all', 'false'],
        ['show-lyrics', 'false'],
        ['show-chords', 'false'],
        ['show-melody', 'true'],
        ['show-none', 'false'],
      ])
      const sheet = section.shadowRoot.querySelector('score-view')
      expect(sheet.measures).to.deep.equal([0, 1])
      expect(sheet.songKey).to.equal('C')
    })

    it('moves the notes up by the instrument pitch, from the key the song is shown in', async () => {
      await withMelody({ hideMode: 'melody' })
      section.pitchUp = 2
      await section.updateComplete
      // (the chart is in C, and a B♭ instrument reads it in D)
      expect(section.shadowRoot.querySelector('score-view').songKey).to.equal('D')
      // (and from the key the notes were written in when the song has none shown)
      section.displayKey = ''
      await section.updateComplete
      expect(section.shadowRoot.querySelector('score-view').songKey).to.equal('D')
      section.pitchUp = 0
      await section.updateComplete
      expect(section.shadowRoot.querySelector('score-view').songKey).to.equal('C')
    })

    it('engraves in the key the notes were written in when the song has none shown', async () => {
      await withMelody({ hideMode: 'melody' })
      section.displayKey = ''
      await section.updateComplete
      expect(section.shadowRoot.querySelector('score-view').songKey).to.equal('C')
    })

    it('shows the lines again for a section with no notes, whatever its mode', async () => {
      await setUp({ hideMode: 'melody' })
      expect(section.shadowRoot.querySelector('score-view')).to.equal(null)
      expect(section.shadowRoot.querySelector('.chord-line')).to.not.equal(null)
      expect(showButtons()[0].getAttribute('aria-pressed')).to.equal('true')
    })
  })
})
