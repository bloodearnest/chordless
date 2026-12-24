/** The serialized production deploy reserves a number before any client can see it.
 * An annotated Git tag holds the record even if deployment fails. Never reuse a number. */
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { buildManifest } from './build-hash.ts'

type Manifest = ReturnType<typeof buildManifest>
export type Release = Manifest['client'] & { version: string; reservedAt: string; commit: string }

export function allocate(
  client: Manifest['client'],
  history: Release[],
  commit: string,
  now: Date
): Release {
  const reservedAt = now.toISOString()
  const prefix = reservedAt.slice(0, 10).replaceAll('-', '.') + '.'
  let last = 0
  for (const release of history) {
    if (release.buildId === client.buildId) return release
    if (release.version.startsWith(prefix))
      last = Math.max(last, Number(release.version.slice(prefix.length)))
  }
  return { ...client, version: prefix + (last + 1), reservedAt, commit }
}

function git(...args: string[]) {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }).trim()
}

function pushTag(name: string, message: string) {
  git(
    '-c',
    'user.name=github-actions[bot]',
    '-c',
    'user.email=41898282+github-actions[bot]@users.noreply.github.com',
    'tag',
    '--cleanup=whitespace', // Keep the Markdown headings in the annotation.
    '-a',
    name,
    '-m',
    message
  )
  // A stale checkout or competing allocation fails rather than overwriting a tag.
  git('-c', 'credential.helper=!gh auth git-credential', 'push', 'origin', 'refs/tags/' + name)
}

const sections = ['New', 'Improved', 'Fixed']

