/**
 * What the Help page says, for the page being shown (Menu > Help). One scroll of short sections:
 * how to move around, what the buttons are, and what edit mode adds. Written by hand, so it needs
 * changing when the controls do. The words are in the catalogue (src/text/en.ts, `help-…`: page, section,
 * item); what stays here is the shape, and which picture goes with which item. Each page is a function, so
 * that an edit of the words in the dev editor shows the next time the page is opened.
 */

import { t } from '../text.ts'
import type { Route } from './router.ts'

/**
 * A control or a gesture: its name and what it does and, if there is something on screen to
 * show, a picture of it from the real app (`image`, a name in public/help/, taken by
 * `just help-images`). A gesture or a key has no picture, and shows just its name. `wide` is for
 * a picture of something large (a song's card, a panel), which has a line to itself.
 */
export interface HelpItem {
  image?: string
  wide?: boolean
  label: string
  text: string
}

export interface HelpSection {
  heading: string
  intro?: string
  items?: HelpItem[]
}

export interface HelpPage {
  /** The page's name: the menu says "Help: <title>", and the modal is headed by it */
  title: string
  /** What the page is for: a paragraph or two before the sections */
  intro: string[]
  sections: HelpSection[]
}

const home = (): HelpPage => ({
  title: t('menu-setlists'),
  intro: [t('help-home-intro-1')],
  sections: [
    {
      heading: t('help-home-finding-heading'),
      items: [
        {
          image: 'home-setlist',
          wide: true,
          label: t('help-home-finding-tap-label'),
          text: t('help-home-finding-tap-text'),
        },
        {
          label: t('help-home-finding-months-label'),
          text: t('help-home-finding-months-text'),
        },
        {
          label: t('help-home-finding-teams-label'),
          text: t('help-home-finding-teams-text'),
        },
      ],
    },
    {
      heading: t('help-home-new-heading'),
      items: [
        {
          image: 'home-create',
          label: t('help-home-new-create-label'),
          text: t('help-home-new-create-text'),
        },
        {
          label: t('help-home-new-email-label'),
          text: t('help-home-new-email-text'),
        },
        {
          label: t('help-home-new-link-label'),
          text: t('help-home-new-link-text'),
        },
      ],
    },
    {
      heading: t('help-home-ready-heading'),
      items: [
        {
          label: t('help-home-ready-offline-label'),
          text: t('help-home-ready-offline-text'),
        },
        {
          image: 'header-menu',
          label: t('help-home-ready-menu-label'),
          text: t('help-home-ready-menu-text'),
        },
      ],
    },
  ],
})

const importSong = (): HelpPage => ({
  title: t('menu-import'),
  intro: [t('help-import-intro-1')],
  sections: [
    {
      heading: t('help-import-ways-heading'),
      items: [
        {
          image: 'import-files',
          wide: true,
          label: t('help-import-ways-files-label'),
          text: t('help-import-ways-files-text'),
        },
        {
          image: 'import-paste',
          wide: true,
          label: t('help-import-ways-paste-label'),
          text: t('help-import-ways-paste-text'),
        },
        {
          label: t('help-import-ways-songselect-label'),
          text: t('help-import-ways-songselect-text'),
        },
        {
          image: 'import-email',
          wide: true,
          label: t('help-import-ways-email-label'),
          text: t('help-import-ways-email-text'),
        },
      ],
    },
    {
      heading: t('help-import-where-heading'),
      items: [
        {
          label: t('help-import-where-library-label'),
          text: t('help-import-where-library-text'),
        },
        {
          label: t('help-import-where-setlist-label'),
          text: t('help-import-where-setlist-text'),
        },
        {
          label: t('help-import-where-already-label'),
          text: t('help-import-where-already-text'),
        },
      ],
    },
  ],
})

const importSetlist = (): HelpPage => ({
  title: t('page-import-setlist'),
  intro: [t('help-import-setlist-intro-1')],
  sections: [
    {
      heading: t('help-import-setlist-send-heading'),
      items: [
        {
          label: t('help-import-setlist-send-forward-label'),
          text: t('help-import-setlist-send-forward-text'),
        },
        {
          label: t('help-import-setlist-send-reply-label'),
          text: t('help-import-setlist-send-reply-text'),
        },
      ],
    },
    {
      heading: t('help-import-setlist-check-heading'),
      items: [
        {
          label: t('help-import-setlist-check-details-label'),
          text: t('help-import-setlist-check-details-text'),
        },
        {
          label: t('help-import-setlist-check-songs-label'),
          text: t('help-import-setlist-check-songs-text'),
        },
        {
          label: t('help-import-setlist-check-missing-label'),
          text: t('help-import-setlist-check-missing-text'),
        },
        {
          label: t('help-import-setlist-check-same-date-label'),
          text: t('help-import-setlist-check-same-date-text'),
        },
      ],
    },
  ],
})

