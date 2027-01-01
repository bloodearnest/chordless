import { css } from 'lit'

/**
 * Styles shared by components, to add to their static styles:
 *
 *   static styles = [panelStyles, buttonStyles, css`...`]
 *
 * Colours come from theme tokens (theme-manager.js), and subtle backgrounds
 * from the --tint-* tokens (style.css), which follow the text colour, so all
 * of these work in light and dark themes.
 */

/** A settings panel: <div class="panel"><h3>Title</h3><p>What it's for</p>...</div> */
export const panelStyles = css`
  .panel {
    background: var(--panel-bg, #f5f6f7);
    border: 1px solid var(--panel-border, transparent);
    border-radius: 8px;
    padding: 1.5rem;
    color: var(--text-color, #1a1a1a);
  }

  .panel h3 {
    font-size: var(--font-ui-small);
    font-weight: 600;
    margin: 0 0 1rem;
  }

  .panel p {
    font-size: var(--font-ui-small);
    line-height: 1.4;
    margin: 0 0 1rem;
    opacity: 0.75;
  }
`

/**
 * Buttons: <button class="btn">, plus .primary, .danger or .success, and .block
 * for full width.
 */
export const buttonStyles = css`
  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
    padding: 0.75rem 1.5rem;
    border: none;
    border-radius: 4px;
    background: var(--tint);
    color: inherit;
    font: inherit;
    font-size: var(--font-ui);
    font-weight: 600;
    cursor: pointer;
    transition: background 0.2s;
  }

  .btn:hover:not(:disabled) {
    background: var(--tint-strong);
  }

  .btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .btn:focus-visible {
    outline: 2px solid var(--focus-ring, #3498db);
    outline-offset: 2px;
  }

  .btn.primary {
    background: var(--button-bg, #2477ad);
    color: var(--button-text, white);
  }

  .btn.primary:hover:not(:disabled) {
    background: var(--button-hover, #1f6a9a);
  }

  .btn.danger {
    background: color-mix(in srgb, var(--color-danger, #e74c3c) 20%, transparent);
  }

  .btn.danger:hover:not(:disabled) {
    background: color-mix(in srgb, var(--color-danger, #e74c3c) 30%, transparent);
  }

  .btn.success {
    background: color-mix(in srgb, var(--color-success, #27ae60) 20%, transparent);
  }

  .btn.success:hover:not(:disabled) {
    background: color-mix(in srgb, var(--color-success, #27ae60) 30%, transparent);
  }

  .btn.block {
    width: 100%;
  }
`

/** Text inputs and selects: <input class="field">, <select class="field"> */
export const fieldStyles = css`
  .field {
    box-sizing: border-box;
    width: 100%;
    padding: 0.6rem 0.75rem;
    border: 1px solid var(--border-color, #d5dbdb);
    border-radius: 4px;
    background: var(--bg-color, white);
    color: var(--text-color, #1a1a1a);
    font: inherit;
    font-size: var(--font-ui);
  }

  .field::placeholder {
    color: var(--text-secondary, #5f6b6d);
  }

  .field:focus {
    outline: none;
    border-color: var(--focus-ring, #3498db);
  }
`

/**
 * The rows of a settings panel, in a <div class="settings"> (setting-row.ts makes the markup): what a
 * setting is on the left and its control on the right, with a line between one row and the next.
 */
export const settingStyles = css`
  /* On a wide screen a control stays near its words */
  .settings {
    max-width: 52rem;
  }

  .setting {
    box-sizing: border-box;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem 1rem;
    /* Big enough to tap */
    min-height: 2.75rem;
    padding: 0.5rem 0;
    border-top: 1px solid var(--tint-border);
    font-size: var(--font-ui-small);
    line-height: 1.35;
  }

  .setting:first-child {
    border-top: none;
  }

  .setting.checkbox {
    flex-wrap: nowrap;
    cursor: pointer;
  }

  .setting.indent {
    margin-left: 1.25rem;
  }

  .setting.disabled {
    opacity: 0.5;
    cursor: default;
  }

  /* Rows folded away behind a line of their own, set in as they are */
  .setting-fold {
    border-top: 1px solid var(--tint-border);
  }

  .setting-fold > summary {
    box-sizing: border-box;
    min-height: 2.75rem;
    padding: 0.75rem 0 0.75rem 1.25rem;
    font-size: var(--font-ui-small);
    font-weight: 600;
    cursor: pointer;
  }

  .setting-fold > summary:focus-visible {
    outline: 2px solid var(--focus-ring, #3498db);
    outline-offset: -2px;
  }

  .setting-words {
    flex: 1 1 9rem;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 0.1rem;
    overflow-wrap: anywhere;
  }

  /* A sentence is not squeezed beside a control: the control goes under it */
  .setting:not(.checkbox) .setting-words:has(.setting-description) {
    flex-basis: 14rem;
  }

  .setting-label {
    font-weight: 600;
  }

  .setting-description {
    opacity: 0.75;
  }

  .setting-control {
    min-width: 0;
    max-width: 100%;
  }

  /* A control beside its words is as wide as what it says */
  .setting-control select.field {
    width: auto;
    max-width: 100%;
  }

  .setting.wide .setting-control {
    flex: 1 1 100%;
  }

  .setting.wide .setting-control select.field {
    width: 100%;
  }

  .setting input[type='checkbox'] {
    flex-shrink: 0;
    width: 1.5rem;
    height: 1.5rem;
    margin: 0;
    accent-color: var(--button-bg, #2477ad);
    cursor: inherit;
  }

  .setting input[type='checkbox']:focus-visible {
    outline: 2px solid var(--focus-ring, #3498db);
    outline-offset: 2px;
  }
`

