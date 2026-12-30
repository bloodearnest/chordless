/** Whether edit mode is on: it is <body>'s, for the stylesheet and every page to see. What a page shows for it is the page's */
export function isEditMode(): boolean {
  return document.body.classList.contains('edit-mode')
}

/** Turn edit mode on or off */
export function setBodyEditMode(on: boolean): void {
  document.body.classList.toggle('edit-mode', on)
  document.body.toggleAttribute('data-edit-mode', on)
}
