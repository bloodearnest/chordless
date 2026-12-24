/**
 * A song of a setlist drawn in its structure (src/js/structure-drawing.ts, docs/RECONCILE.md, "Structures"): the chart's parts for the
 * chart's structure, the lead sheet's own for the sheet's, and the chart as it is written where that cannot be done exactly. With what
 * hangs on the parts drawn: the bars and notes of each (`drawnCues`), and the annotations (`annotations/drawn.ts`).
 */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { sectionAnchor, textAnchor } from '../src/js/annotations/anchor.ts'
import { anchorPlace, drawnAnnotations } from '../src/js/annotations/drawn.ts'
import type { ChartSection, ScoreRecord } from '../src/js/data-types.ts'
import { ChordProParser } from '../src/js/parser.ts'
import type { Score, ScoreMeasure } from '../src/js/score.ts'
import { writeMusicXml } from '../src/js/score-musicxml.ts'
import { drawnCues } from '../src/js/score-section.ts'
import { cuesOf, scoreWithKey } from '../src/js/score-shown.ts'
import { sheetChart } from '../src/js/sheet-chart.ts'
import { type FormDocument, formDocument } from '../src/js/song-form-document.ts'
import { type Drawing, drawingOf } from '../src/js/structure-drawing.ts'
import { transposeSong } from '../src/js/transpose.ts'
import { makeAnnotation } from './builders.ts'
import { bar, melodyOf, note, rest } from './score-build.ts'

const CHART = [
  '{title: Song}',
  '{key: C}',
  '{comment: Intro}',
  '[C] [G]',
  '{comment: Verse 1}',
  '[C]baco bado [G]bafo bago',
  '{comment: Chorus}',
  '[F]caco cado cafo cago',
  '{comment: Verse 2}',
  '[C]daco dado dafo dago',
].join('\n')

/** Two bars of the sheet with two words each: `rows` of words under the same notes, a chord at the start of each bar */
function box(name: string, chords: [string, string], ...rows: string[][]): ScoreMeasure[] {
  return [0, 1].map(k =>
    bar(
      [0, 1].map(i =>
        note('C', 4, {
          start: i * 2,
          duration: 2,
          syllables: rows.length ? rows.map(row => row[k * 2 + i] ?? '') : [''],
        })
      ),
      { section: k ? null : name, chords: [{ start: 0, text: chords[k] as string }] }
    )
  )
}

const VERSE1 = ['baco', 'bado', 'bafo', 'bago']
const VERSE2 = ['daco', 'dado', 'dafo', 'dago']
const CHORUS = ['caco', 'cado', 'cafo', 'cago']
const numbered = (boxes: ScoreMeasure[][]) =>
  melodyOf(
    'Song',
    boxes.flat().map((measure, i) => ({ ...measure, number: i + 1 }))
  )
/** The sheet: words of the singer's own over the intro and the turnaround, and other chords in the verse than the chart has */
const SHEET = numbered([
  box('INTRO', ['C', 'G'], ['ooh', 'yeah', 'ooh', 'yeah']),
  box('VERSE 1', ['C', 'Am'], VERSE1),
  box('CHORUS', ['F', 'G'], CHORUS),
  box('TURNAROUND', ['F', 'C'], ['hey', 'hey', 'hey', 'hey']),
  box('VERSE 2', ['C', 'Am'], VERSE2),
])