/** A spinner in the current text colour: <span class="spinner"></span> */
export const spinnerStyles = css`
  .spinner {
    display: inline-block;
    width: 1em;
    height: 1em;
    border: 2px solid var(--tint-border);
    border-top-color: currentColor;
    border-radius: 50%;
    animation: spin 0.8s linear infinite;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
`

/**
 * A status: a round badge whose icon and colour show how things are, with a word and the why
 * (see renderStatus in status-view.ts, which makes the markup). data-look is the colour:
 * good, warn, bad, or none (grey).
 */
export const statusStyles = css`
  .status {
    --look: var(--text-tertiary, #95a5a6);
    display: flex;
    align-items: center;
    gap: 0.75rem;
    margin: 0.5rem 0;
  }

  .status[data-look='good'] {
    --look: var(--color-success, #27ae60);
  }

  .status[data-look='warn'] {
    --look: var(--color-warning, #f39c12);
  }

  .status[data-look='bad'] {
    --look: var(--color-danger, #e74c3c);
  }

  .status-badge {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 2rem;
    height: 2rem;
    border-radius: 50%;
    border: 2px solid var(--look);
    background: color-mix(in srgb, var(--look) 18%, transparent);
  }

  /* Something that is on has a glow around it */
  .status[data-look='good'] .status-badge {
    box-shadow: 0 0 0.4rem color-mix(in srgb, var(--look) 70%, transparent);
  }

  .status-text {
    display: flex;
    flex-direction: column;
    gap: 0.1rem;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .status-label {
    font-weight: 600;
    font-size: var(--font-ui-small);
  }

  .status-detail {
    font-size: var(--font-ui-small);
    opacity: 0.75;
    line-height: 1.3;
  }

  /* A status as a settings row (renderStatusRow) */
  .setting.status-row .setting-words {
    flex-basis: 14rem;
  }

  .status-row h4 {
    margin: 0;
    font-size: inherit;
  }

  .status-row .status {
    margin: 0.25rem 0 0;
  }

  .status-more {
    flex: 1 1 100%;
    min-width: 0;
  }
`

/** A tab on the right edge of the page, over the song (the song's structure, the media player). It is small, light and grey, and lets what
    is under it show through (no blur, which would hide it): the words and chords are what is read, and this only when it is looked for */
export const edgeTabStyles = css`
  .edge-tab {
    color: var(--text-secondary);
    background: color-mix(in srgb, var(--bg-secondary) 75%, transparent);
    border: 1px solid var(--tint-border);
    border-right: none;
    border-radius: 8px 0 0 8px;
  }

  .edge-tab button {
    font: inherit;
    color: inherit;
    background: none;
    border: none;
    cursor: pointer;
    touch-action: manipulation;
  }

  .edge-tab button:disabled {
    cursor: default;
  }

  .edge-tab button:focus-visible {
    outline: 2px solid var(--button-bg);
    outline-offset: -2px;
  }

  @media (hover: hover) {
    .edge-tab button:enabled:hover {
      background: var(--tint);
    }
  }
`

/**
 * A control in the header whose change everyone has (docs/THEME_SYSTEM.md, "Who a change is for"): class="… for-everyone" on its box,
 * which has a 2px border. A warm edge under it, as a shared annotation is underlined; one for the person alone has no mark. The edge
 * takes no room, and is not a state: hovering and focus change the rest of the box, not this.
 */
export const forEveryoneStyles = css`
  .for-everyone {
    border-bottom-color: var(--header-everyone, #ff9f7a) !important;
    box-shadow: inset 0 -2px 0 var(--header-everyone, #ff9f7a);
  }

  /* The same in words, over a list or a panel */
  .said-for-everyone {
    border-bottom: 2px solid var(--header-everyone, #ff9f7a);
    color: var(--header-everyone, #ff9f7a);
  }
`

/**
 * The bar under the header, in edit mode (<song-bar>, <setlist-bar>): <div class="bar"> with a <div class="group"> of <bar-button>s
 * and <bar-menu>s for what is everyone's, and a <div class="group mine"> at the far end for each person's own. Its ends are in line
 * with the header's: app-header says where.
 */
export const barStyles = css`
  :host {
    display: block;
    background: var(--header-bg, #2c3e50);
    color: var(--header-text, #ecf0f1);
    font-size: var(--font-ui-small);
  }

  .bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
    padding: var(--bar-padding, 0 0.75rem 0.5rem);
  }

  .group {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
    min-width: 0;
  }

  .mine {
    margin-left: auto;
    justify-content: flex-end;
  }

  /* Where the buttons have their words, they are in one row whatever those say: the longest (a song's structure) is cut short */
  @media (min-width: 48rem) {
    .bar,
    .group {
      flex-wrap: nowrap;
    }
    .mine {
      flex: none;
    }
    .group > * {
      flex: none;
    }
    .group > [data-menu='structure'] {
      flex: 0 1 auto;
      min-width: 0;
    }
  }
`
