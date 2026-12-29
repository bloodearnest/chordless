/** Song counts change much more often than the setlist list or the device status needs refreshing. */
export type ReportSongs = (done: number, total: number) => void

interface SongProgress {
  spaceId: string
  name: string
  done: number
  total: number
}

const visible = new Set<SongProgress>()
const listeners = new Set<() => void>()
const notify = () => {
  for (const listener of listeners) listener()
}

export function watchSongProgress(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function songProgress(spaceIds?: string[]): SongProgress[] {
  return [...visible].filter(item => !spaceIds || spaceIds.includes(item.spaceId))
}

/** Keep short checks quiet. A joined sync gets no counts of its own, so only the work appears. */
export async function trackSongSync(
  spaceId: string,
  name: string,
  work: (report: ReportSongs) => Promise<void>,
  delay = 600
): Promise<void> {
  const item = { spaceId, name, done: 0, total: 0 }
  let ready = false
  const show = () => {
    if (ready && item.total > 0) {
      visible.add(item)
      notify()
    }
  }
  const timer = setTimeout(() => {
    ready = true
    show()
  }, delay)
  try {
    await work((done, total) => {
      item.done = done
      item.total = total
      show()
    })
  } finally {
    clearTimeout(timer)
    if (visible.delete(item)) notify()
  }
}
