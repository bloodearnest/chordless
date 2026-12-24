/** The browser of a CI job, and the Ubuntu packages it needs, from a mirror that can stall (scripts/ci/install-browser.sh) */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

/** Run it with a fake npx, sudo and apt-get: the first `stalls` downloads never end by themselves */
function installFor({
  stalls = 0,
  packages = ['libaa1', 'fonts-tlwg-loma', 'xvfb'],
  mirrors = ['http://azure.archive.ubuntu.com/ubuntu/', 'http://archive.ubuntu.com/ubuntu/'],
  cached = null,
  cacheSuits = true,
}: {
  stalls?: number
  packages?: string[]
  mirrors?: string[]
  /** The packages in CI's cache; null where there is none to use (Chromium) */
  cached?: string[] | null
  /** Whether they fit together with what the runner has */
  cacheSuits?: boolean
} = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'install-browser-'))
  try {
    const log = join(dir, 'log')
    const count = join(dir, 'count')
    const list = join(dir, 'mirrors')
    const cache = join(dir, 'cache')
    const archives = join(dir, 'archives')
    mkdirSync(archives)
    if (cached?.length) mkdirSync(cache)
    for (const deb of cached ?? []) writeFileSync(join(cache, deb), '')
    writeFileSync(list, mirrors.map((mirror, i) => `${mirror}\tpriority:${i + 1}\n`).join(''))
    const fakes = {
      uname: 'echo Linux',
      npx: `if [ "$2" = install-deps ]; then printf '  %s\\n' ${packages.join(' ')}; else echo "npx $*" >>"${log}"; fi`,
      sudo: 'exec "$@"',
      'apt-get': `
        case "$*" in
          *Dir::State::lists=*) echo "install from the cache" >>"${log}"; exit ${cacheSuits ? 0 : 100} ;;
          *--download-only*)
            n=$(($(cat "${count}" 2>/dev/null || echo 0) + 1)); echo "$n" >"${count}"
            echo "download $n: \${*: -1}" >>"${log}"
            if [ "$n" -le ${stalls} ]; then exec sleep 30; fi
            touch "${archives}/new.deb" ;;
          *) echo "apt-get $1" >>"${log}" ;;
        esac`,
    }
    for (const [name, body] of Object.entries(fakes)) {
      writeFileSync(join(dir, name), `#!/usr/bin/env bash\n${body}\n`)
      chmodSync(join(dir, name), 0o755)
    }
    const ran = spawnSync('bash', ['scripts/ci/install-browser.sh', 'webkit', 'true'], {
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${dir}:${process.env.PATH}`,
        APT_TRY_SECONDS: '0.3',
        APT_MIRRORS: list,
        APT_ARCHIVES: archives,
        PACKAGES_DIR: cached ? cache : '',
      },
    })
    const did = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : []
    return {
      did,
      status: ran.status,
      out: ran.stdout,
      asks: readFileSync(list, 'utf8'),
      kept: existsSync(cache) ? readdirSync(cache) : [],
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test('downloads the packages the browser lacks, but for fonts and a display, and then installs them', () => {
  const { did, status, asks } = installFor()
  assert.match(asks, /azure/, 'the mirror that is nearest, while it does')
  assert.equal(status, 0)
  assert.deepEqual(did, ['apt-get update', 'download 1: libaa1', 'apt-get install'])
})

test('a download that stalls is cut short and asked of another mirror, and says so', () => {
  const { did, status, out, asks } = installFor({ stalls: 2 })
  assert.equal(asks, 'http://archive.ubuntu.com/ubuntu/\tpriority:2\n')
  assert.equal(status, 0)
  assert.deepEqual(did.slice(1), [
    'download 1: libaa1',
    'download 2: libaa1',
    'download 3: libaa1',
    'apt-get install',
  ])
  assert.match(out, /::warning::.*try 2 of 3/)
})

test('fails, with nothing half installed, when it stalls every time', () => {
  const { did, status } = installFor({ stalls: 3 })
  assert.notEqual(status, 0)
  assert.equal(did.includes('apt-get install'), false)
})

test('keeps the only mirror there is', () => {
  const { asks, status } = installFor({
    stalls: 1,
    mirrors: ['http://azure.archive.ubuntu.com/ubuntu/'],
  })
  assert.equal(status, 0)
  assert.match(asks, /azure/)
})

test('asks for nothing when the browser lacks nothing', () => {
  assert.deepEqual(installFor({ packages: ['fonts-unifont'] }).did, [])
})

test('installs what the cache has, and asks no mirror', () => {
  const { did, status } = installFor({ cached: ['old.deb'] })
  assert.equal(status, 0)
  assert.deepEqual(did, ['install from the cache'])
})

test('downloads the packages when those of the cache do not suit the runner, and keeps the new ones only', () => {
  const { did, status, kept } = installFor({ cached: ['old.deb'], cacheSuits: false })
  assert.equal(status, 0)
  assert.deepEqual(did, [
    'install from the cache',
    'apt-get update',
    'download 1: libaa1',
    'apt-get install',
  ])
  assert.deepEqual(kept, ['new.deb'])
})

test('keeps what it downloaded for a cache that has nothing yet, and nothing where there is no cache', () => {
  assert.deepEqual(installFor({ cached: [] }).kept, ['new.deb'])
  assert.deepEqual(installFor().kept, [])
})