const device = (): HelpPage => ({
  title: t('menu-device'),
  intro: [t('help-device-intro-1')],
  sections: [
    {
      heading: t('help-device-before-heading'),
      items: [
        {
          label: t('help-device-before-open-label'),
          text: t('help-device-before-open-text'),
        },
        {
          label: t('help-device-before-check-label'),
          text: t('help-device-before-check-text'),
        },
      ],
    },
    {
      heading: t('help-device-rows-heading'),
      items: [
        {
          label: t('help-device-rows-sync-label'),
          text: t('help-device-rows-sync-text'),
        },
        {
          label: t('help-device-rows-install-label'),
          text: t('help-device-rows-install-text'),
        },
        {
          label: t('help-device-rows-version-label'),
          text: t('help-device-rows-version-text'),
        },
      ],
    },
    {
      heading: t('help-device-data-heading'),
      items: [
        {
          label: t('help-device-data-export-label'),
          text: t('help-device-data-export-text'),
        },
        {
          label: t('help-device-data-import-label'),
          text: t('help-device-data-import-text'),
        },
        {
          label: t('help-device-data-repair-label'),
          text: t('help-device-data-repair-text'),
        },
      ],
    },
  ],
})

const account = (): HelpPage => ({
  title: t('menu-account'),
  intro: [t('help-account-intro-1')],
  sections: [
    {
      heading: t('help-account-you-heading'),
      items: [
        {
          label: t('help-account-you-signin-label'),
          text: t('help-account-you-signin-text'),
        },
        {
          label: t('help-account-you-name-label'),
          text: t('help-account-you-name-text'),
        },
        {
          label: t('help-account-you-logout-label'),
          text: t('help-account-you-logout-text'),
        },
      ],
    },
    {
      heading: t('help-account-libraries-heading'),
      items: [
        {
          label: t('help-account-libraries-personal-label'),
          text: t('help-account-libraries-personal-text'),
        },
        {
          label: t('help-account-libraries-church-label'),
          text: t('help-account-libraries-church-text'),
        },
        {
          label: t('help-account-libraries-default-label'),
          text: t('help-account-libraries-default-text'),
        },
        {
          label: t('help-account-libraries-sync-label'),
          text: t('help-account-libraries-sync-text'),
        },
      ],
    },
    {
      heading: t('help-account-joining-heading'),
      items: [
        {
          label: t('help-account-joining-invite-label'),
          text: t('help-account-joining-invite-text'),
        },
        {
          label: t('help-account-joining-create-label'),
          text: t('help-account-joining-create-text'),
        },
      ],
    },
  ],
})

const church = (): HelpPage => ({
  title: t('page-church'),
  intro: [t('help-church-intro-1')],
  sections: [
    {
      heading: t('help-church-roles-heading'),
      items: [
        {
          label: t('help-church-roles-member-label'),
          text: t('help-church-roles-member-text'),
        },
        {
          label: t('help-church-roles-leader-label'),
          text: t('help-church-roles-leader-text'),
        },
        {
          label: t('help-church-roles-admin-label'),
          text: t('help-church-roles-admin-text'),
        },
      ],
    },
    {
      heading: t('help-church-admins-heading'),
      items: [
        {
          label: t('help-church-admins-invite-label'),
          text: t('help-church-admins-invite-text'),
        },
        {
          label: t('help-church-admins-person-label'),
          text: t('help-church-admins-person-text'),
        },
        {
          label: t('help-church-admins-teams-label'),
          text: t('help-church-admins-teams-text'),
        },
      ],
    },
    {
      heading: t('help-church-more-heading'),
      items: [
        {
          label: t('help-church-more-activity-label'),
          text: t('help-church-more-activity-text'),
        },
        {
          label: t('help-church-more-leave-label'),
          text: t('help-church-more-leave-text'),
        },
        {
          label: t('help-church-more-offline-label'),
          text: t('help-church-more-offline-text'),
        },
      ],
    },
  ],
})

