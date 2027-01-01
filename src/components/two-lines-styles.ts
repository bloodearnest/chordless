import { css } from 'lit'

/** Two lines, one small over the other: what it is, over what it says (each cut short where there is no room) */
export const twoLinesStyles = css`
  .two-lines {
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 0.1rem;
    box-sizing: border-box;
    min-width: 0;
    padding: 0 0.5rem;
    font-size: var(--font-ui-small);
    line-height: 1.2;
    text-align: left;
  }
  .small,
  .line {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .small {
    font-size: 0.75rem;
    color: var(--text-secondary);
  }
`
