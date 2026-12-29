import { requestResult } from '../utils/idb.ts'

/**
 * What the Downloads test page (`/downloads-test`, components/app-downloads-test.ts) tries: whether the browser lets
 * the app be given the Downloads folder, and tell what was downloaded while the person was on SongSelect
 * (docs/IMPORT_WIZARD.md, "Seeing what was downloaded: a trial"). It reads on the device, and sends nothing.
 */

/** A folder the person gave (TypeScript's DOM types leave out the parts that only Chromium has) */
export interface Folder {
  readonly name: string
  entries(): AsyncIterable<[string, FileSystemHandle]>
  queryPermission(options: { mode: 'read' }): Promise<PermissionState>
  requestPermission(options: { mode: 'read' }): Promise<PermissionState>
}

type Picker = (options: { id: string; startIn: string; mode: 'read' }) => Promise<Folder>

const picker = () => (window as Window & { showDirectoryPicker?: Picker }).showDirectoryPicker

export function canPickFolder(): boolean {
  return typeof picker() === 'function'
}

export async function pickDownloads(): Promise<Folder> {
  const pick = picker()
  if (!pick) throw new Error('This browser has no folder picker')
  return pick.call(window, { id: 'downloads', startIn: 'downloads', mode: 'read' })
}

// ---- what is kept from one visit to the next: in a local IndexedDB database of its own, as a folder can be kept nowhere else ----

const DB_NAME = 'downloads-test'
const STORE = 'kept'

async function inStore<T>(
  mode: IDBTransactionMode,
  act: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  const opening = indexedDB.open(DB_NAME, 1)
  opening.onupgradeneeded = () => opening.result.createObjectStore(STORE)
  const db = await requestResult(opening)
  try {
    return await requestResult(act(db.transaction(STORE, mode).objectStore(STORE)))
  } finally {
    db.close()
  }
}

/** The folder, and what is known of it from before */
export interface Kept {
  folder: Folder
  /** The names there before SongSelect was last opened from the page: a file with another is new */
  names: string[]
  /** The names there at the last look, which are those before at the next time SongSelect is opened */
  seen: string[]
  /** When SongSelect was opened (null: not yet) */
  since: number | null
}

export function keep(kept: Kept): Promise<IDBValidKey> {
  return inStore('readwrite', store => store.put(kept, 'folder'))
}

export function getKept(): Promise<Kept | undefined> {
  return inStore('readonly', store => store.get('folder'))
}

export function forget(): Promise<undefined> {
  return inStore('readwrite', store => store.delete('folder'))
}

// ---- looking ----

/** The files in the folder (not those in folders inside it), and how long finding them took */
export async function listFiles(
  folder: Folder
): Promise<{ files: Map<string, FileSystemFileHandle>; ms: number }> {
  const began = performance.now()
  const files = new Map<string, FileSystemFileHandle>()
  for await (const [name, handle] of folder.entries())
    if (handle.kind === 'file') files.set(name, handle as FileSystemFileHandle)
  return { files, ms: Math.round(performance.now() - began) }
}

const SONG_FILE = /\.(pdf|cho|chordpro|chopro|crd|pro|txt)$/i

/** A file that came since: by its name (it was not there), by its time, or both, as either may turn out not to be told right */
interface NewFile {
  /** Its name, or only its ending where it is not a kind of file a song comes in: that is nobody's business */
  name: string
  bytes: number
  time: number
  what: string
  byName: boolean
  byTime: boolean
}

interface Look {
  names: string[]
  songFiles: number
  listMs: number
  readMs: number
  fresh: NewFile[]
}

async function whatIsIn(file: File): Promise<string> {
  const start = await file.slice(0, 20_000).text()
  if (start.startsWith('%PDF-')) return 'a PDF'
  return /\{\s*(title|t)\s*:|ccli/i.test(start) ? 'a song' : 'text, not a song'
}

/** (a file's time can be in whole seconds, and so before the press it came after) */
const SLACK_MS = 2000

export async function lookFor(
  folder: Folder,
  { names, since }: Pick<Kept, 'names' | 'since'>
): Promise<Look> {
  const { files, ms: listMs } = await listFiles(folder)
  const before = new Set(names)
  const began = performance.now()
  const fresh: NewFile[] = []
  let songFiles = 0
  for (const [name, handle] of files) {
    const isSong = SONG_FILE.test(name)
    if (isSong) songFiles++
    const byName = !before.has(name)
    if (!isSong && !byName) continue
    const file = await handle.getFile()
    const byTime = since !== null && file.lastModified >= since - SLACK_MS
    if (!byName && !byTime) continue
    fresh.push({
      name: isSong ? name : `another file (${/\.\w+$/.exec(name)?.[0] ?? 'no ending'})`,
      bytes: file.size,
      time: file.lastModified,
      what: isSong ? await whatIsIn(file) : 'not looked in',
      byName,
      byTime,
    })
  }
  return {
    names: [...files.keys()],
    songFiles,
    listMs,
    readMs: Math.round(performance.now() - began),
    fresh,
  }
}

const clock = (time: number) => new Date(time).toLocaleTimeString('en-GB')
const yesNo = (is: boolean) => (is ? 'yes' : 'no')

/** The look as lines of the report */
export function describeLook({ names, songFiles, listMs, readMs, fresh }: Look): string {
  return [
    `${names.length} files, listed in ${listMs} ms; ${songFiles} PDFs or texts, looked at in ${readMs} ms; ${fresh.length} new`,
    ...fresh.map(
      ({ name, bytes, time, what, byName, byTime }) =>
        `  ${name}: ${bytes} bytes, ${clock(time)}, ${what}, new by name: ${yesNo(byName)}, by time: ${yesNo(byTime)}`
    ),
  ].join('\n')
}

// ---- the report: kept too, so that it goes on after the app is closed and opened again ----

const REPORT_KEY = 'chordless-downloads-test'

export function getReport(): string {
  return localStorage.getItem(REPORT_KEY) ?? ''
}

export function addToReport(line: string): string {
  const report = `${getReport()}${clock(Date.now())} ${line}\n`
  localStorage.setItem(REPORT_KEY, report)
  return report
}

export function clearReport(): void {
  localStorage.removeItem(REPORT_KEY)
}
