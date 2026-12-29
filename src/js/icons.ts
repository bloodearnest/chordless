/**
 * Icon library: the inner SVG of each icon, drawn by <app-icon> in a 24x24
 * viewBox as 2px outlines in the current colour.
 *
 * From Lucide 0.460.0 (https://lucide.dev), under its ISC licence:
 * Copyright (c) for portions of Lucide are held by Cole Bemis 2013-2022 as
 * part of Feather (MIT). All other copyright (c) for Lucide are held by
 * Lucide Contributors 2022.
 *
 * The keys are Chordless's names; the comment after each names its source icon.
 * The treble clef is Verovio’s Leipzig gClef (SIL OFL 1.1), with three lighter staff lines.
 */

import { leadSheetIcon } from './lead-sheet-icon.ts'

export const icons = {
  // Media controls
  play: '<polygon points="6 3 20 12 6 21 6 3" />', // play
  pause:
    '<rect x="14" y="4" width="4" height="16" rx="1" /><rect x="6" y="4" width="4" height="16" rx="1" />', // pause
  stop: '<rect width="18" height="18" x="3" y="3" rx="2" />', // square
  'skip-next': '<polygon points="5 4 15 12 5 20 5 4" /><line x1="19" x2="19" y1="5" y2="19" />', // skip-forward
  'skip-previous':
    '<polygon points="19 20 9 12 19 4 19 20" /><line x1="5" x2="5" y1="19" y2="5" />', // skip-back

  // UI controls
  settings:
    '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" /><circle cx="12" cy="12" r="3" />', // settings
  edit: '<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z" /><path d="m15 5 4 4" />', // pencil
  device: '<rect width="14" height="20" x="5" y="2" rx="2" ry="2" /><path d="M12 18h.01" />', // smartphone
  info: '<circle cx="12" cy="12" r="10" /><path d="M12 16v-4" /><path d="M12 8h.01" />', // info
  // Just the i, for a button that has its own circle: as tall as the icons beside it in the header
  // (the pencil, share), since a thin i drawn smaller made its circle look smaller than theirs
  'info-mark': '<path d="M12 20.5v-10.5" /><path d="M12 4h.01" />',
  close: '<path d="M18 6 6 18" /><path d="m6 6 12 12" />', // x
  menu: '<line x1="4" x2="20" y1="12" y2="12" /><line x1="4" x2="20" y1="6" y2="6" /><line x1="4" x2="20" y1="18" y2="18" />', // menu

  // Navigation
  'chevron-left': '<path d="m15 18-6-6 6-6" />', // chevron-left
  'chevron-right': '<path d="m9 18 6-6-6-6" />', // chevron-right
  'chevron-up': '<path d="m18 15-6-6-6 6" />', // chevron-up
  'chevron-down': '<path d="m6 9 6 6 6-6" />', // chevron-down
  'arrow-left': '<path d="m12 19-7-7 7-7" /><path d="M19 12H5" />', // arrow-left

  // Actions
  add: '<path d="M5 12h14" /><path d="M12 5v14" />', // plus
  remove: '<path d="M5 12h14" />', // minus
  check: '<path d="M20 6 9 17l-5-5" />', // check
  delete:
    '<path d="M3 6h18" /><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" /><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" /><line x1="10" x2="10" y1="11" y2="17" /><line x1="14" x2="14" y1="11" y2="17" />', // trash-2
  copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2" /><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />', // copy
  // One of several charts of a song: which version of it a setlist plays
  versions:
    '<path d="M20 7h-3a2 2 0 0 1-2-2V2" /><path d="M9 18a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h7l4 4v10a2 2 0 0 1-2 2Z" /><path d="M3 7.6v12.8A1.6 1.6 0 0 0 4.6 22h9.8" />', // files
  search: '<circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" />', // search
  share:
    '<circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><line x1="8.59" x2="15.42" y1="13.51" y2="17.49" /><line x1="15.41" x2="8.59" y1="6.51" y2="10.49" />', // share-2
  printer:
    '<path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" /><path d="M6 9V3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v6" /><rect x="6" y="14" width="12" height="8" rx="1" />', // printer
  // The square with an arrow rising from it, which is what iOS and iPadOS show for their share sheet (the three
  // joined circles above are Android's and the web's): used where the share sheet opens
  'share-up':
    '<path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" /><polyline points="16 6 12 2 8 6" /><line x1="12" x2="12" y1="2" y2="15" />', // share
  radio:
    '<path d="M4.9 19.1C1 15.2 1 8.8 4.9 4.9" /><path d="M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.5" /><circle cx="12" cy="12" r="2" /><path d="M16.2 7.8c2.3 2.3 2.3 6.1 0 8.5" /><path d="M19.1 4.9C23 8.8 23 15.1 19.1 19" />', // radio
  upload:
    '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" x2="12" y1="3" y2="15" />', // upload

  // Places in the app
  grid: '<rect width="7" height="7" x="3" y="3" rx="1" /><rect width="7" height="7" x="14" y="3" rx="1" /><rect width="7" height="7" x="14" y="14" rx="1" /><rect width="7" height="7" x="3" y="14" rx="1" />', // layout-grid
  calendar:
    '<path d="M8 2v4" /><path d="M16 2v4" /><rect width="18" height="18" x="3" y="4" rx="2" /><path d="M3 10h18" />', // calendar
  music:
    '<path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" />', // music
  'treble-clef': leadSheetIcon,
  // A song's structure and its annotation, in the bar under the song's header
  structure:
    '<path d="M10 12h11" /><path d="M10 18h11" /><path d="M10 6h11" /><path d="M4 10h2" /><path d="M4 6h1v4" /><path d="M6 18H4c0-1 2-2 2-3s-1-1.5-2-1" />', // list-ordered
  'annotation-add':
    '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /><path d="M12 7v6" /><path d="M9 10h6" />', // message-square-plus
  // How a song is shown: its lyrics (lines), its chords (a chord as written, in the text's colour), both (the chord over the lines)
  lyrics: '<path d="M15 12H3" /><path d="M17 18H3" /><path d="M21 6H3" />', // align-left
  chords:
    '<text x="0" y="17.5" fill="currentColor" stroke="none" font-size="15" font-weight="700" font-family="system-ui, sans-serif" letter-spacing="-0.5">C<tspan font-size="9.5" dy="-5.5">m7</tspan></text>',
  'lyrics-chords':
    '<text x="1" y="10" fill="currentColor" stroke="none" font-size="11" font-weight="700" font-family="system-ui, sans-serif">C<tspan font-size="7.5" dy="-3.5">m7</tspan></text><path d="M3 15.5h18" /><path d="M3 21h12" />',
  // Nothing of it: a section that is not shown
  hidden:
    '<path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49" /><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242" /><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143" /><path d="m2 2 20 20" />', // eye-off
  capo: '<path d="m20 7 1.7-1.7a1 1 0 0 0 0-1.4l-1.6-1.6a1 1 0 0 0-1.4 0L17 4v3Z" /><path d="m17 7-5.1 5.1" /><circle cx="11.5" cy="12.5" r=".5" fill="currentColor" /><path d="M6 12a2 2 0 0 0 1.8-1.2l.4-.9C8.7 8.8 9.8 8 11 8c2.8 0 5 2.2 5 5 0 1.2-.8 2.3-1.9 2.8l-.9.4A2 2 0 0 0 12 18a4 4 0 0 1-4 4c-3.3 0-6-2.7-6-6a4 4 0 0 1 4-4" /><path d="m6 16 2 2" />', // guitar
  pitch: '<circle cx="8" cy="18" r="4" /><path d="M12 18V2l7 4" />', // music-2
  // (drawn for Chordless: Lucide has none)
  'tuning-fork': '<path d="M8 2v7a4 4 0 0 0 8 0V2" /><path d="M12 13v9" />',
  bookmark: '<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z" />', // bookmark
  layers:
    '<path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z" /><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65" /><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65" />', // layers

  // Status
  'cloud-upload':
    '<path d="M12 13v8" /><path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242" /><path d="m8 17 4-4 4 4" />', // cloud-upload
  sun: '<circle cx="12" cy="12" r="4" /><path d="M12 2v2" /><path d="M12 20v2" /><path d="m4.93 4.93 1.41 1.41" /><path d="m17.66 17.66 1.41 1.41" /><path d="M2 12h2" /><path d="M20 12h2" /><path d="m6.34 17.66-1.41 1.41" /><path d="m19.07 4.93-1.41 1.41" />', // sun
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />', // moon
  clock: '<circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" />', // clock
  warning:
    '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" /><path d="M12 9v4" /><path d="M12 17h.01" />', // triangle-alert
  refresh:
    '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" /><path d="M21 3v5h-5" /><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" /><path d="M8 16H3v5" />', // refresh-cw
  help: '<circle cx="12" cy="12" r="10" /><path d="M9.09 9a3 3 0 0 1 5.82 1c0 2-3 3-3 3" /><path d="M12 17h.01" />', // circle-help
  ban: '<circle cx="12" cy="12" r="10" /><path d="m4.9 4.9 14.2 14.2" />', // ban
} satisfies Record<string, string>

/** The name of an icon in the library */
export type IconName = keyof typeof icons