const activity = (): HelpPage => ({
  title: t('page-church-activity'),
  intro: [t('help-activity-intro-1')],
  sections: [
    {
      heading: t('help-activity-using-heading'),
      items: [
        {
          label: t('help-activity-using-filter-label'),
          text: t('help-activity-using-filter-text'),
        },
        {
          label: t('help-activity-using-open-label'),
          text: t('help-activity-using-open-text'),
        },
        {
          label: t('help-activity-using-undo-label'),
          text: t('help-activity-using-undo-text'),
        },
      ],
    },
  ],
})

const overview = (): HelpPage => ({
  title: t('help-overview-title'),
  intro: [t('help-overview-intro-1'), t('help-overview-intro-2')],
  sections: [
    {
      heading: t('help-overview-getting-around-heading'),
      items: [
        {
          image: 'overview-card',
          wide: true,
          label: t('help-overview-getting-around-tap-a-song-label'),
          text: t('help-overview-getting-around-tap-a-song-text'),
        },
        {
          label: t('help-overview-getting-around-swipe-left-or-press-label'),
          text: t('help-overview-getting-around-swipe-left-or-press-text'),
        },
        {
          image: 'header-menu',
          label: t('help-overview-getting-around-menu-label'),
          text: t('help-overview-getting-around-menu-text'),
        },
      ],
    },
    {
      heading: t('help-overview-while-you-are-playing-heading'),
      items: [
        {
          image: 'overview-add-song',
          wide: true,
          label: t('help-overview-while-you-are-playing-add-song-label'),
          text: t('help-overview-while-you-are-playing-add-song-text'),
        },
      ],
    },
    {
      heading: t('help-overview-sharing-and-details-heading'),
      items: [
        {
          image: 'header-share',
          label: t('help-overview-sharing-and-details-share-label'),
          text: t('help-overview-sharing-and-details-share-text'),
        },
        {
          image: 'overview-print',
          wide: true,
          label: t('help-overview-sharing-and-details-print-label'),
          text: t('help-overview-sharing-and-details-print-text'),
        },
        {
          image: 'header-info',
          label: t('help-overview-sharing-and-details-information-label'),
          text: t('help-overview-sharing-and-details-information-text'),
        },
      ],
    },
    {
      heading: t('help-overview-changing-the-setlist-heading'),
      intro: t('help-overview-changing-the-setlist-intro'),
      items: [
        {
          image: 'header-edit',
          label: t('help-overview-changing-the-setlist-edit-label'),
          text: t('help-overview-changing-the-setlist-edit-text'),
        },
        {
          image: 'overview-card-edit',
          wide: true,
          label: t('help-overview-changing-the-setlist-a-song-in-edit-mode-label'),
          text: t('help-overview-changing-the-setlist-a-song-in-edit-mode-text'),
        },
        {
          label: t('help-overview-changing-the-setlist-note-label'),
          text: t('help-overview-changing-the-setlist-note-text'),
        },
        {
          image: 'overview-reorder',
          label: t('help-overview-changing-the-setlist-reorder-label'),
          text: t('help-overview-changing-the-setlist-reorder-text'),
        },
        {
          image: 'overview-key',
          label: t('help-overview-changing-the-setlist-key-label'),
          text: t('help-overview-changing-the-setlist-key-text'),
        },
        {
          image: 'overview-remove',
          label: t('help-overview-changing-the-setlist-remove-label'),
          text: t('help-overview-changing-the-setlist-remove-text'),
        },
      ],
    },
  ],
})

