/** Reading the tree of a lead sheet as Verovio engraves it (src/js/score/score-read.ts), from an SVG drawn the same way */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { readScoreSvg } from '../scripts/melody-xml.ts'
import { meterSigns } from '../src/js/score/score-read.ts'

/** One measure of 4/4 in the shape Verovio writes, drawn with the glyphs named, as a lead sheet's SVG is */
function sheet(notes: string, key = ''): string {
  const lines = [3237, 3417, 3597, 3777, 3957].map(y => `<path d="M0 ${y} L4000 ${y}" />`).join('')
  const clef =
    '<g class="clef"><use xlink:href="#E050-x" transform="translate(90, 3777) scale(0.72, 0.72)" /></g>'
  const meter =
    '<g class="meterSig"><use xlink:href="#E084-x" transform="translate(1223, 3417) scale(0.72, 0.72)" />' +
    '<use xlink:href="#E084-x" transform="translate(1223, 3777) scale(0.72, 0.72)" /></g>'
  return (
    `<svg><g class="system"><g class="measure"><g class="staff">${lines}${clef}${key}${meter}` +
    `<g class="layer">${notes}</g></g></g></g></svg>`
  )
}

/** A quarter note at a height above the bottom staff line, in half spaces (0 is E4) */
const quarter = (id: string, step: number, extra = '') =>
  `<g id="${id}" class="note"><g class="notehead"><use xlink:href="#E0A4-x" transform="translate(${1500 + step * 100}, ${3957 - step * 90}) scale(0.72, 0.72)" /></g>${extra}</g>`

describe('reading a lead sheet SVG', () => {
  it('reads pitch from the staff and length from the glyphs, and checks the measure adds up', () => {
    const stats = { warnings: [] as string[] } as Parameters<typeof readScoreSvg>[1]
    const melody = readScoreSvg(
      [sheet(`${quarter('a', 0)}${quarter('b', 1)}${quarter('c', 2)}${quarter('d', 3)}`)],
      stats
    )
    const notes = (melody.measures[0]?.voices[0] ?? []).flatMap(e => (e.kind === 'note' ? [e] : []))
    assert.deepEqual(
      notes.map(n => `${n.step}${n.octave}`),
      ['E4', 'F4', 'G4', 'A4']
    )
    assert.deepEqual(
      notes.map(n => n.duration),
      [1, 1, 1, 1]
    )
    assert.equal(melody.measures[0]?.full, true)
    assert.equal(melody.measures[0]?.beats, 4)
  })

  it('flags a measure that does not add up', () => {
    const melody = readScoreSvg([sheet(`${quarter('a', 0)}${quarter('b', 1)}${quarter('c', 2)}`)])
    assert.equal(melody.measures[0]?.full, false)
    assert.equal(melody.measures[0]?.length, 3)
  })

  it('applies the key signature, so a flat on the B line makes a B flat', () => {
    const key =
      '<g class="keySig"><g class="keyAccid"><use xlink:href="#E260-x" transform="translate(735, 3597) scale(0.72, 0.72)" /></g></g>'
    const melody = readScoreSvg([
      sheet(`${quarter('a', 4)}${quarter('b', 0)}${quarter('c', 0)}${quarter('d', 0)}`, key),
    ])
    const first = melody.measures[0]?.voices[0]?.[0]
    assert.ok(first?.kind === 'note')
    assert.equal(`${first.step}${first.alter}${first.octave}`, 'B-14')
    assert.equal(melody.measures[0]?.fifths, -1)
  })
})

