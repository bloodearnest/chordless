/**
 * Telling the person of songs changed in two places (docs/SONG_CLASH.md): once for each new set, and not at every sync, which
 * finds the same ones again until they are chosen over. A song is new to be told of when it was not among those last told of,
 * or when the library's version of it is not the one then; one that was chosen over is forgotten, so that it is told of again if
 * it clashes again.
 */
import type { ToastOptions } from '../../components/app-toast.ts'
import { buildUrl } from '../app/router.ts'
import { t } from '../text.ts'

/** A song that waits for a choice, as the toast needs it */
export interface ClashedSong {
  uuid: string
  title: string
  /** The library's version when the clash was found */
  version: number
}

export class ClashTelling {
  readonly #told = new Map<string, Set<string>>()

  /** Whether any of the songs that wait in this space has not been told of: and what is waiting is now what has been told */
  isNews(spaceId: string, waiting: ClashedSong[]): boolean {
    const was = this.#told.get(spaceId) ?? new Set<string>()
    const now = new Set(waiting.map(song => `${song.uuid}@${song.version}`))
    this.#told.set(spaceId, now)
    return [...now].some(key => !was.has(key))
  }

  /** A sync of the space finished, with nothing waiting: whatever clashes next is told of */
  forget(spaceId: string): void {
    this.#told.delete(spaceId)
  }
}

/** What to say of the songs that wait, and the action: to the song's page if it is one, to the list of them if more */
export function clashToast(
  waiting: ClashedSong[],
  go: (url: string) => void
): [message: string, options: ToastOptions] {
  const one = waiting.length === 1 ? waiting[0] : null
  return [
    t('toast-song-clash', { count: waiting.length, title: one?.title ?? '' }),
    {
      action: {
        label: t('action-song-clash-choose'),
        run: () =>
          go(buildUrl(one ? { name: 'song-clash', songUuid: one.uuid } : { name: 'song-clash' })),
      },
    },
  ]
}
