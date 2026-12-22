import assert from 'node:assert/strict'

/** Fill one string in a JSON value to an exact UTF-8 byte boundary. */
export function fillJson(bytes: number, make: (text: string) => unknown): string {
  const room = bytes - Buffer.byteLength(JSON.stringify(make('')))
  const text = '海'.repeat(Math.floor(room / 3)) + 'x'.repeat(room % 3)
  assert.equal(Buffer.byteLength(JSON.stringify(make(text))), bytes)
  return text
}
