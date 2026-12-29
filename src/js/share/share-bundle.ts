/**
 * What a share carries (docs/SHARING.md): one setlist with its charts, and nothing about the space. The Worker makes it
 * (worker/src/shares.ts); this is its shape on the device, once the receiver has put it together.
 */

import type { SharedChartAnnotation } from '../data-types.ts'

export interface ShareSong {
  deletedChart?: boolean
  title: string
  /** The key this setlist plays it in */
  key: string | null
  tempo: number | null
  notes: string
  /** The chart's text, including this setlist's edits to it */
  chordpro: string
  /** The annotations on the chart shared with everyone (docs/ANNOTATIONS.md); left out when there are none */
  annotations?: SharedChartAnnotation[]
}

export interface ShareBundle {
  /** YYYY-MM-DD */
  expires: string
  /**
   * The sharer's setlist id, so a recipient who later joins the space can tell this is a
   * setlist they now have. A random id that gives no access. Absent in older shares.
   */
  setlistId?: string
  setlist: {
    date: string
    time: string
    type: string
    name: string
    /** The leader's name (the format's name for it from before leaders were people) */
    owner: string
    /** The leader's note on the whole setlist; left out when there is none */
    note?: string
    songs: ShareSong[]
  }
}

/** Whether a share has ended: `today` is a YYYY-MM-DD, and the day of `expires` still counts */
export function isExpired(expires: string, today: string): boolean {
  return today > expires
}
