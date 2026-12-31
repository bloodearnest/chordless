import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { auditChart, likelyFaults } from '../src/js/chart/chart-audit.ts'

const CHART = [
  '{comment: Verse 1}\nShed for us His precious blood',
  '{comment: Chorus}\nWho His love will not remember\n(1.) Who can cease to sing\n(2.) Who can cease to sing',
].join('\n\n')
const VERSE = '{comment: VERSE 1}\n[C]Shed for us His precious blood'
const CHORUS = '{comment: CHORUS}\nWho His love will not remember\nWho can cease to sing'

/** What it says of a chart, a line for each */
const audit = (...sections: string[]) =>
  auditChart(sections.join('\n\n'), CHART).map(({ section, kind, words }) =>
    [section, kind, ...words].join(' ')
  )

describe('auditChart', () => {
  it('says nothing of a chart that has the ChordPro’s words in its sections, however its lines and endings are written', () => {
    assert.deepEqual(audit(VERSE, CHORUS, '{comment: TURNAROUND}\n[C] [D]'), [])
  })

  it('says what a section has more or less, one word too, and where', () => {
    assert.deepEqual(audit(VERSE.replace(' blood', '')), ['VERSE 1 missing-end blood'])
    assert.deepEqual(audit(VERSE.replace('Shed ', '')), ['VERSE 1 missing-start shed'])
    assert.deepEqual(audit(VERSE.replace('His ', '')), ['VERSE 1 missing-middle his'])
    assert.deepEqual(audit(`${VERSE} who`), ['VERSE 1 extra-end who'])
    assert.deepEqual(audit(VERSE.replace('Shed', 'who shed')), ['VERSE 1 extra-start who'])
    assert.deepEqual(audit(VERSE.replace('His', 'who His')), ['VERSE 1 extra-middle who'])
  })

  it('says which words the ChordPro has nowhere, a bracket with no other, and a full stop in a line', () => {
    assert.deepEqual(audit(`${VERSE} ood`), ['VERSE 1 unknown-word ood'])
    assert.deepEqual(audit('{comment: TAG}\nood'), ['TAG unknown-word ood'])
    assert.deepEqual(audit(VERSE.replace('us', 'us)')), ['VERSE 1 bracket'])
    assert.deepEqual(audit(VERSE.replace('us', 'us.')), ['VERSE 1 stop'])
  })

  it('says a section is none of the ChordPro’s, but not a singer’s words over an instrumental', () => {
    assert.deepEqual(audit('{comment: TAG}\nlove blood'), ['TAG no-section love blood'])
    assert.deepEqual(audit('{comment: INTERLUDE}\nOh yeah oh'), [])
    // (the start of a section is one that leads into it, and is that one's)
    assert.deepEqual(audit('{comment: INTERLUDE}\nWho His'), ['INTERLUDE no-section who his'])
  })

  it('does not say what a coda lacks, which is the end of a line', () => {
    assert.deepEqual(audit('{comment: CODA}\nWho can cease to sing'), [])
  })
})

describe('likelyFaults', () => {
  const TURNAROUND = '{comment: TURNAROUND}\n[C]'
  const said = (...sections: string[]) =>
    likelyFaults(sections.join('\n\n'), CHART).map(({ section, index, kind, words }) =>
      [section, index, kind, words].join(' ')
    )

  it('says which words a section lacks at its start or end, where the section beside it has them', () => {
    assert.deepEqual(said(VERSE.replace(' blood', ''), `${TURNAROUND}blood`), [
      'VERSE 1 0 end blood',
    ])
    assert.deepEqual(said(`${TURNAROUND}Shed for`, VERSE.replace('Shed for ', '')), [
      'VERSE 1 1 start Shed for',
    ])
    // (the sheet does not have it)
    assert.deepEqual(said(VERSE.replace(' blood', ''), TURNAROUND), [])
    // (nor is a long run one word gone, but a repeat the sheet writes another way)
    const long = VERSE.replace('for us His precious blood', '')
    assert.deepEqual(said(long, `${TURNAROUND}for us His precious blood`), [])
  })

  it('says a part of a word, and a bracket with no other, but not a singer’s sounds', () => {
    assert.deepEqual(said(`${VERSE} ood.`), ['VERSE 1 0 part ood'])
    assert.deepEqual(said(VERSE.replace('us', 'us)')), ['VERSE 1 0 bracket '])
    assert.deepEqual(said(`${VERSE} who oh`), [])
    assert.deepEqual(said(`${VERSE} yes`), [])
  })

  it('says it of a chart with no names too', () => {
    assert.deepEqual(said('Shed for us His precious blood ood'), [' 0 part ood'])
  })

  it('says it once of a section that is sung again', () => {
    const cut = `${VERSE} ood`
    assert.deepEqual(said(cut, CHORUS, cut), ['VERSE 1 0 part ood'])
  })

  it('says nothing of a chart that is the ChordPro’s', () => {
    assert.deepEqual(said(VERSE, TURNAROUND, CHORUS), [])
  })
})
