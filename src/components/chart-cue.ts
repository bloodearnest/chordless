import { css, html, nothing } from 'lit'
import type { ShownCue } from '../js/data-types.ts'
import { t } from '../js/text.ts'

/**
 * The look of a cue on a chart, for a component's shadow styles (docs/CUES.md):
 * handwriting, in pencil (private) or ink (shared). The two differ in more than colour, for readers who
 * cannot tell the colours apart or who chose two alike: a shared note is heavier, underlined and has a
 * bullet; a private one is lighter and a little spaced. (Italic is taken: it means an orphan.) A tint
 * (Preferences) goes behind both, as a shadow that bleeds past the text, so nothing moves.
 */
export const cueStyles = css`
  .cue {
    font-family: var(--font-family-cue);
    font-size: var(--font-cue);
    font-weight: 400;
    font-style: normal;
    letter-spacing: 0.02em;
    line-height: 1.05;
    color: var(--cue-tint-ink, var(--cue-private-color));
    white-space: nowrap;
    background: var(--cue-tint-bg, transparent);
    border-radius: 0.2em;
    box-shadow:
      0.12em 0 0 var(--cue-tint-bg, transparent),
      -0.12em 0 0 var(--cue-tint-bg, transparent);
    -webkit-box-decoration-break: clone;
    box-decoration-break: clone;
  }

  .cue.shared {
    color: var(--cue-shared-tint-ink, var(--cue-shared-color));
    font-weight: 600;
    letter-spacing: normal;
    text-decoration: underline;
    text-decoration-thickness: 0.06em;
    text-underline-offset: 0.18em;
  }

  /* (colour is not the only sign a cue is shared with everyone) */
  .cue.shared::before {
    content: '\\2022\\00a0';
    display: inline-block;
    text-decoration: none;
  }

  .cue.orphan {
    font-style: italic;
    opacity: 0.8;
  }

  .cue + .cue {
    margin-left: 0.6em;
  }
`

/** Cues as a run of handwriting; nothing for none */
export function renderCues(cues: ShownCue[] | undefined, orphan = false) {
  if (!cues?.length) return nothing
  return cues.map(
    cue =>
      html`<span
        class="cue ${cue.shared ? 'shared' : ''} ${orphan ? 'orphan' : ''}"
        data-cue-id=${cue.id}
        title=${t(cue.shared ? 'cue-shared-title' : 'cue-private-title')}
        >${cue.text}</span
      >`
  )
}
