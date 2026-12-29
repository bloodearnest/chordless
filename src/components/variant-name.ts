import { css, html, nothing } from 'lit'
import type { Badge, SongRecord } from '../js/data-types.ts'
import { givenName, kindOf } from '../js/library/variant-name.ts'
import { badgeOf } from '../js/library/version-views.ts'
import { t } from '../js/text.ts'

/** For what shows `renderSourceTags` */
export const tagStyles = css`
  .tag {
    padding: 0.05rem 0.5rem;
    border: 1px solid transparent;
    border-radius: 1em;
    background: var(--surface-muted, rgba(127, 127, 127, 0.15));
    color: var(--text-color);
    font-size: var(--font-ui-small);
    font-weight: 400;
  }

  .tag.default {
    border-color: var(--color-info);
    background: none;
  }

  .tag.source {
    background: color-mix(in srgb, var(--color-info, #2980b9) 20%, transparent);
  }
`

/** For what shows `renderVariantName`: the name, and tags that wrap onto more lines where there is no room */
export const variantNameStyles = [
  tagStyles,
  css`
    .variant-name {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.25rem 0.5rem;
    }

    .variant-name .label {
      min-width: 0;
      font-weight: 600;
      overflow-wrap: anywhere;
    }
  `,
]

const SOURCE: Record<Badge, () => string> = {
  songselect: () => t('versions-badge-songselect'),
  matches: () => t('versions-badge-songselect'),
  'based-on': () => t('versions-badge-based-on'),
}

/** Where a variant is from, if that is SongSelect, and whether it is a lead sheet or a ChordPro */
export const renderSourceTags = (
  badge: Badge | null | undefined,
  song: Pick<SongRecord, 'importSource'>
) => html`${badge ? html`<span class="tag source">${SOURCE[badge]()}</span>` : nothing}
    <span class="tag kind">${kindOf(song)}</span>`

type Shown = Pick<
  SongRecord,
  'uuid' | 'isDefault' | 'variantLabel' | 'variantOf' | 'importSource' | 'detection'
>

/**
 * A variant as a list has it (docs/SONG_VERSIONS.md, "What people see"): its name, if a person gave it one, and tags that say whether it is
 * the default, that it is SongSelect's, and whether it is a lead sheet or a ChordPro. `more` is put after them
 */
export function renderVariantName(
  variant: Shown,
  all: Shown[],
  { hasSheet = false, more = nothing }: { hasSheet?: boolean; more?: unknown } = {}
) {
  const name = givenName(variant)
  const badge = badgeOf(variant, hasSheet, all)
  return html`<div class="variant-name">
    ${name ? html`<span class="label">${name}</span>` : nothing}
    ${variant.isDefault ? html`<span class="tag default">${t('versions-default')}</span>` : nothing}
    ${renderSourceTags(badge, variant)}
    ${badge === 'matches' ? html`<span class="tag">${t('versions-badge-matches')}</span>` : nothing}
    ${more}
  </div>`
}