const song = (): HelpPage => ({
  title: t('help-song-title'),
  intro: [t('help-song-intro-1'), t('help-song-intro-2')],
  sections: [
    {
      heading: t('help-song-getting-around-heading'),
      items: [
        {
          label: t('help-song-getting-around-swipe-left-or-right-or-press-label'),
          text: t('help-song-getting-around-swipe-left-or-right-or-press-text'),
        },
        {
          label: t('help-song-getting-around-scroll-or-press-and-label'),
          text: t('help-song-getting-around-scroll-or-press-and-text'),
        },
        {
          image: 'header-menu',
          label: t('help-song-getting-around-menu-label'),
          text: t('help-song-getting-around-menu-text'),
        },
      ],
    },
    {
      heading: t('help-song-about-this-song-heading'),
      items: [
        {
          image: 'song-key',
          label: t('help-song-about-this-song-key-capo-and-tempo-label'),
          text: t('help-song-about-this-song-key-capo-and-tempo-text'),
        },
        {
          image: 'header-info',
          label: t('help-song-about-this-song-information-label'),
          text: t('help-song-about-this-song-information-text'),
        },
        {
          image: 'song-player',
          wide: true,
          label: t('help-song-about-this-song-player-label'),
          text: t('help-song-about-this-song-player-text'),
        },
      ],
    },
    {
      heading: t('help-song-edit-mode-heading'),
      intro: t('help-song-edit-mode-intro'),
      items: [
        {
          image: 'header-edit',
          label: t('help-song-edit-mode-edit-label'),
          text: t('help-song-edit-mode-edit-text'),
        },
      ],
    },
    {
      heading: t('help-song-edit-mode-each-section-of-the-heading'),
      intro: t('help-song-edit-mode-each-section-of-the-intro'),
      items: [
        {
          image: 'song-show',
          wide: true,
          label: t('help-song-edit-mode-each-section-of-the-show-label'),
          text: t('help-song-edit-mode-each-section-of-the-show-text'),
        },
        {
          image: 'song-collapse',
          label: t('help-song-edit-mode-each-section-of-the-collapse-label'),
          text: t('help-song-edit-mode-each-section-of-the-collapse-text'),
        },
      ],
    },
    {
      heading: t('help-song-edit-mode-the-bar-heading'),
      intro: t('help-song-edit-mode-the-bar-intro'),
      items: [
        {
          image: 'song-bar-show',
          label: t('help-song-edit-mode-the-bar-show-label'),
          text: t('help-song-edit-mode-the-bar-show-text'),
        },
        {
          image: 'song-bar-annotation',
          label: t('help-song-edit-mode-the-bar-annotation-label'),
          text: t('help-song-edit-mode-the-bar-annotation-text'),
        },
        {
          label: t('help-song-edit-mode-the-bar-structure-label'),
          text: t('help-song-edit-mode-the-bar-structure-text'),
        },
        {
          label: t('help-song-edit-mode-the-bar-version-label'),
          text: t('help-song-edit-mode-the-bar-version-text'),
        },
        {
          image: 'song-bar-capo',
          label: t('help-song-edit-mode-the-bar-capo-label'),
          text: t('help-song-edit-mode-the-bar-capo-text'),
        },
        {
          label: t('help-song-edit-mode-the-bar-instrument-label'),
          text: t('help-song-edit-mode-the-bar-instrument-text'),
        },
        {
          image: 'song-bar-pads',
          label: t('help-song-edit-mode-the-bar-pads-label'),
          text: t('help-song-edit-mode-the-bar-pads-text'),
        },
      ],
    },
    {
      heading: t('help-song-edit-mode-the-whole-song-heading'),
      intro: t('help-song-edit-mode-the-whole-song-intro'),
      items: [
        {
          image: 'song-settings',
          wide: true,
          label: t('help-song-edit-mode-the-whole-song-song-settings-label'),
          text: t('help-song-edit-mode-the-whole-song-song-settings-text'),
        },
        {
          label: t('help-song-edit-mode-the-whole-song-key-label'),
          text: t('help-song-edit-mode-the-whole-song-key-text'),
        },
        {
          label: t('help-song-edit-mode-the-whole-song-tempo-bpm-label'),
          text: t('help-song-edit-mode-the-whole-song-tempo-bpm-text'),
        },
        {
          label: t('help-song-edit-mode-the-whole-song-reset-label'),
          text: t('help-song-edit-mode-the-whole-song-reset-text'),
        },
      ],
    },
    {
      heading: t('help-song-edit-mode-chords-heading'),
      intro: t('help-song-edit-mode-chords-intro'),
      items: [
        {
          label: t('help-song-edit-mode-chords-tap-label'),
          text: t('help-song-edit-mode-chords-tap-text'),
        },
        {
          label: t('help-song-edit-mode-chords-save-label'),
          text: t('help-song-edit-mode-chords-save-text'),
        },
      ],
    },
    {
      heading: t('help-song-edit-mode-annotations-heading'),
      intro: t('help-song-edit-mode-annotations-intro'),
      items: [
        {
          image: 'song-annotation',
          wide: true,
          label: t('help-song-edit-mode-annotations-tap-label'),
          text: t('help-song-edit-mode-annotations-tap-text'),
        },
        {
          image: 'annotation-editor',
          wide: true,
          label: t('help-song-edit-mode-annotations-the-annotation-label'),
          text: t('help-song-edit-mode-annotations-the-annotation-text'),
        },
        {
          label: t('help-song-edit-mode-annotations-change-or-delete-an-annotation-label'),
          text: t('help-song-edit-mode-annotations-change-or-delete-an-annotation-text'),
        },
        {
          label: t('help-song-edit-mode-annotations-an-annotation-for-the-whole-song-label'),
          text: t('help-song-edit-mode-annotations-an-annotation-for-the-whole-song-text'),
        },
      ],
    },
  ],
})

