/**
 * Zip files (src/js/utils/zip.ts). The properties: the CRC-32 is zlib's; any files written are read back as they were,
 * in order; and what is written reads as a zip to code that is not ours (Node's zlib, at the places the format says).
 * Seeded, so every run is the same. To look further:
 *   CHORDLESS_FUZZ_RUNS=2000 CHORDLESS_FUZZ_SEED=$RANDOM just test-node tests/zip.node.test.ts
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import zlib from 'node:zlib'
import * as fc from 'fast-check'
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
  it('has the CRC-32 of zlib, for any bytes', async () => {
    await fc.assert(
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

  it('writes files that zlib inflates, with the sizes and CRC-32 it finds', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(file, { maxLength: 4 }), async files => {
        const bytes = Buffer.from(await (await writeZip(files)).arrayBuffer())
        let at = 0
        for (const { name, data } of files) {
          assert.equal(bytes.readUInt32LE(at), 0x04034b50)
          const [method, crc] = [bytes.readUInt16LE(at + 8), bytes.readUInt32LE(at + 14)]
          const [packed, size] = [bytes.readUInt32LE(at + 18), bytes.readUInt32LE(at + 22)]
          const start = at + 30 + bytes.readUInt16LE(at + 26) + bytes.readUInt16LE(at + 28)
          assert.equal(
            text(bytes.subarray(at + 30, at + 30 + bytes.readUInt16LE(at + 26))),
            text(bytesOf(name))
          )
          const body = bytes.subarray(start, start + packed)
          const plain = method === 8 ? zlib.inflateRawSync(body) : body
          assert.deepEqual(new Uint8Array(plain), bytesOf(data))
          assert.deepEqual([size, crc], [plain.length, zlib.crc32(plain)])
          at = start + packed
        }
      }),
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

  it('reads only the list of a zip, then only the part an entry is in', async () => {
    const pads = Array.from({ length: 12 }, (_, n) => ({
      name: `${n}.mp3`,
      data: new Uint8Array(200_000).fill(n),
      compress: false,
    }))
    const file = await writeZip(pads)
    /** The sizes of the parts read, as the browser reads a file from the disk */
    const reads: number[] = []
    const watched = (blob: Blob) =>
      ({
        size: blob.size,
        slice: (from?: number, to?: number) => watched(blob.slice(from, to)),
        arrayBuffer: () => {
          reads.push(blob.size)
          return blob.arrayBuffer()
        },
      }) as Blob
    const zip = await readZip(watched(file))
    assert.ok(reads.reduce((sum, size) => sum + size, 0) < 70_000, `listing read ${reads}`)
    for (const [n, entry] of zip.entries.entries()) {
      reads.length = 0
      assert.deepEqual(await zip.read(entry), pads[n]?.data)
      assert.deepEqual(reads, [30, 200_000])
    }
  })

  it('finds the list of a zip with a comment after it', async () => {
    const bytes = new Uint8Array(
      await (await writeZip([{ name: 'a', data: 'hello' }])).arrayBuffer()
    )
    const comment = new Uint8Array(0xffff).fill(0x20)
    new DataView(bytes.buffer).setUint16(bytes.length - 2, comment.length, true)
    const zip = await readZip(new Blob([bytes, comment]))
    assert.equal(text(await zip.read(zip.entries[0] as never)), 'hello')
  })

  it('refuses what is not a zip file, and a local header that is not there', async () => {
    await assert.rejects(readZip(new Blob(['not a zip at all, just text'])), /Invalid ZIP/)
    const zip = await readZip(await writeZip([{ name: 'a', data: 'hello' }]))
    const entry = zip.entries[0]
    assert.ok(entry)
    await assert.rejects(zip.read({ ...entry, localHeaderOffset: 5 }), /local header/)
    await assert.rejects(zip.read({ ...entry, localHeaderOffset: 1e6 }), /local header/)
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