async function songOf(chart = CHART, score: Score = SHEET, key = 'C') {
  const xml = writeMusicXml(score)
  const form = await formDocument(chart, { score, musicxml: xml })
  const parsed = new ChordProParser().parse(chart)
  if (key !== 'C') {
    transposeSong(parsed, 'C', key)
    parsed.metadata.key = key
  }
  const record: ScoreRecord = {
    uuid: 'song',
    xml,
    key: null,
    createdDate: '',
    modifiedDate: '',
    contentHash: `hash of ${xml.length} ${xml}`,
  }
  const draw = (
    steps: string[],
    over: Partial<Parameters<typeof drawingOf>[0]> = {},
    kept: ScoreRecord | undefined = record
  ) =>
    drawingOf(
      {
        structure: { steps, from: 'sheet', edited: false },
        form,
        parsed,
        sourceText: chart,
        originalKey: 'C',
        currentKey: key,
        ...over,
      },
      async () => kept
    )
  return { form, parsed, record, draw }
}
const must = <T>(value: T | null | undefined): T => {
  assert.ok(value)
  return value
}
const chartId = (form: FormDocument, label: string) =>
  must(form.sections.flatMap(s => s.chart).find(part => part.label === label)).id
const sheetId = (form: FormDocument, name: string) =>
  must(form.sections.flatMap(s => s.sheet).find(part => part.name === name)).id
const textOf = (section: ChartSection | undefined) =>
  must(section)
    .lines.map(line => line.segments.map(s => (s.chord ? `[${s.chord}]` : '') + s.lyrics).join(''))
    .join('\n')
const drawn = (drawing: Drawing) =>
  drawing.order.map(({ index, times }) => {
    const section = must(drawing.parsed.sections[index])
    return [section.label, times, textOf(section)]
  })

describe('the chart’s structure', () => {
  test('draws the chart’s own sections in its order, one sung again straight after itself once with its times', async () => {
    const { form, parsed, draw } = await songOf()
    const [verse, chorus] = [chartId(form, 'Verse 1'), chartId(form, 'Chorus')]
    const drawing = must(await draw([chorus, verse, chorus, chorus], {}, undefined))
    assert.equal(drawing.parsed, parsed)
    assert.equal(drawing.sheet, null)
    // (and says what it is in, and where each part is drawn: what the structure viewer goes to)
    assert.deepEqual(drawing.steps, [chorus, verse, chorus, chorus])
    assert.deepEqual(
      [...drawing.places],
      [
        [chorus, 2],
        [verse, 1],
      ]
    )
    assert.deepEqual(drawing.order, [
      { index: 2, times: 1 },
      { index: 1, times: 1 },
      { index: 2, times: 2 },
    ])
  })

  test('draws a part of the chart that has no name', async () => {
    const chart = CHART.replace('{comment: Intro}\n', '')
    const { form, draw } = await songOf(chart)
    const first = must(form.sections.flatMap(section => section.chart).find(part => !part.at[0]))
    const drawing = must(await draw([first.id, chartId(form, 'Chorus')]))
    assert.deepEqual(drawn(drawing).at(-1), ['Chorus', 1, '[F]caco cado cafo cago'])
    assert.equal(drawing.order[0]?.index, 0)
  })

  test('draws none where the chart’s sections are not where the form has them, or a step is not of the song', async () => {
    const { form, draw } = await songOf()
    const verse = chartId(form, 'Verse 1')
    const parsed = new ChordProParser().parse(CHART.replace('Verse 1', 'Bridge'))
    assert.equal(await draw([verse], { parsed }), null)
    assert.equal(await draw([verse, 'gone']), null)
    assert.equal(await draw([]), null)
    assert.equal(await draw([verse], { structure: undefined }), null)
    assert.equal(await draw([verse], { form: null }), null)
  })
})