const library = (): HelpPage => ({
  title: t('help-library-title'),
  intro: [t('help-library-intro-1')],
  sections: [
    {
      heading: t('help-library-finding-a-song-heading'),
      items: [
        {
          image: 'library-search',
          wide: true,
          label: t('help-library-finding-a-song-search-label'),
          text: t('help-library-finding-a-song-search-text'),
        },
        {
          label: t('help-library-finding-a-song-tap-a-song-label'),
          text: t('help-library-finding-a-song-tap-a-song-text'),
        },
      ],
    },
    {
      heading: t('help-library-getting-around-heading'),
      items: [
        {
          label: t('help-library-getting-around-swipe-label'),
          text: t('help-library-getting-around-swipe-text'),
        },
        {
          label: t('help-library-getting-around-scroll-label'),
          text: t('help-library-getting-around-scroll-text'),
        },
        {
          image: 'header-menu',
          label: t('help-library-getting-around-menu-label'),
          text: t('help-library-getting-around-menu-text'),
        },
        {
          image: 'header-info',
          label: t('help-library-getting-around-information-label'),
          text: t('help-library-getting-around-information-text'),
        },
      ],
    },
    {
      heading: t('help-library-add-heading'),
      items: [
        {
          label: t('help-library-add-label'),
          text: t('help-library-add-text'),
        },
      ],
    },
    {
      heading: t('help-library-edit-mode-heading'),
      intro: t('help-library-edit-mode-intro'),
      items: [
        {
          image: 'header-edit',
          label: t('help-library-edit-mode-edit-label'),
          text: t('help-library-edit-mode-edit-text'),
        },
      ],
    },
    {
      heading: t('help-library-edit-mode-the-song-heading'),
      items: [
        {
          image: 'library-key',
          wide: true,
          label: t('help-library-edit-mode-the-key-key-label'),
          text: t('help-library-edit-mode-the-key-key-text'),
        },
        {
          label: t('help-library-edit-mode-the-key-reset-label'),
          text: t('help-library-edit-mode-the-key-reset-text'),
        },
        {
          image: 'song-bar-show',
          label: t('help-library-edit-mode-the-song-show-label'),
          text: t('help-library-edit-mode-the-song-show-text'),
        },
      ],
    },
    {
      heading: t('help-library-edit-mode-each-section-of-the-heading'),
      intro: t('help-library-edit-mode-each-section-of-the-intro'),
      items: [
        {
          image: 'song-show',
          wide: true,
          label: t('help-library-edit-mode-each-section-of-the-show-label'),
          text: t('help-library-edit-mode-each-section-of-the-show-text'),
        },
        {
          image: 'song-collapse',
          label: t('help-library-edit-mode-each-section-of-the-collapse-label'),
          text: t('help-library-edit-mode-each-section-of-the-collapse-text'),
        },
      ],
    },
  ],
})

/** The help for the page the route shows, if there is some yet */
export function helpFor(route: Route | null | undefined): HelpPage | undefined {
  switch (route?.name) {
    case 'home':
      return home()
    case 'import-song':
      // (adding a lead sheet to one song is a page of its own, which says what to do)
      return 'songUuid' in route && route.songUuid ? undefined : importSong()
    case 'import-setlist':
      return importSetlist()
    case 'device':
      return device()
    case 'account':
      return account()
    case 'church':
      return church()
    case 'church-activity':
      return activity()
    case 'setlist':
    case 'share':
      return route.songIndex < 0 ? overview() : song()
    case 'songs':
      return library()
    default:
      return undefined
  }
}
