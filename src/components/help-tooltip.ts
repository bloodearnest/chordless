import { css, html, LitElement } from 'lit'

export class HelpTooltip extends LitElement {
  static override properties = {
    message: { type: String },
    _visible: { state: true },
  }

  declare message: string
  declare _visible: boolean

  _suppressNextClick: boolean

  constructor() {
    super()
    this.message = ''
    this._visible = false
    this._suppressNextClick = false
  }

  static override styles = css`
    :host {
      display: inline-flex;
      align-items: center;
      font-family: var(
        --help-tooltip-font,
        'Inter',
        'Segoe UI',
        system-ui,
        -apple-system,
        sans-serif
      );
      font-size: var(--font-ui-small);
      color: inherit;
    }

    .trigger {
      position: relative;
      display: inline-flex;
      align-items: center;
      gap: 0.15rem;
      cursor: help;
      outline: none;
      text-shadow: none;
      font-family: inherit;
      font-size: inherit;
      line-height: 1.1;
    }

    .trigger:focus-visible {
      outline: 1px solid rgba(255, 92, 92, 0.6);
      outline-offset: 2px;
      border-radius: 3px;
    }

    .tooltip {
      position: absolute;
      bottom: calc(100% + 0.35rem);
      left: 50%;
      background: rgba(0, 0, 0, 0.9);
      color: white;
      padding: 0.35rem 0.5rem;
      border-radius: 4px;
      font-size: calc(var(--font-ui-small) * 0.85);
      line-height: 1.3;
      /* (one line by default; a long message sets --help-tooltip-max-width and wraps) */
      width: max-content;
      max-width: var(--help-tooltip-max-width, none);
      white-space: var(--help-tooltip-white-space, nowrap);
      box-shadow: 0 4px 10px rgba(0, 0, 0, 0.35);
      /* (hidden, it takes no room: faded out, it still widened what it is in, and a phone's dialog scrolled sideways) */
      display: none;
      z-index: 10;
    }

    .tooltip::after {
      content: '';
      position: absolute;
      top: 100%;
      left: 50%;
      transform: translateX(-50%);
      border-width: 5px;
      border-style: solid;
      border-color: rgba(0, 0, 0, 0.9) transparent transparent transparent;
    }

    .tooltip.visible {
      display: block;
      transform: translate(-50%, -0.1rem);
      animation: appear 150ms ease;
    }

    @keyframes appear {
      from {
        opacity: 0;
        transform: translate(-50%, 0.2rem);
      }
    }
  `

  override render() {
    return html`
      <span
        class="trigger"
        tabindex="0"
        @pointerenter=${this._handlePointerEnter}
        @pointerleave=${this._handlePointerLeave}
        @focus=${this._handleFocus}
        @blur=${this._handleBlur}
        @pointerdown=${this._handlePointerDown}
        @click=${this._handleClick}
      >
        <slot></slot>
        <span class="tooltip ${this._visible ? 'visible' : ''}" role="tooltip">
          ${this.message}
        </span>
      </span>
    `
  }

  _handlePointerEnter(event: PointerEvent) {
    if (event.pointerType === 'mouse' || event.pointerType === '') {
      this._visible = true
    }
  }

  _handlePointerLeave(event: PointerEvent) {
    if (event.pointerType === 'mouse' || event.pointerType === '') {
      this._visible = false
    }
  }

  _handleFocus() {
    this._visible = true
  }

  _handleBlur() {
    this._visible = false
  }

  _handlePointerDown(event: PointerEvent) {
    if (event.pointerType === 'touch' || event.pointerType === 'pen') {
      event.preventDefault()
      this._visible = !this._visible
      this._suppressNextClick = true
    }
  }

  _handleClick(event: Event) {
    if (this._suppressNextClick) {
      event.preventDefault()
      event.stopPropagation()
      this._suppressNextClick = false
      return
    }
    this._visible = false
  }
}

customElements.define('help-tooltip', HelpTooltip)

declare global {
  interface HTMLElementTagNameMap {
    'help-tooltip': HelpTooltip
  }
}