describe('the lead sheet’s structure', () => {
  const steps = (form: FormDocument) =>
    ['INTRO', 'VERSE 1', 'CHORUS', 'CHORUS', 'TURNAROUND', 'VERSE 2'].map(name =>
      sheetId(form, name)
    )

  test('draws the sheet’s parts: its names, and the words and chords written in it', async () => {
    const { form, draw } = await songOf()
    const drawing = must(await draw(steps(form)))
    assert.deepEqual(drawn(drawing), [
      ['INTRO', 1, '[C]Ooh yeah [G]ooh yeah'],
      ['VERSE 1', 1, '[C]Baco bado [Am]bafo bago'],
      ['CHORUS', 2, '[F]Caco cado [G]cafo cago'],
      ['TURNAROUND', 1, '[F]Hey hey [C]hey hey'],
      ['VERSE 2', 1, '[C]Daco dado [Am]dafo dago'],
    ])
    // (each in the place of the chart's section it is, and the one the chart has not after them)
    assert.deepEqual(
      drawing.order.map(step => step.index),
      [0, 1, 2, 4, 3]
    )
    assert.equal(drawing.sheet?.parts.find(part => part.index === 4)?.home, null)
  })

  test('says which parts have words that are not the song’s: over an intro the chart has no words in, or a turnaround', async () => {
    const { form, draw } = await songOf()
    const { parsed } = must(await draw(steps(form)))
    assert.deepEqual(
      parsed.sections.map(section => section.chordsOnly ?? false),
      [true, false, false, false, true]
    )
  })

  test('is in the key the setlist has', async () => {
    const { form, draw } = await songOf(CHART, SHEET, 'D')
    const drawing = must(await draw([sheetId(form, 'VERSE 1')]))
    assert.deepEqual(drawn(drawing), [['VERSE 1', 1, '[D]Baco bado [Bm]bafo bago']])
  })

  test('gives a part after a change of the key signature its key', async () => {
    const changed = numbered([
      box('VERSE 1', ['C', 'F'], VERSE1),
      box('CHORUS', ['D', 'G'], CHORUS).map(measure => ({ ...measure, fifths: 2 })),
    ])
    const { form, draw } = await songOf(CHART, changed)
    const { parsed } = must(await draw([sheetId(form, 'CHORUS')]))
    assert.equal(parsed.sections[2]?.key, 'D')
    assert.equal(parsed.sections[1]?.key, undefined)
  })

  test('leaves out words written as chords, and gives chords after the last word their place', async () => {
    const odd = numbered([
      box('VERSE 1', ['C', 'come on'], VERSE1),
      box('CHORUS', ['F', 'G'], CHORUS),
      box('', ['Am', 'F']).map(measure => ({ ...measure, section: null })),
      box('', ['C', 'G']).map(measure => ({ ...measure, section: null })),
    ])
    const { form, draw } = await songOf(CHART, odd)
    const parts = drawn(must(await draw([sheetId(form, 'VERSE 1'), sheetId(form, 'CHORUS')])))
    assert.equal(parts[0]?.[2], '[C]Baco bado bafo bago')
    // (four of them: a line of their own)
    assert.deepEqual(String(parts[1]?.[2]).split('\n').length > 1, true)
    assert.equal(
      String(parts[1]?.[2])
        .replace(/[^[\]A-Gm]/g, '')
        .endsWith('[Am][F][C][G]'),
      true
    )
  })

  test('gives chords played between two lines to the end of the first, all but the one the next line begins on', async () => {
    // (the chart breaks the verse in two, where the sheet has bars of chords)
    const chart = CHART.replace('bado [G]bafo', 'bado\n[G]bafo')
    const verseWith = (chords: string[]) => {
      const [first, second] = box('VERSE 1', ['C', 'G'], VERSE1) as [ScoreMeasure, ScoreMeasure]
      const between = chords.map(text =>
        bar([rest({ duration: 4 })], { chords: [{ start: 0, text }] })
      )
      return numbered([[first, ...between, second], box('CHORUS', ['F', 'G'], CHORUS)])
    }
    const verse = async (chords: string[]) => {
      const { form, draw } = await songOf(chart, verseWith(chords))
      return drawn(must(await draw([sheetId(form, 'VERSE 1')])))[0]?.[2]
    }
    assert.equal(await verse([]), '[C]Baco bado\n[G]Bafo bago')
    assert.equal(await verse(['Am', 'F']), '[C]Baco bado [Am] [F]\n[G]Bafo bago')
    // (more are a line of their own)
    assert.equal(await verse(['Am', 'F', 'C']), '[C]Baco bado\n[Am] [F] [C]\n[G]Bafo bago')
  })

  test('draws words before the first chord, and draws none where a part has nothing in its box, or is not one a structure can name', async () => {
    const late = [bar([note('C', 4, { duration: 4, syllables: ['ah'] })], { section: 'VERSE 1' })]
    const { form, draw } = await songOf(
      CHART,
      numbered([[...late, ...box('', ['C', 'G'], VERSE1).map(m => ({ ...m, section: null }))]])
    )
    const verse = sheetId(form, 'VERSE 1')
    assert.match(String(drawn(must(await draw([verse])))[0]?.[2]), /^Ah \[C\]baco bado/)
    const changed = (over: object) => ({
      ...form,
      sections: form.sections.map(section => ({
        ...section,
        sheet: section.sheet.map(part => ({ ...part, ...over })),
      })),
    })
    assert.equal(await draw([verse], { form: changed({ box: 9 }) }), null)
    assert.equal(await draw([verse], { form: changed({ sure: false }) }), null)
    // (one that is not sure stays out of the way of the others)
    const { form: whole, draw: drawWhole } = await songOf()
    const unsure = {
      ...whole,
      sections: whole.sections.map(section => ({
        ...section,
        sheet: section.sheet.map(part =>
          part.name === 'TURNAROUND' ? { ...part, sure: false } : part
        ),
      })),
    }
    const drawing = must(await drawWhole([sheetId(whole, 'CHORUS')], { form: unsure }))
    assert.equal(drawing.sheet?.parts.length, 4)
  })

  test('draws the sheet as it is written for a song of no key', async () => {
    const { form, draw } = await songOf()
    const none = await draw([sheetId(form, 'VERSE 1')], { currentKey: null })
    assert.deepEqual(drawn(must(none)), [['VERSE 1', 1, '[C]Baco bado [Am]bafo bago']])
  })

  test('draws a sheet that names no sections by the chart’s names, with its bars, while the chart places them', async () => {
    const unnamed = numbered([
      box('', ['C', 'Am'], VERSE1, VERSE2),
      box('', ['F', 'G'], CHORUS),
    ]).measures.map(measure => ({ ...measure, section: null }))
    const chart = CHART.replace('{comment: Intro}\n[C] [G]\n', '')
    const { form, record, draw } = await songOf(chart, melodyOf('Song', unnamed))
    const steps = must(form.structures.sheet).steps
    const drawing = must(await draw(steps))
    assert.deepEqual(drawn(drawing), [
      ['Verse 1', 1, '[C]Baco bado [Am]bafo bago'],
      ['Chorus', 1, '[F]Caco cado [G]cafo cago'],
      ['Verse 2', 1, '[C]Daco dado [Am]dafo dago'],
      ['Chorus', 1, '[F]Caco cado [G]cafo cago'],
    ])
    // (each has the bars of its own box, though the sheet's score has none)
    const cues = must(cuesOf(scoreWithKey(record, 'C'), drawing.parsed, drawing))
    assert.deepEqual(
      cues.placements.map(placement => placement?.bars.length),
      [2, 2, 2]
    )
    // (a chart whose words have changed since says nothing of where they are, or that they are elsewhere)
    const changed = chart.replace('caco cado cafo cago', 'mimo mamo memo mumo')
    assert.equal(await draw(steps, { sourceText: changed }), null)
    const swapped = chart.replace('comment: Chorus', 'comment: Tag')
    assert.equal(await draw(steps, { sourceText: swapped }), null)
  })

  test('draws none without the lead sheet the form was worked out from', async () => {
    const { form, draw, record } = await songOf()
    const verse = [sheetId(form, 'VERSE 1')]
    const kept = (xml: string) => ({ ...record, xml, contentHash: xml })
    const other = writeMusicXml(numbered([box('VERSE 1', ['C', 'C'], VERSE1)]))
    assert.equal(await draw(verse, {}, kept(other)), null)
    assert.equal(
      await drawingOf(
        {
          structure: { steps: verse, from: 'sheet', edited: false },
          form,
          parsed: new ChordProParser().parse(CHART),
          sourceText: CHART,
          originalKey: 'C',
          currentKey: 'C',
        },
        async () => undefined
      ),
      null
    )
    // (a step of the chart's among the sheet's: no structure is both)
    assert.equal(await draw([...verse, chartId(form, 'Chorus')]), null)
  })

  test('has the bars the sheet plays for each part, and the notes of those that show no words', async () => {
    // (the notes an instrument plays, written small, over the intro)
    const played = SHEET.measures.map((measure, i) =>
      i < 2
        ? {
            ...measure,
            voices: measure.voices.map(voice =>
              voice.map(event =>
                event.kind === 'note' ? { ...event, cue: true, syllables: [''] } : event
              )
            ),
          }
        : measure
    )
    const { form, draw, record, parsed } = await songOf(CHART, { ...SHEET, measures: played })
    const drawing = must(await draw(steps(form)))
    const found = must(scoreWithKey(record, 'C'))
    const cues = must(drawnCues(found, drawing))
    assert.equal(cues.placements.length, 5)
    assert.equal(cues.placements.filter(Boolean).length, 5)
    assert.deepEqual(
      cues.measures.map(measures => measures?.length ?? 0),
      [2, 0, 0, 0, 0]
    )
    assert.deepEqual(cues.measures[0], [0, 1])
    assert.equal(drawnCues(null, drawing), null)
    // (none for a song drawn as its chart, and none without a key to show a chord in)
    assert.equal(drawnCues(found, { ...drawing, sheet: null }), null)
    assert.deepEqual(cuesOf(found, drawing.parsed, drawing), cues)
    assert.equal(cuesOf(found, parsed, null)?.placements.length, 4)
  })

  test('has the bars of a verse whose words are under another’s, and the notes of the last part', async () => {
    const both = numbered([
      box('VERSE', ['C', 'Am'], VERSE1, VERSE2),
      box('TURNAROUND', ['F', 'C']).map(measure => ({
        ...measure,
        voices: measure.voices.map(voice =>
          voice.map(event => (event.kind === 'note' ? { ...event, cue: true } : event))
        ),
      })),
    ])
    const { form, draw, record } = await songOf(CHART, both)
    const ids = form.sections.flatMap(section => section.sheet).map(part => part.id)
    const drawing = must(await draw(ids))
    const cues = must(drawnCues(scoreWithKey(record, 'C'), drawing))
    // (the sheet plays the verse once, for both)
    const parts = must(drawing.sheet).parts
    assert.deepEqual(
      parts.map(({ box, row, index }) => [box, row, Boolean(cues.placements[index])]),
      [
        [0, 0, true],
        [0, 1, true],
        [1, 0, true],
      ]
    )
    assert.deepEqual(cues.measures[must(parts[2]).index], [2, 3])
    // (a song whose chart says no key)
    const { key: _, ...metadata } = drawing.parsed.metadata
    const keyless = { ...drawing, parsed: { ...drawing.parsed, metadata } }
    assert.ok(drawnCues(scoreWithKey(record, 'C'), keyless as Drawing))
  })

  test('keeps an annotation against the chart, and finds it on the part drawn', async () => {
    const { form, draw, parsed } = await songOf()
    const drawing = must(await draw(steps(form)))
    // (put on "bafo" of the sheet's VERSE 1)
    const place = anchorPlace(parsed.sections, drawing, 1)
    assert.equal(place.index, 1)
    assert.equal(place.sections[1]?.label, 'Verse 1')
    const anchor = textAnchor(place.sections, place.index, 0, 10)
    const annotation = makeAnnotation('a', anchor)
    const sources = { shared: [], private: [annotation] }
    const on = (annotations: ReturnType<typeof drawnAnnotations>) =>
      annotations.sections.flatMap((section, index) =>
        [...section.title, ...section.lines.map(each => each.annotation)].map(each => [
          index,
          each.id,
        ])
      )
    assert.deepEqual(on(drawnAnnotations(parsed.sections, drawing, sources)), [[1, 'a']])
    // (and on the chart as it is written)
    assert.deepEqual(on(drawnAnnotations(parsed.sections, null, sources)), [[1, 'a']])
    // (one on a part the chart has not is under that part's own name)
    const own = anchorPlace(parsed.sections, drawing, 4)
    assert.equal(own.index, 4)
    assert.equal(own.sections[4]?.label, 'TURNAROUND')
    assert.deepEqual(anchorPlace(parsed.sections, null, 2), { sections: parsed.sections, index: 2 })
  })

  test('draws a section sung again to other chords as two parts, and an annotation on it on both', async () => {
    const twice = numbered([
      box('VERSE 1', ['C', 'Am'], VERSE1),
      box('CHORUS', ['F', 'G'], CHORUS),
      box('CHORUS', ['Dm', 'Em'], CHORUS),
    ])
    const { form, draw, parsed } = await songOf(CHART, twice)
    const drawing = must(
      await draw(form.sections.flatMap(section => section.sheet).map(part => part.id))
    )
    const second = must(drawing.sheet?.parts.find(part => part.index >= 4))
    assert.equal(second.home, 2)
    const place = anchorPlace(parsed.sections, drawing, second.index)
    assert.equal(place.index, 2)
    assert.equal(place.sections[2]?.label, 'Chorus')
    assert.match(textOf(place.sections[2]), /Dm/)
    const sources = {
      shared: [],
      private: [makeAnnotation('a', sectionAnchor(parsed.sections, 2))],
    }
    const { sections, song } = drawnAnnotations(parsed.sections, drawing, sources)
    // (on the chorus's name: on each place it is drawn)
    assert.deepEqual(
      sections.map(section => section.title.length),
      [0, 0, 1, 0, ...sections.slice(4).map((_, i) => (i + 4 === second.index ? 1 : 0))]
    )
    assert.deepEqual(song, [])
  })

  test('moves an annotation on a section that goes on from another (`~~`) to the part that is both', async () => {
    const chart = `${CHART.replace('[F]caco cado cafo cago', '[F]caco cado\n{comment: ~~}\n[G]cafo cago')}`
    const { form, draw, parsed } = await songOf(chart)
    const drawing = must(await draw([sheetId(form, 'CHORUS')]))
    assert.deepEqual(drawing.sheet?.absorbed, [[3, 2]])
    const sources = {
      shared: [],
      private: [makeAnnotation('a', sectionAnchor(parsed.sections, 3))],
    }
    const { sections } = drawnAnnotations(parsed.sections, drawing, sources)
    assert.equal(sections[2]?.title.length, 1)
    assert.equal(sections[3]?.title.length, 0)
    // (and one whose section was named something else: it is found by its words, which are in that part now)
    const renamed = { ...sectionAnchor(parsed.sections, 3), label: 'Tag' }
    const found = drawnAnnotations(parsed.sections, drawing, {
      shared: [makeAnnotation('a', renamed)],
      private: [],
    })
    assert.deepEqual(
      found.sections.map(section => section.title),
      found.sections.map((_, i) => (i === 2 ? [{ id: 'a', text: 'a', shared: true }] : []))
    )
    assert.deepEqual(found.song, [])
  })

  test('finds an annotation whose section is gone by its line, and has the song’s own and those with no place for the song', async () => {
    const { form, draw, parsed } = await songOf()
    const drawing = must(await draw(steps(form)))
    const line = textAnchor(parsed.sections, 2, 0, 5)
    assert.ok(line.kind === 'text')
    const { sectionHead: _, ...lost } = { ...line, label: 'Refrain' }
    const words = { lineText: 'nothing like it at all', before: 'xx', after: 'yy' }
    const found = drawnAnnotations(parsed.sections, drawing, {
      shared: [
        makeAnnotation('line', lost),
        makeAnnotation('song', { kind: 'song' }),
        makeAnnotation('gone', { ...lost, ...words }),
      ],
      private: [],
    })
    assert.deepEqual(
      found.sections[2]?.lines.map(each => each.annotation.id),
      ['line']
    )
    assert.deepEqual(
      found.song.map(each => [each.id, each.orphan ?? false]),
      [
        ['song', false],
        ['gone', true],
      ]
    )
  })
})

