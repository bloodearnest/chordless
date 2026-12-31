import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { auditChart } from '../scripts/chart-audit-lib.ts'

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
