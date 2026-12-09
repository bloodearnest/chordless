/**
 * What the import asks about a song whose lead sheet does not match its ChordPro chart (docs/DERIVED_CHARTS.md, "The import review",
 * and docs/DERIVED_CHARTS_IMPORT_REVIEW.svg): both are shown, side by side with what differs marked, and the person chooses what to
 * keep. Nothing of the lead sheet is saved until they do.
 */
import { html } from 'lit'
import type { SheetAnalysis, SheetPick } from '../js/lead-sheet-import.ts'
import { t } from '../js/text.ts'
import type { ImportItem } from './import-duplicates.ts'

/** What the page does when a choice is made: song-import's own */
export interface SheetChoiceActions {
  pick(item: ImportItem, pick: SheetPick): void
  apply(item: ImportItem): void
}

/** A song whose lead sheet does not match, and the person has not said what to keep */
export function isUndecided(item: ImportItem): boolean {
  return Boolean(item.decision && !item.decision.done)
}

/** What the lead sheet did to the song, as lines: the ChordPro chart, then the lead sheet (what the page says first of every song the library has) */
export function sheetLines(analysis: SheetAnalysis | undefined, matches: boolean) {
  if (!analysis) return []
  const lines = [t('import-line-chordpro-unchanged')]
  if (analysis.differs) {
    lines.push(
      analysis.otherKey
        ? t('import-line-sheet-key')
        : t('import-line-sheet-differs', { sections: analysis.differing.join(', ') })
    )
  } else if (analysis.unchanged) lines.push(t('import-line-sheet-unchanged'))
  else lines.push(matches ? t('import-line-sheet-added') : t('import-line-sheet-updated'))
  return lines
}

/** The choice for one song */
export function renderSheetChoice(item: ImportItem, index: number, on: SheetChoiceActions) {
  const decision = item.decision
  /* v8 ignore next -- only a song with a decision to make is given here */
  if (!decision) return ''
  const { analysis, pick } = decision
  const options: { value: SheetPick; title: string; help: string }[] = [
    { value: 'both', title: t('import-sheet-both'), help: t('import-sheet-both-help') },
    {
      value: 'chordpro',
      title: t('import-sheet-chordpro'),
      help: t('import-sheet-chordpro-help'),
    },
    { value: 'sheet', title: t('import-sheet-sheet'), help: t('import-sheet-sheet-help') },
  ]
  return html`
    <div class="sheet-choice">
      <h3>${t('import-sheet-heading', { title: item.song.title })}</h3>
      ${sheetLines(analysis, false).map(line => html`<p class="already">${line}</p>`)}
      <p>${t('import-sheet-which')}</p>
      <details open>
        <summary>${t('import-sheet-compare')}</summary>
        <chart-diff
          .charts=${[item.chordproText, analysis.preview]}
          .labels=${[
            { heading: t('import-sheet-label-chordpro'), detail: '' },
            { heading: t('import-sheet-label-sheet'), detail: '' },
          ]}
        ></chart-diff>
      </details>
      <fieldset class="picks">
        <legend>${t('import-sheet-legend')}</legend>
        ${options.map(
          ({ value, title, help }) => html`
            <label class="pick">
              <input
                type="radio"
                class="sheet-pick-${value}"
                name="sheet-pick-${index}"
                .checked=${pick === value}
                @change=${() => on.pick(item, value)}
              />
              <span><strong>${title}</strong><span class="help">${help}</span></span>
            </label>
          `
        )}
      </fieldset>
      <p class="help">${t(item.isDuplicate ? 'import-sheet-replaces' : 'import-sheet-saves')}</p>
      <div class="duplicate-actions">
        <button class="btn primary apply-sheet" @click=${() => on.apply(item)}>
          ${t('import-sheet-button')}
        </button>
      </div>
    </div>
  `
}
