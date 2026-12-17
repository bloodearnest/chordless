// Printing a setlist (docs/PRINTING.md): the print button opens the choices, printing puts the songs on paper (each on its own
// page, in light colours whatever the theme), and the rest of the app is not on the paper.
import { expect, openApp, seedSetlist, test } from './fixtures.ts'

test.describe('Printing a setlist', () => {
  test('puts each song on a page of its own, in light colours, and nothing else', async ({
    page,
    browserName,
  }) => {
    await page.emulateMedia({ colorScheme: 'dark' })
    await openApp(page, '/')
    await seedSetlist(page)
    await page.goto('/setlist/seeded-setlist')
    // (the browser's print window cannot be driven: it is asked for, and the paper is looked at in print)
    await page.evaluate(() => {
      // biome-ignore lint/suspicious/noExplicitAny: a flag for the test to read
      ;(window as any).printAsked = 0
      window.print = () => {
        // biome-ignore lint/suspicious/noExplicitAny: a flag for the test to read
        ;(window as any).printAsked++
      }
    })

    // (a reader's tints and colours are for the screen: none is on the paper)
    await page.evaluate(() => {
      const style = document.documentElement.style
      for (const name of [
        'chord-tint-bg',
        'chord-tint-ink',
        'annotation-tint-bg',
        'annotation-tint-ink',
      ])
        style.setProperty(`--${name}`, 'yellow')
      style.setProperty('--chord-color', 'red')
    })
    await page.locator('#print-button').click()
    await expect(page.locator('setlist-print-dialog')).toContainText('Every part of every song')
    await page.locator('setlist-print-dialog button.primary').click()
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { printAsked: number }).printAsked))
      .toBe(1)

    await page.emulateMedia({ media: 'print', colorScheme: 'dark' })
    const paper = page.locator('setlist-print')
    await expect(paper.locator('section.song')).toHaveCount(3)
    await expect(paper.locator('h1')).toHaveText(['Alpha Song', 'Bravo Song', 'Charlie Song'])
    await expect(paper.locator('.meta').first()).toHaveText('Key - G')
    const look = await paper.evaluate(element => {
      const style = getComputedStyle(element)
      return { background: style.backgroundColor, color: style.color, scheme: style.colorScheme }
    })
    expect(look).toEqual({
      background: 'rgb(255, 255, 255)',
      color: 'rgb(0, 0, 0)',
      scheme: 'light',
    })
    // (a short song's notice is at the foot of its page, not just under its last line)
    const foot = await paper.evaluate(element => {
      const song = element.shadowRoot?.querySelector('section[data-song-index="1"]')
      // (its foot row, which is the notice and the margin below it, reaches the bottom of the page)
      const row = song?.querySelector('tfoot td')?.getBoundingClientRect()
      return { bottom: row?.bottom ?? 0, page: window.innerHeight }
    })
    expect(foot.page - foot.bottom).toBeLessThan(4)
    const tints = await paper.evaluate(element => {
      const style = getComputedStyle(element)
      return [
        '--chord-tint-bg',
        '--chord-tint-ink',
        '--annotation-tint-bg',
        '--annotation-tint-ink',
      ].map(name => style.getPropertyValue(name).trim())
    })
    expect(tints).toEqual(['', '', '', ''])
    const chord = (element: Element) =>
      getComputedStyle(element).getPropertyValue('--chord-color').trim()
    expect(await paper.evaluate(chord)).not.toBe('red')
    expect(await paper.evaluate(chord)).not.toBe('#000')
    // (the app, its header and the dialog are not on the paper)
    await expect(page.locator('#app-header')).toBeHidden()
    await expect(page.locator('.app-container')).toBeHidden()

    // (only Chromium can make a PDF: the layout checks above are the ones the other engines run)
    if (browserName === 'chromium') {
      const pdf = await page.pdf({ preferCSSPageSize: true })
      const pages = pdf.toString('latin1').match(/\/Type\s*\/Page\b(?!s)/g) ?? []
      expect(pages.length).toBeGreaterThanOrEqual(3)
    }
  })

  test('black and white makes every colour black, and is asked for in the dialog', async ({
    page,
  }) => {
    await openApp(page, '/')
    await seedSetlist(page)
    await page.goto('/setlist/seeded-setlist')
    await page.evaluate(() => {
      window.print = () => {}
    })
    await page.locator('#print-button').click()
    await page
      .locator('setlist-print-dialog label.check', { hasText: 'Black and white' })
      .locator('input')
      .check()
    await page.locator('setlist-print-dialog button.primary').click()
    await expect(page.locator('setlist-print')).toHaveAttribute('black-and-white', '')
    await page.emulateMedia({ media: 'print' })
    const colours = await page.locator('setlist-print').evaluate(element => {
      const style = getComputedStyle(element)
      return ['--chord-color', '--annotation-private-color', '--text-secondary'].map(name =>
        style.getPropertyValue(name).trim()
      )
    })
    expect(colours).toEqual(['#000', '#000', '#000'])
  })

  test('keeps each part whole on a page, moving it to the next page when it does not fit', async ({
    page,
    browserName,
  }) => {
    // (only Chromium can make a PDF)
    test.skip(browserName !== 'chromium')
    // (a window a different height from the paper: the paper's pages are what they are laid out in)
    await page.setViewportSize({ width: 1100, height: 520 })
    await openApp(page, '/')
    await seedSetlist(page)
    const verses = Array.from(
      { length: 9 },
      (_, i) =>
        `{comment: Verse ${i + 1}}\n[D]First line of verse ${i + 1}\n[G]Second line\n[A]Third line\n[D]Last line ${i + 1} ends`
    ).join('\n\n')
    await page.evaluate(async verses => {
      const { openDefaultSpace } = await import('/js/all-spaces.ts')
      const db = await openDefaultSpace()
      await db.saveChordPro({
        id: 'chordpro-alphasong',
        lastModified: Date.now(),
        contentHash: 'long',
        content: `{title: Alpha Song}\n{key: G}\n\n${verses}`,
      })
    }, verses)
    await page.goto('/setlist/seeded-setlist')
    await page.evaluate(() => {
      window.print = () => {}
    })
    await page.locator('#print-button').click()
    await page.locator('setlist-print-dialog button.primary').click()
    await expect(page.locator('setlist-print section.song')).toHaveCount(3)
    await page.emulateMedia({ media: 'print' })
    // (no browser header or footer: it prints none where there is no page margin, so the page has none to
    // leave room for; the songs have their own)
    const margin = await page.evaluate(() => {
      // (the margin is the padding of the cells that repeat on every page: the top of the header)
      const header = document
        .querySelector('setlist-print')
        ?.shadowRoot?.querySelector('section.song thead td')
      return header ? getComputedStyle(header).paddingTop : ''
    })
    expect(Number.parseFloat(margin)).toBeGreaterThan(30)
    const pdf = await page.pdf({ format: 'Letter' })

    const { extractText, getDocumentProxy } = await import('unpdf')
    const { text } = await extractText(await getDocumentProxy(new Uint8Array(pdf)), {
      mergePages: false,
    })
    const pages = text as string[]
    expect(pages.length).toBeGreaterThan(3)
    // (where the song is in the setlist is on every page, the pages a long song runs onto too)
    const first = pages.findIndex(words => words.includes('Bravo Song'))
    expect(first).toBeGreaterThan(1)
    for (const [index, words] of pages.entries())
      expect(words, `page ${index + 1}`).toContain(
        index < first ? 'Song 1 of 3' : words.includes('Bravo Song') ? 'Song 2 of 3' : 'Song 3 of 3'
      )
    // (every heading is on the page its last line is on: no part is cut across two)
    for (const [index, words] of pages.entries()) {
      // (the other songs have parts of their own)
      if (/Bravo Song|Charlie Song/.test(words)) continue
      const headings = [...words.matchAll(/Verse (\d)/g)].map(match => match[1])
      const ends = [...words.matchAll(/Last line (\d) ends/g)].map(match => match[1])
      expect(headings, `page ${index + 1}`).toEqual(ends)
    }
  })

  test('the page the Worker prints from draws the songs it is given, as the same PDF', async ({
    page,
    browserName,
  }) => {
    // (only Chromium can make a PDF; the headless browser the Worker drives is Chromium too)
    test.skip(browserName !== 'chromium')
    await page.goto('/print.html')
    await page.evaluate(async () => {
      const { ChordProParser } = await import('/js/parser.ts')
      const parse = (text: string) => new ChordProParser().parse(text)
      const song = (songIndex: number, title: string) => ({
        songIndex,
        title,
        author: 'A. Writer',
        meta: 'Key - G',
        parsed: parse(`{title: ${title}}\n{key: G}\n\n{comment: Verse 1}\n[G]Words of ${title}`),
        capo: 0,
        tuning: null,
        pitch: null,
        annotations: null,
        cues: null,
        content: 'both',
        sheet: null,
        notice: ['CCLI Song # 42', 'CCLI License # 7'],
        states: [{ hideMode: 'none', isCollapsed: false, isHidden: false }],
      })
      const { renderPrint } = window as unknown as {
        renderPrint(request: unknown): Promise<void>
      }
      await renderPrint({
        mode: 'everything',
        blackAndWhite: true,
        setlistName: 'Sunday',
        display: { nashville: false, unicodeAccidentals: false, tuning: 0, pitch: 'concert' },
        songs: [song(0, 'First Song'), song(1, 'Second Song')],
      })
    })
    const pdf = await page.pdf({ preferCSSPageSize: true })
    const { extractText, getDocumentProxy } = await import('unpdf')
    const { text } = await extractText(await getDocumentProxy(new Uint8Array(pdf)), {
      mergePages: false,
    })
    const pages = text as string[]
    expect(pages).toHaveLength(2)
    expect(pages[0]).toContain('First Song')
    expect(pages[0]).toContain('Words of First Song')
    expect(pages[0]).toContain('CCLI License # 7')
    expect(pages[1]).toContain('Second Song')
    expect(pages[1]).toContain('Song 2 of 2')
    expect(pages[1]).toContain('Sunday')
  })

  test('prints the chords of a part with no words: an instrumental is drawn in bars, though the paper is never on the screen to be measured', async ({
    page,
    browserName,
  }) => {
    // (as the print of an Android phone was: the Intro, the Instrumentals and the Ending were a heading and a gap)
    test.skip(browserName !== 'chromium')
    await page.goto('/print.html')
    await page.evaluate(async () => {
      const { ChordProParser } = await import('/js/parser.ts')
      const bar = (measure: number, chord: string, second?: string, third?: string) => ({
        measure,
        chords: [
          { beat: 0, text: chord, how: 'exact' },
          ...(second ? [{ beat: 2, text: second, how: 'exact' }] : []),
          ...(third ? [{ beat: 3, text: third, how: 'exact' }] : []),
        ],
        beats: 4,
        beatType: 4,
        meter: '4/4',
        barline: 'single',
        repeatStart: false,
        ending: null,
        section: null,
      })
      const chart =
        '{title: Great}\n{key: E}\n\n{comment: Verse}\n[A]Words of the verse\n\n{comment: Instrumental 1}\n[|] [Cmaj7] [|] [Dsus4] [|] [Fadd9] [|] [Gm7] [|]'
      const { renderPrint } = window as unknown as {
        renderPrint(request: unknown): Promise<void>
      }
      await renderPrint({
        mode: 'everything',
        columns: 2,
        blackAndWhite: true,
        setlistName: 'Sunday',
        display: { nashville: false, unicodeAccidentals: false, tuning: 0, pitch: 'concert' },
        songs: [
          {
            songIndex: 0,
            title: 'Great',
            author: '',
            meta: 'Key - E',
            parsed: new ChordProParser().parse(chart),
            capo: 0,
            tuning: null,
            pitch: null,
            annotations: null,
            // (the bars the Instrumental is drawn in, as the page works them out from the lead sheet)
            cues: {
              melody: { title: null, notice: [], measures: [] },
              key: 'E',
              measures: [],
              placements: [
                null,
                {
                  bars: [
                    bar(0, 'Cmaj7', 'Em7', 'A7'),
                    bar(1, 'Dsus4'),
                    bar(2, 'Fadd9'),
                    bar(3, 'Gm7'),
                  ],
                  matched: 4,
                  total: 4,
                },
              ],
            },
            content: 'both',
            sheet: null,
            notice: [],
            states: [
              { hideMode: 'none', isCollapsed: false, isHidden: false },
              { hideMode: 'none', isCollapsed: false, isHidden: false },
            ],
          },
        ],
      })
    })
    // The grids have measured what their bars need, at the width the paper prints at (the paper is not on a screen, so they would not have),
    // and a bar of three chords, which does not fit a cell of a typical bar, has been given what the screen gives it
    const measured = await page.evaluate(() => {
      const found: { cell: number; columns: number; needs: number[] }[] = []
      const walk = (root: ParentNode) => {
        for (const el of root.querySelectorAll('*')) {
          if (el.tagName === 'BAR-GRID') {
            const grid = el as unknown as { cell: number; columns: number; needs: number[] }
            found.push({ cell: grid.cell, columns: grid.columns, needs: grid.needs })
          }
          if (el.shadowRoot) walk(el.shadowRoot)
        }
      }
      walk(document)
      return found
    })
    expect(measured.length).toBeGreaterThan(0)
    for (const grid of measured) {
      expect(grid.cell).toBeGreaterThan(0)
      expect(grid.needs.length).toBeGreaterThan(0)
    }
    const pdf = await page.pdf({ preferCSSPageSize: true })
    const { extractText, getDocumentProxy } = await import('unpdf')
    const { text } = await extractText(await getDocumentProxy(new Uint8Array(pdf)), {
      mergePages: true,
    })
    const words = String(text)
    for (const chord of ['Cmaj7', 'Dsus4', 'Fadd9', 'Gm7']) expect(words).toContain(chord)
    // The barlines are backgrounds, and a print leaves backgrounds out unless the element asks for them to be kept
    // (the Worker makes its PDF with backgrounds off, and so does a browser's print unless the person turns them on)
    await page.emulateMedia({ media: 'print' })
    const kept = await page.evaluate(() => {
      const lines: Element[] = []
      const walk = (root: ParentNode) => {
        for (const el of root.querySelectorAll('*')) {
          if (el.classList.contains('bl')) lines.push(el)
          if (el.shadowRoot) walk(el.shadowRoot)
        }
      }
      walk(document)
      return {
        count: lines.length,
        exact: lines.filter(
          el => getComputedStyle(el).getPropertyValue('print-color-adjust') === 'exact'
        ).length,
      }
    })
    expect(kept.count).toBeGreaterThan(0)
    expect(kept.exact).toBe(kept.count)
    // A bar is about as tall as its chord (and its barlines with it), not twice as tall: the text round it is not the size of the chords on paper
    const heights = await page.evaluate(() => {
      const found: { bar: number; chord: number }[] = []
      const walk = (root: ParentNode) => {
        for (const el of root.querySelectorAll('*')) {
          const chord = el.classList.contains('bar') ? el.querySelector('chord-display') : null
          if (chord)
            found.push({
              bar: el.getBoundingClientRect().height,
              chord: chord.getBoundingClientRect().height,
            })
          if (el.shadowRoot) walk(el.shadowRoot)
        }
      }
      walk(document)
      return found
    })
    expect(heights.length).toBeGreaterThan(0)
    for (const { bar, chord } of heights) expect(bar).toBeLessThanOrEqual(chord * 1.7)
    // A repeat sign is the same size on paper as on a screen (22px), so the room at the side of a bar is too, and not less because the chords of a print are smaller: the
    // chord next to a repeat's dots was printed over them
    const padding = await page.evaluate(() => {
      const found: number[] = []
      const walk = (root: ParentNode) => {
        for (const el of root.querySelectorAll('*')) {
          if (el.classList.contains('bar'))
            found.push(Number.parseFloat(getComputedStyle(el).paddingLeft))
          if (el.shadowRoot) walk(el.shadowRoot)
        }
      }
      walk(document)
      return found
    })
    expect(padding.length).toBeGreaterThan(0)
    for (const room of padding) expect(room).toBeGreaterThanOrEqual(18)
    // A bar is as wide on paper as on a screen, not a quarter of a page wide
    const cells = await page.evaluate(() => {
      const found: string[] = []
      const walk = (root: ParentNode) => {
        for (const el of root.querySelectorAll('*')) {
          if (el.classList.contains('grid') && el.closest('bar-grid') === null)
            found.push(getComputedStyle(el).gridTemplateColumns)
          if (el.shadowRoot) walk(el.shadowRoot)
        }
      }
      walk(document)
      return found
    })
    expect(cells.length).toBeGreaterThan(0)
    for (const columns of cells) {
      const widths = columns.split(' ').map(Number.parseFloat)
      expect(widths.length).toBeGreaterThanOrEqual(1)
      // (a cell the paper measured is as wide as its bars need, up to a bar and a half of a typical one; the line shared out was 284px, a quarter of the page)
      for (const width of widths) expect(width).toBeLessThanOrEqual(150)
    }
  })

  test('prints the songs that are chosen, and says where each is in the setlist', async ({
    page,
  }) => {
    await openApp(page, '/')
    await seedSetlist(page)
    await page.goto('/setlist/seeded-setlist')
    await page.evaluate(() => {
      window.print = () => {}
    })
    await page.locator('#print-button').click()
    const songs = page.locator('setlist-print-dialog details.songs')
    await expect(songs).toBeVisible()
    await expect(songs.locator('summary .count')).toHaveText('3 of 3')
    await songs.locator('summary').click()
    // (the second song left out)
    await songs
      .locator('.song', { hasText: 'Bravo Song' })
      .locator('input[type=checkbox]')
      .uncheck()
    await expect(songs.locator('summary .count')).toHaveText('2 of 3')
    await page.locator('setlist-print-dialog button.primary').click()
    const paper = page.locator('setlist-print')
    await expect(paper.locator('h1')).toHaveText(['Alpha Song', 'Charlie Song'])
    await expect(paper.locator('.where')).toHaveText(['Song 1 of 3', 'Song 3 of 3'])
  })

  test('the annotations are on the paper, black in black and white, and carry no edit controls', async ({
    page,
    browserName,
  }) => {
    await page.goto('/print.html')
    // (printed from edit mode: <body> has its class, as it does while a person edits)
    await page.evaluate(() => document.body.classList.add('edit-mode'))
    const draw = (blackAndWhite: boolean) =>
      page.evaluate(async blackAndWhite => {
        const { ChordProParser } = await import('/js/parser.ts')
        const { annotationsBySection } = await import('/js/annotations/shown.ts')
        const { noSources, putAnnotation } = await import('/js/annotations/store.ts')
        const { sectionAnchor } = await import('/js/annotations/anchor.ts')
        const parsed = new ChordProParser().parse(
          '{title: Annotated}\n{key: G}\n\n{comment: Verse 1}\n[G]Words of the verse'
        )
        const note = (id: string, text: string, anchor: unknown) => ({
          id,
          anchor,
          body: { kind: 'text', text },
          modified: 'then',
        })
        let sources = putAnnotation(
          noSources(),
          note('a', 'Drop out here', sectionAnchor(parsed.sections, 0)) as never,
          'shared'
        )
        sources = putAnnotation(
          sources,
          note('b', 'Repeat 4 times', { kind: 'song' }) as never,
          'private'
        )
        const { renderPrint } = window as unknown as {
          renderPrint(request: unknown): Promise<void>
        }
        await renderPrint({
          mode: 'everything',
          blackAndWhite,
          setlistName: 'Sunday',
          display: { nashville: false, unicodeAccidentals: false, tuning: 0, pitch: 'concert' },
          songs: [
            {
              songIndex: 0,
              title: 'Annotated',
              author: '',
              meta: '',
              parsed,
              capo: 0,
              tuning: null,
              pitch: null,
              annotations: annotationsBySection(parsed.sections, sources),
              cues: null,
              content: 'both',
              sheet: null,
              notice: [],
              states: [{ hideMode: 'none', isCollapsed: false, isHidden: false }],
            },
          ],
        })
      }, blackAndWhite)
    /** What the annotations of the printed song are: their text, colour and whether edit mode shows controls */
    const printed = () =>
      page.evaluate(() => {
        const display = document
          .querySelector('setlist-print')
          ?.shadowRoot?.querySelector('song-display')
        const notes = [
          ...(display?.shadowRoot?.querySelectorAll('.song-annotations .annotation') ?? []),
          ...(display?.shadowRoot
            ?.querySelector('song-section')
            ?.shadowRoot?.querySelectorAll('.section-title-wrapper .annotation') ?? []),
        ]
        return {
          notes: notes.map(each => ({
            text: each.textContent?.trim(),
            colour: getComputedStyle(each).color,
          })),
          controls: display?.shadowRoot?.querySelector('.add-song-annotation') !== null,
        }
      })
    await page.emulateMedia({ media: 'print' })

    await draw(false)
    const colour = await printed()
    expect(colour.notes.map(each => each.text).sort()).toEqual(['Drop out here', 'Repeat 4 times'])
    expect(colour.controls).toBe(false)
    // (not black: they are a colour on a coloured printout)
    expect(colour.notes.every(each => each.colour !== 'rgb(0, 0, 0)')).toBe(true)

    await draw(true)
    const black = await printed()
    expect(black.notes).toHaveLength(2)
    expect(black.notes.every(each => each.colour === 'rgb(0, 0, 0)')).toBe(true)
    expect(black.controls).toBe(false)

    // (and in the PDF, the words themselves)
    if (browserName === 'chromium') {
      await draw(false)
      const { extractText, getDocumentProxy } = await import('unpdf')
      const { text } = await extractText(
        await getDocumentProxy(new Uint8Array(await page.pdf({ preferCSSPageSize: true }))),
        { mergePages: true }
      )
      expect(text).toContain('Drop out here')
      expect(text).toContain('Repeat 4 times')
      expect(text).not.toContain('Annotation on the whole song')
    }
  })

  test('the layout chosen in the dialog is the paper’s', async ({ page }) => {
    await openApp(page, '/')
    await seedSetlist(page)
    await page.goto('/setlist/seeded-setlist')
    await page.evaluate(() => {
      window.print = () => {}
    })
    await page.locator('#print-button').click()
    const cards = page.locator('setlist-print-dialog print-layout-picker label.card')
    await expect(cards).toHaveCount(3)
    // (portrait and two columns to start with: the card that is lit says so)
    await expect(cards.nth(1).locator('input')).toBeChecked()
    await expect(page.locator('setlist-print-dialog print-layout-picker .caption')).toHaveText(
      'Portrait, 2 columns'
    )
    await page.locator('setlist-print-dialog button.primary').click()
    const paper = page.locator('setlist-print')
    await expect(paper).toHaveAttribute('columns', '2')
    await expect(paper).not.toHaveAttribute('landscape', /.*/)

    // (landscape in two columns: the last of three)
    await page.locator('#print-button').click()
    await cards.nth(2).click()
    await expect(page.locator('setlist-print-dialog print-layout-picker .caption')).toHaveText(
      'Landscape, 2 columns'
    )
    await page.locator('setlist-print-dialog button.primary').click()
    await expect(paper).toHaveAttribute('landscape', '')
    await expect(paper).toHaveAttribute('columns', '2')

    // (and portrait in one: the first)
    await page.locator('#print-button').click()
    await cards.nth(0).click()
    await page.locator('setlist-print-dialog button.primary').click()
    await expect(paper).not.toHaveAttribute('landscape', /.*/)
    await expect(paper).toHaveAttribute('columns', '1')
  })

  test('the pages are as wide as they are tall, or the other way, and a chart is in one column or two', async ({
    page,
    browserName,
  }) => {
    // (only Chromium can make a PDF)
    test.skip(browserName !== 'chromium')
    await page.goto('/print.html')
    const draw = (landscape: boolean, columns: 1 | 2) =>
      page.evaluate(
        async ([landscape, columns]) => {
          const { ChordProParser } = await import('/js/parser.ts')
          const verses = Array.from(
            { length: 9 },
            (_, i) =>
              `{comment: Verse ${i + 1}}\n[D]First line of verse ${i + 1}\n[G]Second line\n[A]Third line\n[D]Last line ${i + 1} ends`
          ).join('\n\n')
          const parsed = new ChordProParser().parse(`{title: Alpha}\n{key: G}\n\n${verses}`)
          const { renderPrint } = window as unknown as {
            renderPrint(request: unknown): Promise<void>
          }
          await renderPrint({
            mode: 'everything',
            blackAndWhite: false,
            landscape,
            columns,
            setlistName: 'Sunday',
            display: { nashville: false, unicodeAccidentals: false, tuning: 0, pitch: 'concert' },
            songs: [
              {
                songIndex: 0,
                title: 'Alpha',
                author: '',
                meta: '',
                parsed,
                capo: 0,
                tuning: null,
                pitch: null,
                annotations: null,
                cues: null,
                content: 'both',
                sheet: null,
                notice: [],
                states: parsed.sections.map(() => ({
                  hideMode: 'none',
                  isCollapsed: false,
                  isHidden: false,
                })),
              },
            ],
          })
        },
        [landscape, columns] as const
      )
    await page.emulateMedia({ media: 'print' })
    const { getDocumentProxy } = await import('unpdf')

    /** The first page of a PDF of that layout: how big, how many pages, and whether the verses are in the right half too */
    async function made(landscape: boolean, columns: 1 | 2) {
      await draw(landscape, columns)
      const pdf = await getDocumentProxy(
        new Uint8Array(await page.pdf({ preferCSSPageSize: true }))
      )
      const first = await pdf.getPage(1)
      const { width, height } = first.getViewport({ scale: 1 })
      const text = await first.getTextContent()
      const verses = text.items.flatMap(item =>
        'str' in item && /^(Verse|First line)/.test(item.str) ? [item.transform[4] as number] : []
      )
      return {
        wide: width > height,
        pages: pdf.numPages,
        right: verses.some(x => x > width / 2),
        verses: verses.length,
      }
    }

    const portraitOne = await made(false, 1)
    const portraitTwo = await made(false, 2)
    const landscapeTwo = await made(true, 2)
    expect([portraitOne.wide, portraitTwo.wide, landscapeTwo.wide]).toEqual([false, false, true])
    // (in two columns, the right half of the page has verses on it; in one, it has none)
    expect([portraitOne.right, portraitTwo.right, landscapeTwo.right]).toEqual([false, true, true])
    // (and two columns make a song shorter)
    expect(portraitTwo.pages).toBeLessThan(portraitOne.pages)
    expect(portraitTwo.verses).toBeGreaterThan(0)
  })

  for (const { width, height } of [
    { width: 390, height: 844 },
    { width: 375, height: 667 },
    { width: 768, height: 1024 },
  ]) {
    test(`the three layout pictures are in the middle of the dialog, in a row, on a ${width} x ${height} screen`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height })
      await openApp(page, '/')
      await seedSetlist(page)
      await page.goto('/setlist/seeded-setlist')
      await expect(page.locator('#print-button')).toBeVisible()
      await page.locator('#print-button').click()
      await expect(page.locator('setlist-print-dialog print-layout-picker')).toBeVisible()
      const place = await page.evaluate(() => {
        const dialog = document.querySelector('setlist-print-dialog')
        const body = dialog?.shadowRoot
          ?.querySelector('app-modal')
          ?.shadowRoot?.querySelector('.modal-body') as HTMLElement
        const cards = [
          ...(dialog?.shadowRoot
            ?.querySelector('print-layout-picker')
            ?.shadowRoot?.querySelectorAll('label.card') ?? []),
        ].map(card => card.getBoundingClientRect())
        const box = body.getBoundingClientRect()
        return {
          rows: new Set(cards.map(card => Math.round(card.top))).size,
          left: cards[0].left - box.left,
          right: box.right - cards[2].right,
          width: cards[0].width,
        }
      })
      expect(place.rows).toBe(1)
      // (the same room either side: in the middle)
      expect(Math.abs(place.left - place.right)).toBeLessThan(2)
      // (a picture is big enough to see: 48px on a short screen, which has no room, and more where there is)
      expect(place.width).toBeGreaterThanOrEqual(height >= 700 ? 80 : 46)
    })
  }

  // The dialog is fluid: it is the width of the phone, whatever the phone, and never scrolls sideways. Nor does it
  // scroll up and down on a phone as small as the smallest that can run iOS 17 (375 x 667), until a person opens the list of songs
  for (const { width, height, pdfApp } of [
    { width: 320, height: 568, pdfApp: false },
    { width: 375, height: 667, pdfApp: false },
    { width: 375, height: 667, pdfApp: true },
    { width: 390, height: 844, pdfApp: true },
    { width: 768, height: 1024, pdfApp: true },
  ]) {
    test(`the dialog fits a ${width} x ${height} screen${pdfApp ? ' (the installed iOS app’s)' : ''}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height })
      await openApp(page, '/')
      await seedSetlist(page)
      await page.goto('/setlist/seeded-setlist')
      await expect(page.locator('#print-button')).toBeVisible()
      await page.locator('#print-button').click()
      await expect(page.locator('setlist-print-dialog details.songs')).toBeVisible()
      // (set after it is opened: opening it asks the device whether it can print, and says so)
      await page.evaluate(pdf => {
        const dialog = document.querySelector('setlist-print-dialog') as HTMLElement & {
          pdfApp: boolean
        }
        dialog.pdfApp = pdf
      }, pdfApp)
      await expect(page.locator('setlist-print-dialog')).toContainText(
        pdfApp ? 'iOS does not let an installed web app print' : 'The print window opens next'
      )
      const overflow = () =>
        page.evaluate(() => {
          const dialog = document.querySelector('setlist-print-dialog')
          const body = dialog?.shadowRoot
            ?.querySelector('app-modal')
            ?.shadowRoot?.querySelector('.modal-body') as HTMLElement
          return {
            sideways: body.scrollWidth - body.clientWidth,
            up: body.scrollHeight - body.clientHeight,
          }
        })
      expect((await overflow()).sideways).toBeLessThanOrEqual(0)
      if (height >= 667) expect((await overflow()).up).toBeLessThanOrEqual(0)
      // (with the songs' choices open: still no sideways)
      await page.locator('setlist-print-dialog details.songs summary').click()
      expect((await overflow()).sideways).toBeLessThanOrEqual(0)
    })
  }
})
