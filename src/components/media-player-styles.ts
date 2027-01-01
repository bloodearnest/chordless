import { css } from 'lit'

/** The media player's own styles: the tab's keys, and the deck behind them, in the manner of a 1980s tape deck */
export const mediaPlayerStyles = css`
  :host {
    /* (the size of the tab: the deck is over what is above and beside it) */
    display: inline-block;
    position: relative;
    /* The keys: the tab's, and the deck's */
    --key: var(--player-button, 2.75rem);
    /* (the collapse and settings keys, no narrower than a finger) */
    --wide-key: max(2.75rem, var(--player-handle, 2rem));
    --lit-green: #2ecc71;
    --lit-blue: #3da5e8;
  }

  /* ---- The keys in the corner. The deck comes up behind them, and they are then its own */

  .tab {
    position: relative;
    z-index: 1;
    display: flex;
    /* (in the corner of the page, it has no edge at the bottom either) */
    border-bottom: none;
    border-radius: 8px 0 0 0;
    padding: 0.25rem 0.375rem 0.375rem 0;
  }

  /* (the deck is behind it: one background is enough, once the deck is there and nothing of it is passing) */
  .tab:has(+ .deck:not([inert])) {
    background: transparent;
    border-color: transparent;
    border-radius: 0;
    transition: background 0.1s 0.25s;
  }

  .tab-button {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    height: var(--key);
    padding: 0;
  }

  /* Play and stop, side by side as a tape deck's are, and wider than the other keys */
  .tab .key {
    width: calc(var(--key) * 1.2);
  }

  .tab .play {
    border-right: none;
    border-radius: 4px 0 0 4px;
  }

  .tab .stop {
    border-radius: 0 4px 4px 0;
  }

  .held app-icon {
    color: var(--color-success, #27ae60);
    filter: drop-shadow(0 0 3px var(--lit-green));
  }

  /* (narrower than a finger, to leave the room to the song: it can be touched a little beside it too) */
  .expand {
    width: var(--player-handle, 2rem);
  }

  /* (open, it is one of three keys with play and stop, and as wide as a finger: there are keys on both sides of it) */
  .tab .expand.key {
    width: var(--wide-key);
    border-right: none;
    border-radius: 4px 0 0 4px;
  }

  .expand.key + .play {
    border-radius: 0;
  }

  .expand:not(.key)::after {
    content: '';
    position: absolute;
    inset: 0 0 0 -0.75rem;
  }

  /* ---- The deck */

  .deck {
    position: absolute;
    right: 0;
    bottom: 0;
    box-sizing: border-box;
    width: min(100vw, var(--app-width, 100vw), 8 * var(--key));
    color: var(--text-color);
    /* (as the tab's, but with more of it: there are words here to read over the song's) */
    background: color-mix(in srgb, var(--bg-secondary) 88%, transparent);
    border: 1px solid var(--tint-border);
    border-width: 1px 0 0 1px;
    border-radius: 8px 0 0 0;
    /* (what is said of a pad that did not load is longer than the player is wide) */
    --help-tooltip-max-width: 12rem;
    --help-tooltip-white-space: normal;
    transition:
      transform 0.25s ease-out,
      visibility 0s;
  }

  /* (it is hidden only when it has gone) */
  .deck[inert] {
    transform: translateY(100%);
    visibility: hidden;
    transition:
      transform 0.2s ease-in,
      visibility 0s 0.2s;
  }

  @media (prefers-reduced-motion: reduce) {
    .tab,
    .tab:has(+ .deck:not([inert])),
    .deck,
    .deck[inert] {
      transition: none;
    }
  }

  /* A phone: a sheet along the whole of the bottom, not one with a strip of the song left beside it */
  @media (max-width: 30rem) {
    .deck {
      width: 100vw;
      border-left: none;
      border-radius: 0;
    }
  }

  /* ---- The display: a smoked window, with the songs lit in it */

  .led-display {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto auto auto;
    column-gap: 0.75em;
    align-items: baseline;
    margin: 0.625rem 0.625rem 0;
    padding: 0.375rem 0.625rem;
    font-family: 'Courier New', monospace;
    font-size: var(--font-ui-small);
    font-weight: 600;
    line-height: 1.3;
    color: #4dff88;
    text-shadow: 0 0 5px rgba(77, 255, 136, 0.6);
    background: rgba(12, 18, 14, 0.93);
    border: 1px solid var(--tint-border);
    border-radius: 4px;
    box-shadow: inset 0 2px 6px rgba(0, 0, 0, 0.7);
  }

  .led-label {
    font-size: 0.75em;
    text-align: center;
    text-transform: uppercase;
    opacity: 0.65;
  }

  .led-status,
  .led-next {
    text-align: left;
  }

  .led-next {
    grid-column: 1 / -1;
  }

  /* (a long title is cut short) */
  .led-title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .led-value {
    text-align: center;
  }

  .led-value.pad-error {
    color: #ff6b6b;
    text-shadow: 0 0 5px rgba(255, 107, 107, 0.6);
  }

  .led-value.pad-none {
    color: #ffd479;
  }

  .led-status.status-downloading {
    color: #ffd479;
    opacity: 1;
    animation: pad-download-blink 1s linear infinite;
  }

  @keyframes pad-download-blink {
    50% {
      opacity: 0.25;
    }
  }

  /* ---- The mixer: a channel each for the click and the pads, as wide as what is in it */

  .mixer {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 0.625rem;
    padding: 0.625rem;
  }

  .channel {
    display: grid;
    grid-template-columns: repeat(2, auto);
    align-items: center;
    gap: 0.25rem 0.5rem;
  }

  .channel.click {
    grid-template-columns: repeat(4, auto);
    --lit: var(--lit-blue);
  }

  .channel.pads {
    --lit: var(--lit-green);
  }

  /* (the smallest phones: narrower keys, so that both channels are in one row) */
  @media (max-width: 22rem) {
    .channel {
      --key-width: 2.5rem;
      column-gap: 0.25rem;
    }
  }

  .channel-label {
    grid-column: 1 / -1;
    font-size: var(--font-ui-small);
    font-weight: 600;
    line-height: 1.2;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    border-bottom: 1px solid var(--tint-border);
  }

  /* (a key can be in the tab, whose buttons are otherwise plain) */
  button.key {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.3rem;
    box-sizing: border-box;
    width: var(--key-width, var(--key));
    height: var(--key);
    padding: 0;
    font: inherit;
    color: inherit;
    background: linear-gradient(var(--tint-subtle), var(--tint-strong));
    border: 1px solid var(--tint-border);
    border-radius: 4px;
    box-shadow: 0 2px 0 var(--tint-border);
    cursor: pointer;
    touch-action: manipulation;
  }

  /* (pressed in) */
  button.key:active:enabled,
  button.key.held,
  button.key[aria-pressed='true'] {
    background: var(--tint-strong);
    box-shadow: inset 0 2px 4px rgba(0, 0, 0, 0.35);
    transform: translateY(1px);
  }

  button.key:disabled {
    cursor: default;
  }

  /* (what is on the key fades, not the key) */
  .key:disabled:not(.held) > * {
    opacity: 0.4;
  }

  @media (hover: hover) {
    .deck .key:enabled:hover:not(:active, [aria-pressed='true']),
    .tab .key:enabled:hover:not(:active) {
      background: linear-gradient(var(--tint), var(--tint-border));
    }
  }

  .key:focus-visible {
    outline: 2px solid var(--button-bg);
    outline-offset: -2px;
  }

  .led-light {
    width: 0.625rem;
    height: 0.625rem;
    border-radius: 50%;
    border: 1px solid var(--tint-border);
    background: var(--tint);
  }

  [aria-pressed='true'] > .led-light {
    background: var(--lit);
    border-color: var(--lit);
    box-shadow: 0 0 6px var(--lit);
  }

  .led-caption {
    font-size: 0.75rem;
    font-weight: 600;
    line-height: 1;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  /* The knob turns through 270 degrees, and the ring round it is lit as far as it has turned */
  .volume-knob {
    --knob: calc(var(--key) + 0.75rem);
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    width: var(--knob);
    height: var(--knob);
    cursor: pointer;
    user-select: none;
    touch-action: none;
  }

  .volume-knob::before {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: 50%;
    background: conic-gradient(
      from 225deg,
      var(--lit) calc(var(--volume) * 270deg),
      var(--tint-border) 0 270deg,
      transparent 0
    );
    mask: radial-gradient(closest-side, transparent calc(100% - 4px), black calc(100% - 3px));
  }

  .volume-knob::after {
    content: '';
    position: absolute;
    inset: 6px;
    border-radius: 50%;
    border: 1px solid var(--tint-border);
    background: linear-gradient(135deg, var(--tint-subtle), var(--tint-strong));
    box-shadow: 0 2px 3px rgba(0, 0, 0, 0.25);
  }

  .volume-knob.dragging::after {
    background: var(--tint-strong);
  }

  .volume-indicator {
    position: absolute;
    inset: 8px;
    z-index: 1;
    transform: rotate(calc((var(--volume) - 0.5) * 270deg));
  }

  .volume-indicator::before {
    content: '';
    position: absolute;
    top: 0;
    left: calc(50% - 1px);
    width: 2px;
    height: 0.4rem;
    border-radius: 1px;
    background: currentColor;
  }

  .volume-value {
    z-index: 1;
    font-size: var(--font-ui-small);
    font-weight: 600;
    line-height: 1;
  }

  /* ---- The bottom row, which the tab's keys are the right end of */

  .deck-foot {
    display: flex;
    align-items: center;
    /* (the tab's: its keys, and the room round them) */
    height: calc(var(--key) + 0.625rem);
    border-top: 1px solid var(--tint-border);
  }

  .deck-foot .settings {
    flex: none;
    width: var(--wide-key);
    margin: 0 0 0.125rem 0.625rem;
    color: var(--text-secondary);
  }

  /* (as far as the tab's keys) */
  .song-pads {
    flex: 1;
    min-width: 0;
    height: var(--key);
    margin: 0 calc(2.4 * var(--key) + var(--wide-key) + 0.875rem) 0.125rem 0.5rem;
  }
`
