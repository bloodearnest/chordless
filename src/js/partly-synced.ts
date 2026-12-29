/**
 * Something could not be synced, and everything else was (docs/FORWARD_COMPATIBILITY.md): a song that waits for a choice, or one that this
 * version of the app cannot read. It is thrown at the end, to be told, and never stops what comes after it: one song that a newer app wrote
 * must not keep the edits of all the others on this device.
 */
export class PartlySynced extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PartlySynced'
  }
}

/** Do each in turn, and then throw the first that was only partly synced. Any other failure stops it, as it is of the connection or the account */
export async function eachThenTell(...steps: (() => Promise<void>)[]): Promise<void> {
  let left: PartlySynced | undefined
  for (const step of steps) {
    try {
      await step()
    } catch (error) {
      if (!(error instanceof PartlySynced)) throw error
      left ??= error
    }
  }
  if (left) throw left
}
