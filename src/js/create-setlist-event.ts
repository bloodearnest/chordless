/**
 * An empty space's "Create a setlist" was pressed (components/welcome-card.ts, components/empty-space.ts):
 * the home page opens its create form, for the space in view, as the + at the top does.
 */
export class CreateSetlistEvent extends Event {
  static readonly type = 'home:create-setlist'
  constructor() {
    super(CreateSetlistEvent.type, { bubbles: true, composed: true })
  }
}