describe('lining up a cue line with the sung one', () => {
  it('puts a cue head drawn a head aside to clear a second in the same place as the sung one', () => {
    // sung quarters, and cue quarters a second below each, drawn 330 to the right: one bar of four, not eight
    const head = (id: string, x: number, step: number, scale: number, drawnAt: number) =>
      `<g id="${id}" class="note" data-x="${drawnAt}"><g class="notehead"><use xlink:href="#E0A4-x" transform="translate(${x}, ${3957 - step * 90}) scale(${scale}, ${scale})" /></g></g>`
    const sung = [0, 1, 2, 3].map(i => head(`s${i}`, 1500 + i * 700, 4 + i, 0.72, 1500 + i * 700))
    const cue = [0, 1, 2, 3].map(i => head(`c${i}`, 1830 + i * 700, 3 + i, 0.5, 1830 + i * 700))
    const svg = sheet('').replace(
      '<g class="layer"></g>',
      `<g class="layer">${sung.join('')}</g><g class="layer">${cue.join('')}</g>`
    )
    const melody = readScoreSvg([svg])
    assert.equal(melody.measures[0]?.length, 4)
    assert.equal(melody.measures[0]?.full, true)
  })

  it('puts a cue head drawn a head aside to clear a second in the same place as the sung one, where the sung line stops short', () => {
    // two sung quarters (the rest of the bar is the cue line), and cue quarters a second below each, drawn 330 to the right
    const head = (id: string, x: number, step: number, scale: number, drawnAt: number) =>
      `<g id="${id}" class="note" data-x="${drawnAt}"><g class="notehead"><use xlink:href="#E0A4-x" transform="translate(${x}, ${3957 - step * 90}) scale(${scale}, ${scale})" /></g></g>`
    const sung = [0, 1].map(i => head(`s${i}`, 1500 + i * 700, 4 + i, 0.72, 1500 + i * 700))
    const cue = [0, 1, 2, 3].map(i => head(`c${i}`, 1830 + i * 700, 3 + i, 0.5, 1830 + i * 700))
    const svg = sheet('').replace(
      '<g class="layer"></g>',
      `<g class="layer">${sung.join('')}</g><g class="layer">${cue.join('')}</g>`
    )
    const m = readScoreSvg([svg]).measures[0]
    assert.equal(m?.length, 4)
    assert.equal(m?.full, true)
    const [first, second] = m?.voices ?? []
    assert.equal(first?.[0]?.start, second?.[0]?.start)
  })

  it('does time the bar with the cue line that takes over, when the sung line stops short of the bar', () => {
    const head = (id: string, x: number, step: number, scale: number) =>
      `<g id="${id}" class="note" data-x="${x}"><g class="notehead"><use xlink:href="#E0A4-x" transform="translate(${x}, ${3957 - step * 90}) scale(${scale}, ${scale})" /></g></g>`
    const cue = [0, 1, 2].map(i => head(`c${i}`, 2200 + i * 700, 3 + i, 0.5))
    const svg = sheet('').replace(
      '<g class="layer"></g>',
      `<g class="layer">${head('s0', 1500, 4, 0.72)}</g><g class="layer">${cue.join('')}</g>`
    )
    const m = readScoreSvg([svg]).measures[0]
    assert.equal(m?.length, 4)
    assert.equal(m?.full, true)
  })

  it('does not let a cue line that is an alternative melody time the bar: only a bar of cue notes only is timed by them', () => {
    const head = (id: string, x: number, step: number, scale: number) =>
      `<g id="${id}" class="note" data-x="${x}"><g class="notehead"><use xlink:href="#E0A4-x" transform="translate(${x}, ${3957 - step * 90}) scale(${scale}, ${scale})" /></g></g>`
    const sung = [0, 1, 2, 3].map(i => head(`s${i}`, 1500 + i * 700, 4 + i, 0.72))
    // cue quarters drawn well apart from the sung heads, a bar further along for the last
    const cue = [head('c0', 1900, 3, 0.5), head('c1', 2300, 4, 0.5), head('c2', 5000, 5, 0.5)]
    const svg = sheet('').replace(
      '<g class="layer"></g>',
      `<g class="layer">${sung.join('')}</g><g class="layer">${cue.join('')}</g>`
    )
    const m = readScoreSvg([svg]).measures[0]
    assert.equal(m?.length, 4)
    assert.equal(m?.full, true)
    // the cue line starts where it is drawn, and goes on from there
    assert.deepEqual(
      m?.voices[1]?.map(e => e.start),
      [1, 2, 3]
    )
  })
})

describe('timing a cue line by the sung one it is drawn with', () => {
  const use = (code: string, x: number, step: number, scale: number) =>
    `<use xlink:href="#${code}-x" transform="translate(${x}, ${3957 - step * 90}) scale(${scale}, ${scale})" />`
  /** A quarter, or with a flag (E240) an eighth */
  const head = (x: number, step: number, scale: number, flag = '') =>
    `<g class="note"${x ? ` data-x="${x}"` : ''}><g class="notehead">${use('E0A4', x, step, scale)}</g>` +
    `${flag && `<g class="flag">${use(flag, x, step, scale)}</g>`}</g>`
  const rest = (code: string, x: number) =>
    `<g class="rest" data-x="${x}">${use(code, x, 4, 0.5)}</g>`
  /** Four sung quarters 1000 apart from 1500, with these cue events: when each of those starts */
  const starts = (cues: string) => {
    const sung = [0, 1, 2, 3].map(i => head(1500 + i * 1000, 4 + i, 0.72)).join('')
    const svg = sheet('').replace(
      '<g class="layer"></g>',
      `<g class="layer">${sung}</g><g class="layer">${cues}</g>`
    )
    const m = readScoreSvg([svg]).measures[0]
    assert.equal(m?.length, 4)
    assert.deepEqual(
      m?.voices[0]?.map(e => e.start),
      [0, 1, 2, 3]
    )
    return m?.voices[1]?.map(e => e.start)
  }

  it('starts a note that comes in late with the sung one it is drawn at, and the next goes on from it', () => {
    assert.deepEqual(starts(head(3520, 2, 0.5) + head(4520, 3, 0.5)), [2, 3])
  })

  it('starts a note drawn between two sung ones between them, and one after the last between it and the barline', () => {
    assert.deepEqual(starts(head(4000, 2, 0.5, 'E240')), [2.5])
    assert.deepEqual(starts(head(5000, 2, 0.5, 'E240')), [3.5])
  })

  it('starts the first at the start of the bar where it is drawn before every sung note', () => {
    assert.deepEqual(starts(head(1100, 2, 0.5)), [0])
  })

  it('goes on from the one before where its own rests are drawn, however near a sung note it is', () => {
    // (a quarter rest, a sixteenth rest, and a word on the sixteenth before the sung note on the half beat)
    assert.deepEqual(
      starts(rest('E4E5', 1500) + rest('E4E7', 2500) + head(3300, 2, 0.5, 'E242')),
      [0, 1, 1.25]
    )
  })

  it('leaves out the gap between two notes that has no rest', () => {
    assert.deepEqual(starts(head(1500, 2, 0.5) + head(4500, 2, 0.5)), [0, 3])
  })

  it('starts the notes of a chord together', () => {
    const chord = `<g class="chord" data-x="3500">${head(3500, 2, 0.5)}${head(3500, 4, 0.5)}</g>`
    assert.deepEqual(starts(chord + head(4500, 2, 0.5)), [2, 2, 3])
  })

  it('leaves the line as it is where it would run past the bar, or the page does not say where a note is', () => {
    assert.deepEqual(starts(head(5000, 2, 0.5)), [0])
    assert.deepEqual(starts(head(0, 2, 0.5) + head(4500, 2, 0.5)), [0, 1])
  })
})

