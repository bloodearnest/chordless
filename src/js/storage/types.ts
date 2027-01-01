/**
 * The pad sets' storage (docs/STORAGE_API.md): where a library's pad audio is kept (library-pads.ts, on Chordless).
 */

/** A set of pad audio files, one for each key (`pad-keys.ts`) */
export interface PadSetEntry {
  ref: string
  name: string
  /** When the set last changed, by the backend's clock; what the device's copy is checked against */
  modified: string | null
}

/** One file of a pad set */
export interface PadFileEntry {
  ref: string
  name: string
  /** The key the file was stored for, if the backend was told (otherwise it is in the name) */
  padKey: string | null
  type: string
  size: number
}

/**
 * The pad sets: audio the user uploads, one set per folder. A library keeps its own. They are large, so the Worker streams them and keeps nothing.
 */
export interface PadStorage {
  /** Publish a whole set. `read` gives a key's audio, and is asked for one when the one before it has been sent */
  replaceSet?(
    name: string,
    read: (key: string) => Promise<Uint8Array<ArrayBuffer>>,
    progress?: (done: number, total: number) => void
  ): Promise<string>
  listSets(): Promise<PadSetEntry[]>
  /** The set of this name, made if there is none, and marked as changed */
  ensureSet(name: string): Promise<string>
  /** The files of a set (none, for a set that is not there) */
  listFiles(setRef: string): Promise<PadFileEntry[]>
  addFile(setRef: string, padKey: string, audio: Blob): Promise<void>
  /** Put every file of a set in the bin, and leave the set */
  trashFiles(setRef: string): Promise<void>
  read(fileRef: string): Promise<ArrayBuffer>
  /** A file's audio as it arrives, for passing on without holding it (the team service) */
  readStream(fileRef: string): Promise<ReadableStream<Uint8Array>>
}
