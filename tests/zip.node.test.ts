/**
 * Zip files (src/js/utils/zip.ts). The properties: the CRC-32 is zlib's; any files written are read back as they were,
 * in order; and the other zip reader in the app (the `.mxl` one, src/js/mxl.ts, written apart from this) reads what
 * this one writes. Seeded, so every run is the same. To look further:
 *   CHORDLESS_FUZZ_RUNS=2000 CHORDLESS_FUZZ_SEED=$RANDOM just test-node tests/zip.node.test.ts
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import zlib from 'node:zlib'
import fc from 'fast-check'
import { readMxl } from '../src/js/mxl.ts'
import { crc32, readZip, writeZip } from '../src/js/utils/zip.ts'

const params = {
  numRuns: Number(process.env.CHORDLESS_FUZZ_RUNS ?? 100),
  seed: Number(process.env.CHORDLESS_FUZZ_SEED ?? 20261211),
}

/** Bytes that compress (text, repeats) and bytes that do not (random) */
const data = fc.oneof(
  fc.uint8Array({ maxLength: 2000 }),
  fc.string({ unit: 'grapheme', maxLength: 300 }),
  fc
    .tuple(fc.string({ minLength: 1, maxLength: 8 }), fc.integer({ min: 1, max: 3000 }))
    .map(([text, times]) => text.repeat(times))
)
const file = fc.record(
  {
    name: fc.string({ unit: 'grapheme', minLength: 1, maxLength: 40 }),
    data,
    compress: fc.boolean(),
  },
  { requiredKeys: ['name', 'data'] }
)
const bytesOf = (data: Uint8Array | string) =>
  typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data)

const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

describe('zip files', () => {
  it('has the CRC-32 of zlib, for any bytes', () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 1000 }), bytes => {
        assert.equal(crc32(bytes), zlib.crc32(bytes))
      }),
      { ...params, numRuns: params.numRuns * 10 }
    )
  })

  it('reads back any files it wrote, in order, stored or deflated as they should be', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(file, { maxLength: 6 }), async files => {
        const zip = await readZip(await writeZip(files))
        assert.deepEqual(
          zip.entries.map(entry => entry.fileName),
          files.map(each => each.name)
        )
        for (const [n, entry] of zip.entries.entries()) {
          const wrote = files[n] as (typeof files)[number]
          const plain = bytesOf(wrote.data)
          assert.deepEqual(await zip.read(entry), plain)
          assert.equal(entry.uncompressedSize, plain.length)
          // (deflated only when asked, and only when it is smaller)
          assert.ok(entry.compression === 0 || entry.compressedSize < plain.length)
          if (wrote.compress === false) assert.equal(entry.compression, 0)
        }
      }),
      params
    )
  })

  it('writes what the .mxl reader reads', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(file, { maxLength: 4 }),
        fc.string({ unit: 'grapheme', maxLength: 500 }),
        fc.boolean(),
        async (others, score, compress) => {
          const container = `<container><rootfiles><rootfile full-path="scores/the score.xml"/></rootfiles></container>`
          const files = [
            ...others.filter(each => !/\.(xml|musicxml)$/i.test(each.name)),
            { name: 'META-INF/container.xml', data: container, compress },
            { name: 'scores/the score.xml', data: score, compress },
          ]
          const bytes = new Uint8Array(await (await writeZip(files)).arrayBuffer())
          // (the .mxl reader drops a byte order mark, as a score's text has none)
          assert.equal(await readMxl(bytes), score.replace(/^\uFEFF/, ''))
        }
      ),
      params
    )
  })

  it('has the CRC-32 that zip tools have', () => {
    assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926)
    assert.equal(crc32(new Uint8Array()), 0)
  })

  it('reads back what it wrote, in order, with names that are not ASCII', async () => {
    const big = 'la la la '.repeat(2000)
    const zip = await readZip(
      await writeZip([
        { name: 'manifest.json', data: '{"a":1}' },
        { name: 'songs/Ünïcode – song.cho', data: big },
        { name: 'pads/set/C.mp3', data: new Uint8Array([1, 2, 3, 4, 5]), compress: false },
        { name: 'empty.txt', data: '' },
      ])
    )
    assert.deepEqual(
      zip.entries.map(entry => entry.fileName),
      ['manifest.json', 'songs/Ünïcode – song.cho', 'pads/set/C.mp3', 'empty.txt']
    )
    assert.equal(text(await zip.read(zip.entries[0] as never)), '{"a":1}')
    assert.equal(text(await zip.read(zip.entries[1] as never)), big)
    assert.deepEqual([...(await zip.read(zip.entries[2] as never))], [1, 2, 3, 4, 5])
    assert.equal((await zip.read(zip.entries[3] as never)).length, 0)
  })

  it('deflates what shrinks, and stores what does not or was asked not to', async () => {
    const distinct = Uint8Array.from({ length: 64 }, (_, i) => i)
    const zip = await readZip(
      await writeZip([
        { name: 'text', data: 'x'.repeat(1000) },
        { name: 'distinct', data: distinct },
        { name: 'asked', data: 'y'.repeat(1000), compress: false },
      ])
    )
    const [shrunk, kept, asked] = zip.entries
    assert.equal(shrunk?.compression, 8)
    assert.ok((shrunk?.compressedSize ?? 0) < 100)
    assert.equal(kept?.compression, 0)
    assert.equal(asked?.compression, 0)
    assert.equal(asked?.compressedSize, 1000)
  })

  it('refuses what is not a zip file, and a local header that is not there', async () => {
    await assert.rejects(readZip(new Blob(['not a zip at all, just text'])), /Invalid ZIP/)
    const zip = await readZip(await writeZip([{ name: 'a', data: 'hello' }]))
    const entry = zip.entries[0]
    assert.ok(entry)
    await assert.rejects(zip.read({ ...entry, localHeaderOffset: 5 }), /local header/)
    await assert.rejects(zip.read({ ...entry, compression: 12 }), /compression method/)
  })

  it('refuses more files than one zip can list', async () => {
    const many = Array.from({ length: 0x10000 }, (_, n) => ({
      name: `f${n}`,
      data: '',
      compress: false,
    }))
    await assert.rejects(writeZip(many), /Too much for one ZIP/)
  })

  it('puts the time the file is given in the headers', async () => {
    const blob = await writeZip([{ name: 'a', data: 'x' }], new Date(2026, 9, 19, 21, 36, 10))
    const view = new DataView(await blob.arrayBuffer())
    assert.equal(view.getUint16(10, true), (21 << 11) | (36 << 5) | 5)
    assert.equal(view.getUint16(12, true), ((2026 - 1980) << 9) | (10 << 5) | 19)
  })
})
