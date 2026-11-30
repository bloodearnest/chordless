import { css, html, nothing } from 'lit'
import type { ShownAnnotation } from '../js/data-types.ts'
import { t } from '../js/text.ts'

/**
 * The look of an annotation on a chart, for a component's shadow styles (docs/ANNOTATIONS.md):
 * handwriting, in pencil (private) or ink (shared). The two differ in more than colour, for readers who
 * cannot tell the colours apart or who chose two alike: a shared note is heavier, underlined and has a
 * bullet; a private one is lighter and a little spaced. (Italic is taken: it means an orphan.) A tint
 * (Preferences) goes behind both, as a shadow that bleeds past the text, so nothing moves.
 */
export const annotationStyles = css`
  .annotation {
    font-family: var(--font-family-annotation);
    font-size: var(--font-annotation);
    font-weight: 400;
    font-style: normal;
    letter-spacing: 0.02em;
    line-height: 1.05;
    color: var(--annotation-tint-ink, var(--annotation-private-color));
    white-space: nowrap;
    background: var(--annotation-tint-bg, transparent);
    border-radius: 0.2em;
    box-shadow:
      0.12em 0 0 var(--annotation-tint-bg, transparent),
      -0.12em 0 0 var(--annotation-tint-bg, transparent);
    -webkit-box-decoration-break: clone;
    box-decoration-break: clone;
  }

  .annotation.shared {
    color: var(--annotation-shared-tint-ink, var(--annotation-shared-color));
    font-weight: 600;
    letter-spacing: normal;
    text-decoration: underline;
    text-decoration-thickness: 0.06em;
    text-underline-offset: 0.18em;
  }

  /* (colour is not the only sign an annotation is shared with everyone) */
  .annotation.shared::before {
    content: '\\2022\\00a0';
    display: inline-block;
    text-decoration: none;
  }

  .annotation.orphan {
    font-style: italic;
    opacity: 0.8;
  }

  .annotation + .annotation {
    margin-left: 0.6em;
  }
`

/** Annotations as a run of handwriting; nothing for none */
export function renderAnnotations(annotations: ShownAnnotation[] | undefined, orphan = false) {
  if (!annotations?.length) return nothing
  return annotations.map(
    annotation =>
      html`<span
        class="annotation ${annotation.shared ? 'shared' : ''} ${orphan ? 'orphan' : ''}"
        data-annotation-id=${annotation.id}
        title=${t(annotation.shared ? 'annotation-shared-title' : 'annotation-private-title')}
        >${annotation.text}</span
      >`
  )
}
