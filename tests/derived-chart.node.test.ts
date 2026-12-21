import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { DETECTOR_VERSION } from '../src/js/chart-diff.ts'
import { deriveFromLeadSheet, GENERATOR_VERSION } from '../src/js/derived-chart.ts'
import { measure, melodyOf } from './score-build.ts'

/** A lead sheet of one verse, in the key of C unless `fifths` says another */
const sheet = (fifths = 0) =>
  melodyOf(null, [
    measure(1, ['C4:1:Ho-', 'D4:1:ly', 'E4:1:is', 'F4:1:the'], {
      section: 'VERSE',
      chords: [
        [0, 'C'],
        [2, 'F'],
      ],
      fifths,
    }),
    measure(2, ['G4:1:Lord', 'A4:1:God', 'B4:1:Al-', 'C5:1:mighty'], {
      chords: [[0, 'G']],
      fifths,
    }),
  ])

const XML = '<score-partwise/>'
const CHART = '{key: C}\n{comment: Verse 1}\n[C]Holy is [F]the Lord God Almighty'

describe('deriveFromLeadSheet', () => {
  it('makes one row where the ChordPro and the lead sheet agree, with the ChordPro’s layout and its section names', async () => {
    const derived = await deriveFromLeadSheet(sheet(), XML, CHART)
    assert.equal(derived.proposal, 'one-row')
    assert.match(derived.generated, /\{comment: Verse 1\}/)
    assert.match(derived.generated.replace(/\[[^\]]*\]/g, ''), /Holy is the Lord God Almighty/)
    const { detection } = derived
    assert.equal(detection?.detector, DETECTOR_VERSION)
    assert.equal(detection?.generator, GENERATOR_VERSION)
    assert.equal(detection?.key, true)
    assert.match(detection?.chart ?? '', /^[0-9a-f]{64}$/)
    assert.match(detection?.sheet ?? '', /^[0-9a-f]{64}$/)
    assert.notEqual(detection?.chart, detection?.sheet)
    assert.deepEqual(
      detection?.sections.map(s => [s.label, s.differences]),
      [['Verse 1', 0]]
    )
    assert.equal(detection?.sheetSections.length, 1)
  })

  it('makes two rows where a run of words is missing from the lead sheet', async () => {
    const chart = `${CHART}\nWorthy is the Lamb who was slain for us all today`
    const derived = await deriveFromLeadSheet(sheet(), XML, chart)
    assert.equal(derived.proposal, 'two-rows')
    assert.equal(derived.detection?.sections[0]?.differences, 1)
    assert.equal(derived.detection?.key, true)
  })

  it('makes two rows where the two are in different keys, and says so', async () => {
    const derived = await deriveFromLeadSheet(sheet(), XML, CHART.replace('{key: C}', '{key: D}'))
    assert.equal(derived.proposal, 'two-rows')
    assert.equal(derived.detection?.key, false)
  })

  it('reads a minor key as its relative major, and a key signature as its major key', async () => {
    // (A minor and C major are the same key signature; D major has two sharps)
    const minor = await deriveFromLeadSheet(sheet(), XML, CHART.replace('{key: C}', '{key: Am}'))
    assert.equal(minor.detection?.key, true)
    const twoSharps = await deriveFromLeadSheet(
      sheet(2),
      XML,
      CHART.replace('{key: C}', '{key: Bm}')
    )
    assert.equal(twoSharps.detection?.key, true)
    const flats = await deriveFromLeadSheet(sheet(-1), XML, CHART.replace('{key: C}', '{key: F}'))
    assert.equal(flats.detection?.key, true)
  })

  it('compares the chords in the chart’s key where the two keys differ only by a transposition it knows', async () => {
    // the chart is in D with chords a tone up, the sheet in C: same chords over the same words, once moved
    const chart = '{key: D}\n{comment: Verse 1}\n[D]Holy is [G]the Lord God Almighty'
    const derived = await deriveFromLeadSheet(sheet(), XML, chart)
    assert.equal(derived.detection?.key, false)
    assert.equal(derived.detection?.sections[0]?.differences, 0)
  })

  it('does not say the key where the ChordPro names none', async () => {
    const derived = await deriveFromLeadSheet(sheet(), XML, CHART.replace('{key: C}\n', ''))
    assert.equal(derived.detection?.key, null)
    assert.equal(derived.proposal, 'one-row')
  })

  it('makes one row from the lead sheet alone where the song has no ChordPro, or one with no words', async () => {
    for (const chordpro of [null, '', '{title: Holy}\n{key: C}']) {
      const derived = await deriveFromLeadSheet(sheet(), XML, chordpro)
      assert.equal(derived.proposal, 'sheet-only')
      assert.equal(derived.detection, null)
      assert.match(derived.generated, /\{comment: VERSE\}/)
    }
  })

  it('compares a ChordPro that has too few words to compare by its key, and by nothing else', async () => {
    const short = await deriveFromLeadSheet(sheet(), XML, '{key: C}\n[C]Hello')
    assert.equal(short.proposal, 'one-row')
    assert.equal(short.detection?.key, true)
    assert.deepEqual(short.detection?.sections, [])
    const other = await deriveFromLeadSheet(sheet(), XML, '{key: D}\n[D]Hello')
    assert.equal(other.proposal, 'two-rows')
    assert.equal(other.detection?.key, false)
  })

  it('reads a box with more endings than rows of words with its last row the last time, where the chart agrees with that', async () => {
    // (Indescribable's CHORUS 1 & 2: its first row is Chorus 1, sung the first and second time; its second row is Chorus 2, sung the
    // third, with the 3rd ending)
    const ending = (label: string) => ({ label, start: true, stop: true, closed: false })
    const rows = (m: ReturnType<typeof measure>, second: string[]) => ({
      ...m,
      voices: [
        (m.voices[0] ?? []).map((e, i) =>
          e.kind === 'note' ? { ...e, syllables: [e.syllables[0] ?? '', second[i] ?? ''] } : e
        ),
      ],
    })
    const score = melodyOf(null, [
      rows(
        measure(1, ['C4:1:Ho-', 'D4:1:ly', 'E4:1:is', 'F4:1:the'], {
          section: 'CHORUS 1 & 2',
          chords: [[0, 'C']],
        }),
        ['Wor-', 'thy', 'is', 'the']
      ),
      rows(measure(2, ['G4:1:Lord', 'A4:1:God', 'B4:1:Al-', 'C5:1:mighty']), [
        'Lamb',
        'who',
        'was',
        'slain',
      ]),
      measure(3, ['C4:4:Amen'], { chords: [[0, 'F']], ending: ending('1') }),
      measure(4, ['C4:4:Amen'], { chords: [[0, 'Am']], ending: ending('2') }),
      measure(
        5,
        [
          'C4:0.25:for',
          'C4:0.25:ev-',
          'C4:0.25:er',
          'C4:0.25:we',
          'C4:0.25:will',
          'C4:0.25:sing',
          'C4:0.25:Your',
          'C4:0.25:praise',
          'C4:0.25:A-',
          'C4:0.25:men',
        ],
        {
          chords: [[0, 'G']],
          ending: ending('3'),
        }
      ),
    ])
    const chart = [
      '{key: C}',
      '{comment: Chorus 1}',
      '[C]Holy is the Lord God Almighty [F]Amen',
      '{comment: Chorus 2}',
      '[C]Worthy is the Lamb who was slain [G]for ever we will sing Your praise Amen',
    ].join('\n')
    const derived = await deriveFromLeadSheet(score, XML, chart)
    assert.equal(derived.proposal, 'one-row')
    assert.match(derived.generated, /slain\s+\[G\]for ever we will sing Your praise Amen/)
  })

  it('gives the same twice', async () => {
    const one = await deriveFromLeadSheet(sheet(), XML, CHART)
    assert.deepEqual(await deriveFromLeadSheet(sheet(), XML, CHART), one)
  })

  it('reads a key written in lower case, and a lead sheet with no measures', async () => {
    const lower = await deriveFromLeadSheet(sheet(), XML, CHART.replace('{key: C}', '{key: am}'))
    assert.equal(lower.detection?.key, true)
    const empty = await deriveFromLeadSheet(melodyOf(null, []), XML, CHART)
    assert.equal(empty.detection?.key, true)
    assert.deepEqual(empty.detection?.sheetSections, [])
  })

  it('names the key the lead sheet is in: the ChordPro’s where they agree, the sheet’s major key where they do not', async () => {
    assert.equal((await deriveFromLeadSheet(sheet(), XML, CHART)).sheetKey, 'C')
    assert.equal(
      (await deriveFromLeadSheet(sheet(), XML, CHART.replace('{key: C}', '{key: Am}'))).sheetKey,
      'Am'
    )
    assert.equal(
      (await deriveFromLeadSheet(sheet(), XML, CHART.replace('{key: C}', '{key: D}'))).sheetKey,
      'C'
    )
    assert.equal(
      (await deriveFromLeadSheet(sheet(2), XML, CHART.replace('{key: C}\n', ''))).sheetKey,
      'D'
    )
    assert.equal((await deriveFromLeadSheet(sheet(-3), XML, null)).sheetKey, 'Eb')
    assert.equal((await deriveFromLeadSheet(sheet(9), XML, null)).sheetKey, 'C#')
    assert.equal((await deriveFromLeadSheet(melodyOf(null, []), XML, null)).sheetKey, 'C')
  })
})