describe('the time signatures a bar draws', () => {
  // (the glyphs of "3/4" and then "4/4" at the end of the line, as the PDF of Driven By Love draws them: the two signs far apart)
  const sign = (top: string, bottom: string, x: number, y = 3427) => [
    { code: top, x, y },
    { code: bottom, x: x + 6, y: y + 360 },
  ]

  it('tells a new meter at the start of a bar from the sign of the next bar at its end, which were read as one: 34/44', () => {
    const digits = [...sign('E083', 'E084', 13486), ...sign('E084', 'E084', 18620)]
    assert.deepEqual(meterSigns(digits, 13300, 19000), { now: [3, 4], next: [4, 4] })
  })

  it('does so for a short bar, where both signs are near the end: 3/8 then 6/8, the second 15.6% from the end of the bar', () => {
    const digits = [...sign('E083', 'E088', 16647, 5486), ...sign('E086', 'E088', 18623, 5486)]
    assert.deepEqual(meterSigns(digits, 16567, 19002), { now: [3, 8], next: [6, 8] })
  })

  it('tells two signs drawn close together, where the bar is short, from one: 2/4 then 4/4 are the digits 24 over 44', () => {
    const digits = [
      { code: 'E082', x: 100, y: 1 },
      { code: 'E084', x: 160, y: 1 },
      { code: 'E084', x: 100, y: 2 },
      { code: 'E084', x: 160, y: 2 },
    ]
    assert.deepEqual(meterSigns(digits, 0, 1000), { now: [2, 4], next: [4, 4] })
    // (but a sign of two digits over one, 12/8, and one over two digits that are a note, 6/16, are one sign)
    const sixteen = [
      { code: 'E086', x: 100, y: 1 },
      { code: 'E081', x: 100, y: 2 },
      { code: 'E086', x: 160, y: 2 },
    ]
    assert.deepEqual(meterSigns(sixteen, 0, 1000), { now: [6, 16], next: null })
    // (and a number of digits that does not cut in two is not two signs)
    const odd = [
      { code: 'E082', x: 100, y: 1 },
      { code: 'E084', x: 160, y: 1 },
      { code: 'E084', x: 220, y: 1 },
      { code: 'E084', x: 100, y: 2 },
      { code: 'E084', x: 160, y: 2 },
      { code: 'E084', x: 220, y: 2 },
    ]
    assert.deepEqual(meterSigns(odd, 0, 1000), { now: [244, 444], next: null })
  })

  it('is the bar’s own for one sign at its start, and the next bar’s for one at its end', () => {
    assert.deepEqual(meterSigns(sign('E086', 'E088', 7643), 7563, 9266), {
      now: [6, 8],
      next: null,
    })
    assert.deepEqual(meterSigns(sign('E084', 'E084', 9100), 7563, 9266), {
      now: null,
      next: [4, 4],
    })
  })

  it('reads no sign from glyphs that are not digits, and keeps the one it can read', () => {
    assert.deepEqual(meterSigns([{ code: 'E0FF', x: 100, y: 1 }], 0, 1000), {
      now: null,
      next: null,
    })
    const odd = [
      { code: 'E0FF', x: 100, y: 1 },
      { code: 'E08A', x: 3000, y: 1 },
    ]
    assert.deepEqual(meterSigns(odd, 0, 4000).next, [4, 4])
  })

  it('reads a number of two digits, and common and cut time', () => {
    const twelve = [
      { code: 'E081', x: 100, y: 1 },
      { code: 'E082', x: 160, y: 1 },
      { code: 'E088', x: 130, y: 2 },
    ]
    assert.deepEqual(meterSigns(twelve, 0, 1000), { now: [12, 8], next: null })
    assert.deepEqual(meterSigns([{ code: 'E08A', x: 100, y: 1 }], 0, 1000).now, [4, 4])
    assert.deepEqual(meterSigns([{ code: 'E08B', x: 100, y: 1 }], 0, 1000).now, [2, 2])
  })
})
