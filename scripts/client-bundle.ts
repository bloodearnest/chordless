// Stage the stamped client from a verified deploy. No channel points at these objects yet.
import { createHash } from 'node:crypto'
import { lstatSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { AwsClient } from 'aws4fetch'
import { calver, type Release, releases } from './client-release.ts'

export function clientBundle(dir: string) {
  // version.json also contains the Worker hash, which can change under the same client ID.
  const { client }: { client: Release } = JSON.parse(
    readFileSync(join(dir, 'version.json'), 'utf8')
  )
  if (!/^[a-f0-9]{64}$/.test(client.buildId) || !calver.test(client.version))
    throw new Error('Expected a stamped release')
  const files = new Map<string, Buffer>()
  for (const entry of readdirSync(dir, { recursive: true, encoding: 'utf8' }).sort()) {
    const name = entry.replaceAll('\\', '/')
    if (['version.json', '.assetsignore', '_headers'].includes(name)) continue
    const path = join(dir, entry)
    const stat = lstatSync(path)
    if (
      !/^[a-zA-Z0-9_./-]+$/.test(name) ||
      name.split('/').some(part => part.startsWith('.')) ||
      name === 'bundle.json' ||
      name === 'wrangler.json' ||
      (!stat.isFile() && !stat.isDirectory())
    )
      throw new Error(`Unexpected client file: ${name}`)
    if (stat.isFile()) files.set(name, readFileSync(path))
  }
  const label = `<meta name="chordless-release" content="${client.version} ${client.buildId}">`
  if (!files.get('index.html')?.includes(label) || !files.get('service-worker.js')?.length)
    throw new Error('Missing stamped shell or service worker')
  const inventory = Array.from(files, ([path, bytes]) => ({
    path,
    size: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  }))
  return {
    client,
    prefix: `releases/${client.buildId}/`,
    files,
    manifest: Buffer.from(JSON.stringify({ client, files: inventory })),
  }
}

type Send = (key: string, init: RequestInit) => Promise<Response>

export async function stageBundle(bundle: ReturnType<typeof clientBundle>, send: Send) {
  async function store(name: string, bytes: Buffer) {
    const key = bundle.prefix + name
    const put = await send(key, {
      method: 'PUT',
      headers: { 'If-None-Match': '*' },
      body: new Uint8Array(bytes),
    })
    await put.body?.cancel()
    // A retry or Worker-only deploy can reuse an object only if every byte matches.
    if (!put.ok && put.status !== 412) throw new Error(`PUT ${key}: ${put.status}`)
    const read = await send(key, { method: 'GET' })
    if (!read.ok) throw new Error(`GET ${key}: ${read.status}`)
    if (!bytes.equals(new Uint8Array(await read.arrayBuffer())))
      throw new Error(`Different bytes in R2: ${key}`)
  }
  const pending = bundle.files.entries()
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (const [path, bytes] of pending) await store(path, bytes)
    })
  )
  // A partial upload never gets a completion record.
  await store('bundle.json', bundle.manifest)
}

if (process.argv[1] === import.meta.filename) {
  const bundle = clientBundle('dist/client')
  const mode = process.argv[2]
  if (mode === 'stage') {
    if (!releases().some(record => isDeepStrictEqual(record, bundle.client)))
      throw new Error('Only a reserved client release can be staged')
    const {
      CLOUDFLARE_ACCOUNT_ID: account,
      RELEASES_ACCESS_KEY_ID: accessKeyId,
      RELEASES_SECRET_ACCESS_KEY: secretAccessKey,
    } = process.env
    if (!account || !/^[a-f0-9]{32}$/.test(account) || !accessKeyId || !secretAccessKey)
      throw new Error('Missing release bucket credentials or invalid account ID')
    const s3 = new AwsClient({
      accessKeyId,
      secretAccessKey,
      service: 's3',
      region: 'auto',
      retries: 3,
    })
    const base = `https://${account}.r2.cloudflarestorage.com/chordless-releases/`
    await stageBundle(bundle, (key, init) =>
      s3.fetch(base + key, { ...init, redirect: 'error', signal: AbortSignal.timeout(30000) })
    )
  } else if (mode !== 'check') throw new Error('Expected check or stage')
  console.log(`${mode}: ${bundle.files.size} files under ${bundle.prefix}`)
}