export function groupNotes(entries: { file: string; text: string }[], draft = false): string {
  const groups = new Map(sections.map(section => [section, [] as string[]]))
  for (const { file, text } of entries) {
    const [heading, ...lines] = text.trim().split(/\r?\n/)
    const group = groups.get(heading.replace(/^## /, ''))
    const paragraph = lines.join('\n').trim()
    if (!heading.startsWith('## ') || !group || !paragraph || /\n\s*\n|^#/m.test(paragraph))
      throw new Error(`${file}: expected ## New, ## Improved or ## Fixed and one paragraph`)
    group.push(`- ${paragraph.replace(/\s*\n\s*/g, ' ')}`)
  }
  return Array.from(groups)
    .filter(([, items]) => draft || items.length)
    .map(([heading, items]) => `## ${heading}\n\n${items.join('\n')}`.trimEnd())
    .join('\n\n')
}

// Compare the two trees so a note added and reverted before promotion disappears.
// A failed reservation never moves the starting point.
function releaseNotes(previous: string | undefined, candidate?: string) {
  const target = candidate ? `refs/tags/published/${candidate}` : 'HEAD'
  const path = 'release-notes/*.md'
  const entries = previous
    ? git(
        'diff',
        '--diff-filter=A',
        '--name-only',
        '-z',
        `refs/tags/published/${previous}`,
        target,
        '--',
        path
      )
    : git('ls-tree', '-r', '-z', '--name-only', target, '--', 'release-notes/')
  return groupNotes(
    entries
      .split('\0')
      .filter(file => file.endsWith('.md'))
      .map(file => ({
        file,
        text: git('show', `${target}:${file}`),
      })),
    candidate !== undefined
  )
}

// Stable can skip many publications. Anchor both ends to the commits that passed
// smoke, even if the current checkout already contains later changes.
function stableDraft(previous: string, candidate: string) {
  const published = new Set(publishedVersions())
  for (const version of [previous, candidate])
    if (!published.has(version))
      throw new Error(
        `Expected a published client version, got ${version}. Fetch release tags first.`
      )
  const from = `refs/tags/published/${previous}`
  const to = `refs/tags/published/${candidate}`
  const base = git('rev-parse', `${from}^{commit}`)
  if (git('merge-base', from, to) !== base)
    throw new Error(`${candidate} does not descend from ${previous}`)
  if (git('rev-parse', `${to}^{commit}`) === base) return 'No changes since the previous release.'

  const notes = releaseNotes(previous, candidate)
  const changes = git(
    'log',
    '--first-parent',
    '--reverse',
    '--format=- [ ] %s (%h)',
    `${from}..${to}`
  )
  return [
    `# Chordless ${candidate} (draft)`,
    notes,
    `## Review changes since ${previous}`,
    'Summarise user-facing changes under New, Improved or Fixed. Omit reverted and internal changes. Remove this checklist before publishing.',
    changes,
  ]
    .filter(Boolean)
    .join('\n\n')
}

function publish(release: Release) {
  if (!calver.test(release.version)) throw new Error('Missing client version')
  const published = publishedVersions()
  if (published.includes(release.version)) return
  const notes = releaseNotes(published[0])
  pushTag(
    `published/${release.version}`,
    [`Chordless ${release.version}`, notes].filter(Boolean).join('\n\n')
  )
}

const tag = 'client/'
export const calver = /^\d{4}\.\d{2}\.\d{2}\.[1-9]\d*$/

// Publication order can differ from reservation order when a build is retried.
export function publishedVersions(): string[] {
  const lines = git(
    'for-each-ref',
    '--sort=-version:refname',
    '--sort=-taggerdate',
    '--format=%(objecttype) %(refname:strip=3)',
    'refs/tags/published/'
  )
  if (!lines) return []
  return lines.split('\n').map(line => {
    const [type, version] = line.split(' ')
    if (type !== 'tag' || !calver.test(version)) throw new Error('Invalid publication tag: ' + line)
    return version
  })
}

export function releases(): Release[] {
  const lines = git(
    'for-each-ref',
    '--format=%(refname:strip=3) %(contents:subject)',
    'refs/tags/client/'
  )
  if (!lines) return []
  return lines.split('\n').map(line => {
    const version = line.split(' ')[0]
    const record: Release = JSON.parse(line.slice(version.length + 1))
    if (
      !calver.test(version) ||
      record.version !== version ||
      !Number.isSafeInteger(record.apiMajor) ||
      record.apiMajor < 1 ||
      !/^[a-f0-9]{64}$/.test(record.buildId)
    ) {
      throw new Error(`Invalid client release record for ${version}`)
    }
    return record
  })
}

/** Attach the label to the installed shell. The client ID identifies the payload
 * before stamping, so a retry can look it up without knowing the label first. */
function stamp(dir: string, manifest: Manifest, release: Release) {
  if (
    !calver.test(release.version) ||
    !/^[a-f0-9]{64}$/.test(release.buildId) ||
    release.buildId !== manifest.client.buildId
  )
    throw new Error('Invalid client release')
  const index = join(dir, 'index.html')
  const html = readFileSync(index, 'utf8')
  if (!html.includes('</head>') || html.includes('name="chordless-release"'))
    throw new Error('Expected an unstamped app shell')
  const meta = `<meta name="chordless-release" content="${release.version} ${release.buildId}">`
  writeFileSync(index, html.replace('</head>', meta + '</head>'))
  writeFileSync(join(dir, 'version.json'), JSON.stringify({ ...manifest, client: release }) + '\n')
}

if (process.argv[1] === import.meta.filename) {
  const mode = process.argv[2]
  if (mode === 'draft') {
    console.log(stableDraft(process.argv[3], process.argv[4]))
  } else if (mode === 'notes') {
    console.log(releaseNotes(publishedVersions()[0]) || 'No new release notes.')
  } else {
    stampRelease(mode)
  }
}

function stampRelease(mode: string) {
  const dir = 'dist/client'
  const manifest: Manifest = JSON.parse(readFileSync(join(dir, 'version.json'), 'utf8'))
  if (mode === 'published') {
    publish(manifest.client as Release)
  } else {
    if (mode !== 'deploy' && mode !== 'preview') throw new Error('Expected deploy or preview')
    const history = mode === 'deploy' ? releases() : []
    const release = allocate(manifest.client, history, git('rev-parse', 'HEAD'), new Date())
    stamp(dir, manifest, release)
    if (mode === 'deploy' && !history.includes(release))
      pushTag(tag + release.version, JSON.stringify(release))
    console.log(release.version)
  }
}
