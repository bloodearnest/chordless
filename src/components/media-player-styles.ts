import { css } from 'lit'

/** The media player's own styles */
export const mediaPlayerStyles = css`
  :host {
    display: inline-block;
    position: relative;
    /*
     * The host is the size of the tab. What is off the page's edge (the tab or the player, whichever is away) is
     * cut off there: on a desktop there is more of the window beyond it. Nothing else is cut: a tooltip can stick out.
     */
    clip-path: inset(-100vh 0 -100vh -100vw);
    /* (its box does not take the pointer from the page while the tab is away) */
    pointer-events: none;
  }

  .tab,
  .player,
  app-modal {
    pointer-events: auto;
  }

  /* The tab and the player are both on the edge, and the one that is not wanted is slid off it. (It is hidden only when it has gone,
     but the other is there at once, to take the focus) */
  .tab,
  .player {
    transition:
      transform 0.2s ease-out,
      visibility 0s;
  }

  .tab[inert],
  .player[inert] {
    transform: translateX(100%);
    visibility: hidden;
    transition:
      transform 0.2s ease-in,
      visibility 0s 0.2s;
  }

  @media (prefers-reduced-motion: reduce) {
    .tab,
    .player,
    .tab[inert],
    .player[inert] {
      transition: none;
    }
  }

  /* (in the corner of the page, it has no edge at the bottom either) */
  .tab {
    display: flex;
    flex-direction: column;
    border-bottom: none;
    border-radius: 8px 0 0 0;
  }

  .tab-button {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    width: var(--player-button, 2.75rem);
    height: var(--player-button, 2.75rem);
    padding: 0;
  }

  .tab-button + .tab-button {
    border-top: 1px solid var(--tint-border);
  }

  .tab-button:disabled {
    opacity: 0.4;
  }

  /* (less tall than a finger, to leave the room to the song: it can be touched a little above and beside it too) */
  .expand {
    height: var(--player-handle, 2rem);
  }

  .expand::after {
    content: '';
    position: absolute;
    inset: -0.5rem 0 0 -0.5rem;
  }

  /* A phone on its side has little height, and the song's structure is above this: there it is a row (--player-tab, style.css) */
  @media (max-height: 30rem) {
    .tab {
      flex-direction: row;
    }

    .expand {
      width: var(--player-handle, 2rem);
      height: auto;
    }

    .tab-button + .tab-button {
      border-top: none;
      border-left: 1px solid var(--tint-border);
    }
  }

  .player {
    position: absolute;
    right: 0;
    bottom: 0;
    box-sizing: border-box;
    width: max-content;
    max-width: calc(min(100vw, var(--app-width, 100vw)) - 1rem);
    background: var(--player-bg, #34495e);
    border-radius: 10px 0 0 0;
    box-shadow: 0 2px 12px rgba(0, 0, 0, 0.35);
    color: var(--player-text, white);
    /* (what is said of a pad that did not load is longer than the player is wide) */
    --help-tooltip-max-width: 12rem;
    --help-tooltip-white-space: normal;
  }

  .title-bar {
    display: flex;
    align-items: stretch;
    justify-content: space-between;
    background: rgba(0, 0, 0, 0.2);
    border-radius: 10px 0 0 0;
    border-bottom: 1px solid rgba(255, 255, 255, 0.1);
  }

  .title-bar-content {
    /* (a long title is cut short: it does not widen the player) */
    flex: 1;
    width: 0;
    font-size: var(--font-ui);
    font-weight: 500;
    opacity: 0.8;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    padding: 0.25rem 0.5rem;
    display: flex;
    align-items: center;
  }

  .title-bar-buttons {
    display: flex;
    gap: 0;
    flex-shrink: 0;
  }

  .title-bar-button {
    width: 3rem;
    height: auto;
    border-radius: 0;
    border: none;
    border-left: 3px solid rgba(255, 255, 255, 0.1);
    background: transparent;
    color: var(--player-text, white);
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: var(--font-icon);
    opacity: 0.7;
    transition:
      opacity 0.2s,
      background 0.2s;
    padding: 0;
    line-height: 1;
  }

  .title-bar-button:hover {
    opacity: 1;
    background: rgba(255, 255, 255, 0.1);
  }

  .title-bar-button:active {
    background: rgba(255, 255, 255, 0.2);
  }

  .container {
    display: grid;
    grid-template-columns: auto 1px auto;
    grid-template-rows: auto auto;
    column-gap: 0.5rem;
    row-gap: 0.8rem;
    padding: 1rem;
  }

  .divider {
    grid-column: 2;
    grid-row: 1 / -1;
    width: 1px;
  }

  .led-display-section {
    grid-column: 1;
    grid-row: 1;
  }

  .play-stop-section {
    grid-column: 1;
    grid-row: 2;
  }

  .knobs-section {
    grid-column: 3;
    grid-row: 1;
    display: flex;
    height: 100%;
  }

  .toggles-section {
    grid-column: 3;
    grid-row: 2;
  }

  .transport-row {
    display: flex;
    align-items: center;
    gap: 0;
  }

  .cassette-buttons {
    display: flex;
    gap: 0;
    width: 100%;
    box-sizing: border-box;
  }

  .cassette-buttons .play-button {
    border-top-right-radius: 0;
    border-bottom-right-radius: 0;
  }

  .cassette-buttons .stop-button {
    border-top-left-radius: 0;
    border-bottom-left-radius: 0;
    margin-left: -2px;
  }

  .cassette-buttons .stop-button:not(:last-child) {
    border-top-right-radius: 0;
    border-bottom-right-radius: 0;
  }

  .cassette-buttons .led-button {
    border-top-left-radius: 0;
    border-bottom-left-radius: 0;
    margin-left: -2px;
  }

  .cassette-buttons .led-button.middle {
    border-top-right-radius: 0;
    border-bottom-right-radius: 0;
  }

  .toggles-section .cassette-buttons {
    gap: 1rem;
  }

  .toggles-section .cassette-buttons .led-button {
    border-radius: 4px;
    margin-left: 0;
  }

  .toggles-section .cassette-buttons .led-button.middle {
    border-radius: 4px;
  }

  .knobs-row {
    display: flex;
    align-items: stretch;
    gap: 1rem;
    height: 100%;
  }

  .led-display {
    display: grid;
    grid-template-columns: auto auto auto;
    gap: 0.1rem 0.5rem;
    background: #1a1a1a;
    border: 2px solid var(--player-text, white);
    border-radius: 4px;
    padding: 0.25rem 0.5rem;
    font-family: 'Courier New', monospace;
    box-shadow: inset 0 2px 4px rgba(0, 0, 0, 0.5);
    width: 100%;
    box-sizing: border-box;
    font-size: var(--font-icon);
    color: #00ff00;
    text-shadow:
      0 0 3px #00ff00,
      0 0 6px #00ff00;
  }

  .led-label {
    opacity: 0.5;
    text-align: right;
  }

  .led-value {
    text-align: center;
  }

  .led-value.pad-error {
    color: #ff5c5c;
    text-shadow:
      0 0 3px #ff5c5c,
      0 0 6px #ff5c5c;
    font-weight: 700;
  }

  .led-value.status-downloading {
    color: #ffd479;
    animation: pad-download-blink 1s linear infinite;
    font-weight: 700;
  }

  @keyframes pad-download-blink {
    0% {
      opacity: 1;
    }
    50% {
      opacity: 0.25;
    }
    100% {
      opacity: 1;
    }
  }

  .led-header {
    text-transform: uppercase;
    font-weight: 600;
  }

  .play-button {
    width: 5.4rem;
    height: 3.6rem;
    border-radius: 4px;
    border: 2px solid var(--player-text, white);
    background: transparent;
    color: var(--player-text, white);
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: var(--font-icon);
    line-height: 1;
    box-sizing: border-box;
    transition: all 0.2s;
    outline: none;
  }

  .play-button:active {
    background: rgba(255, 255, 255, 0.2);
  }

  .play-button.playing {
    background: rgba(0, 0, 0, 0.3);
    box-shadow: inset 0 2px 4px rgba(0, 0, 0, 0.5);
  }

  .play-button:disabled {
    cursor: not-allowed;
    background: transparent;
  }

  .play-button:disabled:active {
    background: transparent;
  }

  .play-button.playing:disabled {
    background: rgba(0, 0, 0, 0.3);
    box-shadow: inset 0 2px 4px rgba(0, 0, 0, 0.5);
  }

  .play-button.playing:disabled:active {
    background: rgba(0, 0, 0, 0.3);
    box-shadow: inset 0 2px 4px rgba(0, 0, 0, 0.5);
  }

  .stop-button {
    width: 5.4rem;
    height: 3.6rem;
    border-radius: 4px;
    border: 2px solid var(--player-text, white);
    background: transparent;
    color: var(--player-text, white);
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: var(--font-icon);
    line-height: 1;
    box-sizing: border-box;
    transition: all 0.2s;
    outline: none;
  }

  .stop-button:active {
    background: rgba(255, 255, 255, 0.2);
  }

  .stop-button:disabled {
    cursor: not-allowed;
    background: transparent;
  }

  .stop-button:disabled:active {
    background: transparent;
  }

  .toggle-button {
    width: 3.6rem;
    height: 3.6rem;
    border-radius: 50%;
    border: 2px solid var(--player-text, white);
    background: transparent;
    color: var(--player-text, white);
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: var(--font-icon);
    font-weight: 600;
    line-height: 1;
    box-sizing: border-box;
    transition: all 0.2s;
  }

  .toggle-button:active {
    background: rgba(255, 255, 255, 0.2);
  }

  .toggle-button.active {
    background: rgba(0, 0, 0, 0.3);
    box-shadow: inset 0 2px 4px rgba(0, 0, 0, 0.5);
  }

  .metronome-button {
    width: 3.6rem;
    height: 3.6rem;
    border-radius: 50%;
    border: 2px solid var(--player-text, white);
    background: transparent;
    color: var(--player-text, white);
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: var(--font-ui);
    line-height: 1;
    padding-left: 1.8rem;
    padding-bottom: 0.12rem;
    box-sizing: border-box;
    transition: all 0.2s;
  }

  .metronome-button:active {
    background: rgba(255, 255, 255, 0.2);
  }

  .metronome-button.active {
    background: rgba(0, 0, 0, 0.3);
    box-shadow: inset 0 2px 4px rgba(0, 0, 0, 0.5);
  }

  .split-button {
    width: 3.6rem;
    height: 3.6rem;
    border-radius: 50%;
    border: 2px solid var(--player-text, white);
    background: transparent;
    color: var(--player-text, white);
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: var(--font-icon);
    line-height: 1;
    box-sizing: border-box;
    transition: all 0.2s;
  }

  .split-button:active {
    background: rgba(255, 255, 255, 0.2);
  }

  .split-button.active {
    background: rgba(0, 0, 0, 0.3);
    box-shadow: inset 0 2px 4px rgba(0, 0, 0, 0.5);
  }

  .volume-knob {
    position: relative;
    width: 3.9rem;
    height: 3.9rem;
    border-radius: 50%;
    border: 2px solid var(--player-text, white);
    background: linear-gradient(135deg, rgba(255, 255, 255, 0.1) 0%, rgba(0, 0, 0, 0.2) 100%);
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    user-select: none;
    touch-action: none;
    box-sizing: border-box;
    transition: all 0.2s;
    box-shadow:
      inset 0 1px 2px rgba(255, 255, 255, 0.2),
      inset 0 -1px 2px rgba(0, 0, 0, 0.3);
  }

  .volume-knob.dragging {
    background: linear-gradient(135deg, rgba(255, 255, 255, 0.2) 0%, rgba(0, 0, 0, 0.1) 100%);
  }

  .volume-indicator {
    position: absolute;
    top: 0.25rem;
    width: 2px;
    height: 0.5rem;
    background: var(--player-text, white);
    border-radius: 1px;
    transform-origin: center 1.7rem; /* the knob's centre: half its height, less the top */
    transition: transform 0.1s;
  }

  .volume-value {
    font-size: var(--font-icon);
    font-weight: 600;
    color: var(--player-text, white);
    z-index: 1;
  }

  .led-button {
    width: 3.6rem;
    height: 3.6rem;
    border-radius: 4px;
    border: 2px solid var(--player-text, white);
    background: transparent;
    color: var(--player-text, white);
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    transition: all 0.2s;
    position: relative;
    outline: none;
  }

  .led-button:active {
    background: rgba(255, 255, 255, 0.2);
  }

  .led-button.active {
    background: rgba(0, 0, 0, 0.3);
    box-shadow: inset 0 2px 4px rgba(0, 0, 0, 0.5);
  }

  /* The transport is as wide as the display above, less the 2× button at its right edge,
     which reaches towards the click's buttons (it is a click setting) and away from Stop */
  .play-stop-section {
    display: flex;
    align-items: stretch;
  }

  .play-stop-section .cassette-buttons {
    flex: 1 1 0;
    min-width: 0;
  }

  .play-stop-section .cassette-buttons .play-button,
  .play-stop-section .cassette-buttons .stop-button {
    flex: 1 1 0;
    min-width: 0;
    width: auto;
  }

  .speed-button {
    flex: 0 0 3.6rem;
    margin-left: 1.1rem;
    margin-right: -0.75rem;
  }

  .speed-button:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .led-button {
    flex-direction: column;
    gap: 0.3rem;
  }

  .led-caption {
    font-size: var(--font-ui-small);
    font-weight: 600;
    line-height: 1;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    opacity: 0.8;
  }

  .led-light {
    width: 1.6rem;
    height: 1.6rem;
    border-radius: 50%;
    border: 1px solid var(--player-text, white);
    background: rgba(255, 255, 255, 0.1);
    transition: all 0.2s;
    box-shadow: inset 0 0 3px rgba(0, 0, 0, 0.3);
  }

  .led-light.pads-on {
    background: #27ae60;
    border-color: #27ae60;
    box-shadow:
      0 0 6px rgba(39, 174, 96, 0.8),
      inset 0 0 3px rgba(0, 0, 0, 0.3);
  }

  .led-light.click-on {
    background: #3498db;
    border-color: #3498db;
    box-shadow:
      0 0 6px rgba(52, 152, 219, 0.8),
      inset 0 0 3px rgba(0, 0, 0, 0.3);
  }

  .button-group {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.3rem;
  }

  .button-info {
    font-size: var(--font-icon);
    color: var(--player-text, white);
    opacity: 0.6;
    text-align: center;
  }

  .knob-column {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: space-evenly;
    width: 3.6rem;
    height: 100%;
  }

  .knob-label {
    font-size: var(--font-icon);
    font-weight: 600;
    color: var(--player-text, white);
    opacity: 0.7;
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  /* A phone: too narrow for the knobs beside the display, so it goes over them, and the song's own buttons are in two rows */
  @media (max-width: 30rem) {
    .container {
      grid-template-columns: minmax(0, 1fr) 1px auto;
      grid-template-rows: auto auto auto;
      padding: 0.75rem;
    }

    .led-display-section {
      grid-column: 1 / -1;
    }

    .divider {
      display: none;
    }

    .play-stop-section {
      grid-row: 2 / 4;
      flex-direction: column;
      justify-content: space-between;
    }

    .play-stop-section .cassette-buttons {
      flex: 0 0 auto;
    }

    .speed-button {
      flex: 0 0 auto;
      align-self: flex-end;
      margin: 0;
    }

    .knobs-section {
      grid-row: 2;
    }

    .toggles-section {
      grid-row: 3;
    }
  }
`
