import { requestResult } from '../utils/idb.ts'

type Open = (name: string) => IDBOpenDBRequest

/** A stale wake-up must never recreate an erased library or upgrade one behind the page. */
export async function existing(open: Open, name: string, version: number) {
  const request = open(name)
  request.onupgradeneeded = () => request.transaction?.abort()
  const db = await requestResult(request).catch(() => undefined)
  if (db?.version !== version) {
    db?.close()
    return
  }
  /* v8 ignore next -- a newer build upgrading while a worker has this handle */
  db.onversionchange = () => db.close()
  return db
}