describe('the lead sheet’s structure, of a chart made from the sheet', () => {
  const made = () => songOf(sheetChart(SHEET, CHART, { key: 'C' }))

  test('draws the chart’s own sections, as they are written, with the bars of each', async () => {
    const { form, parsed, draw, record } = await made()
    const { steps } = must(form.structures.sheet)
    const drawing = must(await draw(steps))
    assert.equal(drawing.parsed, parsed)
    assert.deepEqual(
      drawing.order.map(({ index }) => parsed.sections[index]?.label),
      ['INTRO', 'VERSE 1', 'CHORUS', 'TURNAROUND', 'VERSE 2']
    )
    assert.deepEqual(
      drawing.sheet?.parts.map(part => [part.index, part.home, part.box, part.row]),
      [0, 1, 2, 3, 4].map(i => [i, i, i, 0])
    )
    assert.ok(must(cuesOf(scoreWithKey(record, 'C'), parsed, drawing)))
  })

  test('is drawn without the lead sheet, or with another, but then with no bars of it', async () => {
    const { form, parsed, record, draw } = await made()
    const { steps } = must(form.structures.sheet)
    for (const kept of [undefined, { ...record, xml: `${record.xml} ` }]) {
      const drawing = must(
        await drawingOf(
          {
            structure: { steps, from: 'sheet', edited: false },
            form,
            parsed,
            sourceText: '',
            originalKey: 'C',
            currentKey: 'C',
          },
          async () => kept
        )
      )
      assert.equal(drawing.parsed, parsed)
      assert.equal(drawing.order.length, 5)
      assert.equal(drawing.sheet, null)
    }
    assert.ok(await draw(steps))
  })

  test('has no bars where a person made one section go on into another, and is not drawn once a section is gone', async () => {
    const text = sheetChart(SHEET, CHART, { key: 'C' }).replace(
      '{comment: TURNAROUND}',
      '{comment: ~~}'
    )
    const { form, draw } = await songOf(text)
    const drawing = await draw(must(form.structures.sheet).steps)
    assert.equal(must(drawing).sheet, null)
    const { form: whole, draw: drawWhole } = await made()
    const parsed = new ChordProParser().parse('{comment: INTRO}\n[C]')
    assert.equal(await drawWhole(must(whole.structures.sheet).steps, { parsed }), null)
  })

  test('has no bars where the sheet names no sections, and the chart’s names for them are not those of its form', async () => {
    const { measures } = numbered([box('', ['C', 'Am'], VERSE1), box('', ['F', 'G'], CHORUS)])
    const sheet = melodyOf(
      'Song',
      measures.map(measure => ({ ...measure, section: null }))
    )
    const text = '{comment: Verse}\nbaco bado bafo bago\n\n{comment: Chorus}\ncaco cado cafo cago'
    const chart = sheetChart(sheet, text, { key: 'C' })
    const { form, draw } = await songOf(chart, sheet)
    const { steps, names } = must(form.structures.sheet)
    assert.equal(names, 'chart')
    assert.equal(must(await draw(steps)).sheet?.parts.length, 2)
    const renamed = chart.replace('comment: Chorus', 'comment: Tag')
    assert.equal(must(await draw(steps, { sourceText: renamed })).sheet, null)
  })
})
