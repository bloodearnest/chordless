/** Made by `just openapi` from the Worker's contracts (scripts/api-types.ts): do not change it by hand */

/** What the contracts name */
export interface Schemas {
  ApiError: { error: string }
  InternalError: { error: string; message: string }
  PersonalSetlist: {
    setlistId: string
    date: string
    time: string
    type: string
    name: string
    leaderId: string | null
    leaderName: string | null
    createdBy: string | null
    createdAt: string
    body: Record<string, unknown>
    songs: {
      songUuid: string
      songId: string
      title: string
      ccli: string | null
      key: string | null
      tempo: number | null
      notes: string
      annotations: unknown[]
      extra: Record<string, unknown>
    }[]
    version: number
    modifiedAt: string
  }
  PersonalOverlays: {
    version: number
    body: {
      settings: {
        musician_type?: string | null
        section_defaults?: string | null
        enable_capo?: string | null
        enabled_capo?: string | null
        enable_pitch?: string | null
        pitch?: string | null
        tuning?: string | null
        chord_tint?: string | null
        chart_colours_light?: string | null
        chart_colours_dark?: string | null
        'use-nashville'?: string | null
        'nashville-minor'?: string | null
        'use-unicode-accidentals'?: string | null
        'note-names'?: string | null
        'lead-sheet-real-book'?: string | null
      }
      setlists: Record<string, Record<string, unknown>>
      songs: Record<string, Record<string, unknown>>
    }
  }
  LibrarySong: {
    songId: string
    title: string
    ccli: string | null
    key: string | null
    licence: string | null
    isDefault: boolean
    variantOf: string | null
    variantLabel: string
    importSource: string | null
    generator: number | null
    detection: Record<string, unknown> | null
    form: Record<string, unknown> | null
    songUuid: string
    hasScore: boolean | null
    contentHash: string | null
    fileRef: null
    version: number
    modifiedAt: string
    deletedAt?: string
  }
  SongCreator: { songUuid: string; at: string | null; by: string | null }
  SongBundle: {
    format: 1
    chordpro: string
    musicxml: string | null
    base?: string
    editedFrom?: string
    baseMusicxml?: string
  }
  SavedSong: { song: Schemas['LibrarySong']; mergedInto?: string }
  SongState: { baseVersion: number; deleted: boolean }
  SongUpload: {
    baseVersion: number | null
    song: {
      songId: string
      title: string
      ccli: string | null
      key: string | null
      licence: string | null
      isDefault: boolean
      variantOf: string | null
      variantLabel: string
      importSource?: string | null
      generator?: number | null
      detection?: Record<string, unknown> | null
      form?: Record<string, unknown> | null
    }
    batch?: string
    bundle: Schemas['SongBundle']
    deleted?: boolean
  }
  HistoryEntry: {
    id: string
    kind: string
    at: string
    version: number | null
    batch: string | null
    summary: Record<string, unknown>
    changedChart: boolean
    contentHash: string | null
    actor: { name: string | null; me: boolean } | null
  }
  RestoreSong: { baseVersion: number; keepAsVariant?: { label: string } }
  PublishPads: { name: string; files: string[]; expected: string | null }
  Church: {
    id: string
    name: string
    country: string
    city: string
    postcode: string | null
    ccliLicence: string | null
    licences: Record<string, unknown>
    role: 'admin' | 'writer' | 'reader'
  }
  ChurchSettings: {
    name: string
    country: string
    city: string
    postcode?: string | null
    ccliLicence?: string | null
    licences?: Record<string, unknown> | null
  }
  CreatedInvite: { code: string; expiresAt: string; emailed: boolean }
  ShareLink: { shareId: string; expiresAt: string }
  SharedSetlist: {
    shareId: string
    expiresAt: string
    setlist: {
      setlistId: string
      date: string
      time: string
      type: string
      name: string
      leader: string | null
      note?: string
      songs: {
        songUuid: string
        songId: string
        title: string
        ccli: string | null
        key: string | null
        tempo: number | null
        notes: string
        annotations: unknown[]
        extra: Record<string, unknown>
      }[]
    }
    songs: {
      songUuid: string
      songId: string
      title: string
      ccli: string | null
      key: string | null
      licence: string | null
      isDefault: boolean
      variantOf: string | null
      variantLabel: string
      version: number
      deletedChart?: true
      bundle: Schemas['SongBundle'] & (Record<string, unknown> | null)
    }[]
  }
  GoogleLogin: {
    access_token: string
    expires_in?: number
    id_token: string
    scope?: string
    user: {
      name: string | null
      email: string | null
      picture: string | null
      given_name: string | null
      family_name: string | null
      sub: string | null
    }
    session?: Schemas['SessionTokens']
  }
  SessionTokens: { access_token: string; refresh_token: string; expires_in: number }
  EmailImportSetlist: {
    name: string
    date: string
    dateWarning: string | null
    sentDate: string
    orderFromList: boolean
    leader: { name: string; email: string }
    note?: string
    songs: Schemas['EmailImportSong'][]
    unlisted: Schemas['EmailImportSong'][]
    messageKey?: string
  }
  EmailImportSong: {
    title: string
    titles: string[]
    author: string | null
    key: string | null
    tempo: number | null
    time: string | null
    ccli: string | null
    chartFilename: string | null
    listed: string | null
    notes: string
    pairedBy?: 'elimination'
  }
  SongImport: {
    id: string
    version: number
    createdAt: string
    expiresAt: string
    title: string
    ccli: string | null
    songSelect: boolean
    pickedKey: string | null
    lacks: ('chart' | 'sheet')[]
    chart: { key: string | null; name: string | null } | null
    sheet: { key: string | null; name: string | null } | null
  }
}

/** Each route: what it is given, and what it answers with */
export interface Api {
  'GET /api/compatibility': {
    params: Record<string, never>
    query: Record<string, never>
    body: undefined
    answer: { supported: number[]; retired: number[] }
  }
  'GET /api/v2/account': {
    params: Record<string, never>
    query: Record<string, never>
    body: undefined
    answer: {
      name: string | null
      emails: { email: string; provider: 'email' | 'google' }[]
      googleEmail: string | null
    }
  }
  'PUT /api/v2/account': {
    params: Record<string, never>
    query: Record<string, never>
    body: { name: string }
    answer: {
      name: string | null
      emails: { email: string; provider: 'email' | 'google' }[]
      googleEmail: string | null
    }
  }
  'GET /api/v2/account/library': {
    params: Record<string, never>
    query: Record<string, never>
    body: undefined
    answer: { libraryId: string | null; songs: number; setlists: number }
  }
  'PUT /api/v2/account/library': {
    params: Record<string, never>
    query: Record<string, never>
    body: undefined
    answer: { libraryId: string }
  }
  'GET /api/v2/account/setlists': {
    params: Record<string, never>
    query: Record<string, never>
    body: undefined
    answer: { setlists: Schemas['PersonalSetlist'][] }
  }
  'POST /api/v2/account/setlists/batch': {
    params: Record<string, never>
    query: Record<string, never>
    body: {
      ops: (
        | {
            kind: 'setlist'
            id: string
            baseVersion: number | null
            op: 'put'
            record: Record<string, unknown>
          }
        | { kind: 'setlist'; id: string; baseVersion?: number | null; op: 'delete' }
      )[]
    }
    answer: {
      results: (
        | { status: 'ok'; version: number }
        | { status: 'invalid'; error: string }
        | { status: 'missing' }
        | { status: 'conflict'; current: Schemas['PersonalSetlist'] | null }
      )[]
    }
  }
  'POST /api/v2/account/setlists/background-batch': {
    params: Record<string, never>
    query: Record<string, never>
    body: {
      ops: (
        | {
            kind: 'setlist'
            id: string
            baseVersion: number | null
            op: 'put'
            record: Record<string, unknown>
          }
        | { kind: 'setlist'; id: string; baseVersion?: number | null; op: 'delete' }
      )[]
    }
    answer: {
      results: (
        | { status: 'ok'; version: number }
        | { status: 'invalid'; error: string }
        | { status: 'missing' }
        | { status: 'conflict'; current: Schemas['PersonalSetlist'] | null }
      )[]
    }
  }
  'GET /api/v2/account/overlays': {
    params: Record<string, never>
    query: Record<string, never>
    body: undefined
    answer: Schemas['PersonalOverlays']
  }
  'PUT /api/v2/account/overlays': {
    params: Record<string, never>
    query: Record<string, never>
    body: {
      baseVersion: number
      body: {
        settings?: {
          musician_type?: string | null
          section_defaults?: string | null
          enable_capo?: string | null
          enabled_capo?: string | null
          enable_pitch?: string | null
          pitch?: string | null
          tuning?: string | null
          chord_tint?: string | null
          chart_colours_light?: string | null
          chart_colours_dark?: string | null
          'use-nashville'?: string | null
          'nashville-minor'?: string | null
          'use-unicode-accidentals'?: string | null
          'note-names'?: string | null
          'lead-sheet-real-book'?: string | null
          font_ui?: unknown
          font_lyrics?: unknown
          font_chords?: unknown
          font_annotations?: unknown
        }
        setlists?: Record<string, Record<string, unknown>>
        songs?: Record<string, Record<string, unknown>>
      }
    }
    answer: { version: number }
  }
  'GET /api/v2/libraries/{scopeId}/songs': {
    params: { scopeId: string }
    query: Record<string, never>
    body: undefined
    answer: { songs: Schemas['LibrarySong'][] }
  }
  'GET /api/v2/libraries/{scopeId}/song-creators': {
    params: { scopeId: string }
    query: Record<string, never>
    body: undefined
    answer: { creators: Schemas['SongCreator'][] }
  }
  'GET /api/v2/libraries/{scopeId}/songs/{songId}/bundle': {
    params: { scopeId: string; songId: string }
    query: Record<string, never>
    body: undefined
    answer: { song: Schemas['LibrarySong']; bundle: Schemas['SongBundle'] }
  }
  'PATCH /api/v2/libraries/{scopeId}/songs/{songId}': {
    params: { scopeId: string; songId: string }
    query: Record<string, never>
    body: Schemas['SongState']
    answer: Schemas['SavedSong']
  }
  'PUT /api/v2/libraries/{scopeId}/songs/{songId}': {
    params: { scopeId: string; songId: string }
    query: Record<string, never>
    body: Schemas['SongUpload']
    answer: Schemas['SavedSong']
  }
  'GET /api/v2/libraries/{scopeId}/songs/{songId}/history': {
    params: { scopeId: string; songId: string }
    query: Record<string, never>
    body: undefined
    answer: {
      song: Schemas['LibrarySong']
      mayRestore: boolean
      entries: Schemas['HistoryEntry'][]
    }
  }
  'GET /api/v2/libraries/{scopeId}/songs/{songId}/history/{entryId}': {
    params: { scopeId: string; songId: string; entryId: string }
    query: Record<string, never>
    body: undefined
    answer: { id: string; chordpro: string }
  }
  'POST /api/v2/libraries/{scopeId}/songs/{songId}/history/{entryId}/restore': {
    params: { scopeId: string; songId: string; entryId: string }
    query: Record<string, never>
    body: Schemas['RestoreSong']
    answer: { song: Schemas['LibrarySong']; variant?: Schemas['LibrarySong'] }
  }
  'POST /api/v2/libraries/{scopeId}/import/pdfs': {
    params: { scopeId: string }
    query: { name?: string }
    body: Blob
    answer: {
      stageId: string
      sizeBytes: number
      musicxml: string | null
      text: { title: string; textTitle: string | null; key: string | null; ccli: string | null }
    }
  }
  'GET /api/v2/libraries/{scopeId}/songs/{songId}/pdf': {
    params: { scopeId: string; songId: string }
    query: Record<string, never>
    body: undefined
    answer: Blob
  }
  'PUT /api/v2/libraries/{scopeId}/songs/{songId}/pdf': {
    params: { scopeId: string; songId: string }
    query: { stage?: string; import?: string; origin?: string; name?: string }
    body: Blob | undefined
    answer: {
      sizeBytes: number
      unchanged: boolean
      musicxml: string | null
      derived: Record<string, unknown> | null
    }
  }
  'GET /api/v2/libraries/{scopeId}/pads': {
    params: { scopeId: string }
    query: Record<string, never>
    body: undefined
    answer: { ref: string; name: string; modified: string }[]
  }
  'POST /api/v2/libraries/{scopeId}/pads': {
    params: { scopeId: string }
    query: Record<string, never>
    body: { name: string }
    answer: { ref: string }
  }
  'GET /api/v2/libraries/{scopeId}/pads/files/{ref}': {
    params: { scopeId: string; ref: string }
    query: Record<string, never>
    body: undefined
    answer: Blob
  }
  'GET /api/v2/libraries/{scopeId}/pads/{setRef}/files': {
    params: { scopeId: string; setRef: string }
    query: Record<string, never>
    body: undefined
    answer: { ref: string; name: string; padKey: string; type: 'audio/mpeg'; size: number }[]
  }
  'POST /api/v2/libraries/{scopeId}/pads/{setRef}/trash': {
    params: { scopeId: string; setRef: string }
    query: Record<string, never>
    body: undefined
    answer: undefined
  }
  'PUT /api/v2/libraries/{scopeId}/pads/{setRef}/files/{key}': {
    params: { scopeId: string; setRef: string; key: string }
    query: Record<string, never>
    body: Blob
    answer: undefined
  }
  'POST /api/v2/libraries/{scopeId}/pads/stage': {
    params: { scopeId: string }
    query: Record<string, never>
    body: Blob
    answer: { hash: string }
  }
  'POST /api/v2/libraries/{scopeId}/pads/publish': {
    params: { scopeId: string }
    query: Record<string, never>
    body: Schemas['PublishPads']
    answer: { ref: string }
  }
  'GET /api/v2/teams/{scopeId}/library/songs': {
    params: { scopeId: string }
    query: Record<string, never>
    body: undefined
    answer: { songs: Schemas['LibrarySong'][] }
  }
  'GET /api/v2/teams/{scopeId}/library/song-creators': {
    params: { scopeId: string }
    query: Record<string, never>
    body: undefined
    answer: { creators: Schemas['SongCreator'][] }
  }
  'GET /api/v2/teams/{scopeId}/library/songs/{songId}/bundle': {
    params: { scopeId: string; songId: string }
    query: Record<string, never>
    body: undefined
    answer: { song: Schemas['LibrarySong']; bundle: Schemas['SongBundle'] }
  }
  'PATCH /api/v2/teams/{scopeId}/library/songs/{songId}': {
    params: { scopeId: string; songId: string }
    query: Record<string, never>
    body: Schemas['SongState']
    answer: Schemas['SavedSong']
  }
  'PUT /api/v2/teams/{scopeId}/library/songs/{songId}': {
    params: { scopeId: string; songId: string }
    query: Record<string, never>
    body: Schemas['SongUpload']
    answer: Schemas['SavedSong']
  }
  'GET /api/v2/teams/{scopeId}/library/songs/{songId}/history': {
    params: { scopeId: string; songId: string }
    query: Record<string, never>
    body: undefined
    answer: {
      song: Schemas['LibrarySong']
      mayRestore: boolean
      entries: Schemas['HistoryEntry'][]
    }
  }
  'GET /api/v2/teams/{scopeId}/library/songs/{songId}/history/{entryId}': {
    params: { scopeId: string; songId: string; entryId: string }
    query: Record<string, never>
    body: undefined
    answer: { id: string; chordpro: string }
  }
  'POST /api/v2/teams/{scopeId}/library/songs/{songId}/history/{entryId}/restore': {
    params: { scopeId: string; songId: string; entryId: string }
    query: Record<string, never>
    body: Schemas['RestoreSong']
    answer: { song: Schemas['LibrarySong']; variant?: Schemas['LibrarySong'] }
  }
  'POST /api/v2/teams/{scopeId}/library/import/pdfs': {
    params: { scopeId: string }
    query: { name?: string }
    body: Blob
    answer: {
      stageId: string
      sizeBytes: number
      musicxml: string | null
      text: { title: string; textTitle: string | null; key: string | null; ccli: string | null }
    }
  }
  'GET /api/v2/teams/{scopeId}/library/songs/{songId}/pdf': {
    params: { scopeId: string; songId: string }
    query: Record<string, never>
    body: undefined
    answer: Blob
  }
  'PUT /api/v2/teams/{scopeId}/library/songs/{songId}/pdf': {
    params: { scopeId: string; songId: string }
    query: { stage?: string; import?: string; origin?: string; name?: string }
    body: Blob | undefined
    answer: {
      sizeBytes: number
      unchanged: boolean
      musicxml: string | null
      derived: Record<string, unknown> | null
    }
  }
  'GET /api/v2/teams/{scopeId}/library/pads': {
    params: { scopeId: string }
    query: Record<string, never>
    body: undefined
    answer: { ref: string; name: string; modified: string }[]
  }
  'POST /api/v2/teams/{scopeId}/library/pads': {
    params: { scopeId: string }
    query: Record<string, never>
    body: { name: string }
    answer: { ref: string }
  }
  'GET /api/v2/teams/{scopeId}/library/pads/files/{ref}': {
    params: { scopeId: string; ref: string }
    query: Record<string, never>
    body: undefined
    answer: Blob
  }
  'GET /api/v2/teams/{scopeId}/library/pads/{setRef}/files': {
    params: { scopeId: string; setRef: string }
    query: Record<string, never>
    body: undefined
    answer: { ref: string; name: string; padKey: string; type: 'audio/mpeg'; size: number }[]
  }
  'POST /api/v2/teams/{scopeId}/library/pads/{setRef}/trash': {
    params: { scopeId: string; setRef: string }
    query: Record<string, never>
    body: undefined
    answer: undefined
  }
  'PUT /api/v2/teams/{scopeId}/library/pads/{setRef}/files/{key}': {
    params: { scopeId: string; setRef: string; key: string }
    query: Record<string, never>
    body: Blob
    answer: undefined
  }
  'POST /api/v2/teams/{scopeId}/library/pads/stage': {
    params: { scopeId: string }
    query: Record<string, never>
    body: Blob
    answer: { hash: string }
  }
  'POST /api/v2/teams/{scopeId}/library/pads/publish': {
    params: { scopeId: string }
    query: Record<string, never>
    body: Schemas['PublishPads']
    answer: { ref: string }
  }
  'GET /api/v2/churches': {
    params: Record<string, never>
    query: Record<string, never>
    body: undefined
    answer: Schemas['Church'][]
  }
  'POST /api/v2/churches': {
    params: Record<string, never>
    query: Record<string, never>
    body: Schemas['ChurchSettings']
    answer: { id: string }
  }
  'GET /api/v2/churches/matches': {
    params: Record<string, never>
    query: { licence: string }
    body: undefined
    answer: { name: string; city: string; country: string }[]
  }
  'GET /api/v2/churches/{churchId}': {
    params: { churchId: string }
    query: Record<string, never>
    body: undefined
    answer: Schemas['Church']
  }
  'PUT /api/v2/churches/{churchId}': {
    params: { churchId: string }
    query: Record<string, never>
    body: Schemas['ChurchSettings']
    answer: { id: string }
  }
  'GET /api/v2/churches/{churchId}/members': {
    params: { churchId: string }
    query: Record<string, never>
    body: undefined
    answer: {
      id: string
      name: string | null
      email: string | null
      role: 'admin' | 'writer' | 'reader'
      joinedAt: string
      me: 0 | 1
    }[]
  }
  'PUT /api/v2/churches/{churchId}/members/{memberId}': {
    params: { churchId: string; memberId: string }
    query: Record<string, never>
    body: { role: 'admin' | 'writer' | 'reader' }
    answer: undefined
  }
  'DELETE /api/v2/churches/{churchId}/members/{memberId}': {
    params: { churchId: string; memberId: string }
    query: Record<string, never>
    body: undefined
    answer: undefined
  }
  'GET /api/v2/churches/{churchId}/teams': {
    params: { churchId: string }
    query: Record<string, never>
    body: undefined
    answer: {
      id: string
      name: string
      colour: string | null
      archivedAt: string | null
      followed: 0 | 1
      people?: string[]
    }[]
  }
  'POST /api/v2/churches/{churchId}/teams': {
    params: { churchId: string }
    query: Record<string, never>
    body: { name: string }
    answer: { id: string }
  }
  'PUT /api/v2/churches/{churchId}/teams/{teamId}': {
    params: { churchId: string; teamId: string }
    query: Record<string, never>
    body: undefined
    answer: undefined
  }
  'DELETE /api/v2/churches/{churchId}/teams/{teamId}': {
    params: { churchId: string; teamId: string }
    query: { permanent?: string }
    body: undefined
    answer: undefined
  }
  'PUT /api/v2/churches/{churchId}/teams/{teamId}/colour': {
    params: { churchId: string; teamId: string }
    query: Record<string, never>
    body: { colour: string | null }
    answer: undefined
  }
  'PUT /api/v2/churches/{churchId}/teams/{teamId}/name': {
    params: { churchId: string; teamId: string }
    query: Record<string, never>
    body: { name: string }
    answer: undefined
  }
  'PUT /api/v2/churches/{churchId}/teams/{teamId}/people/{personId}': {
    params: { churchId: string; teamId: string; personId: string }
    query: Record<string, never>
    body: undefined
    answer: undefined
  }
  'DELETE /api/v2/churches/{churchId}/teams/{teamId}/people/{personId}': {
    params: { churchId: string; teamId: string; personId: string }
    query: Record<string, never>
    body: undefined
    answer: undefined
  }
  'GET /api/v2/churches/{churchId}/invites': {
    params: { churchId: string }
    query: Record<string, never>
    body: undefined
    answer: {
      id: string
      email: string
      role: 'admin' | 'writer' | 'reader'
      teams: { id: string; name: string }[]
      createdAt: string
      expiresAt: string
      emailed: boolean
    }[]
  }
  'POST /api/v2/churches/{churchId}/invites': {
    params: { churchId: string }
    query: Record<string, never>
    body: { role: 'admin' | 'writer' | 'reader'; email: string; teams: string[] }
    answer: Schemas['CreatedInvite']
  }
  'POST /api/v2/churches/{churchId}/teams/{teamId}/invites': {
    params: { churchId: string; teamId: string }
    query: Record<string, never>
    body: { role: 'admin' | 'writer' | 'reader'; email: string }
    answer: Schemas['CreatedInvite']
  }
  'DELETE /api/v2/churches/{churchId}/invites/{inviteId}': {
    params: { churchId: string; inviteId: string }
    query: Record<string, never>
    body: undefined
    answer: undefined
  }
  'POST /api/v2/church-invites/join': {
    params: Record<string, never>
    query: Record<string, never>
    body: { teamId?: string | null; code: string }
    answer: { churchId: string; teamId: string; teams: string[] }
  }
  'GET /api/v2/churches/{churchId}/activity': {
    params: { churchId: string }
    query: { limit?: string; before?: string; kinds?: string; song?: string; person?: string }
    body: undefined
    answer: {
      items: {
        id: string
        kind: string
        at: string
        summary: Record<string, unknown>
        batch: string | null
        count: number
        song: { uuid: string; songId: string | null; title: string | null; deleted: boolean } | null
        actor: { name: string | null; me: boolean } | null
        subject: { name: string | null; me: boolean } | null
      }[]
      more: boolean
      seen: string | null
    }
  }
  'GET /api/v2/churches/{churchId}/activity/new': {
    params: { churchId: string }
    query: Record<string, never>
    body: undefined
    answer: { count: number }
  }
  'GET /api/v2/churches/{churchId}/activity/batch/{batchId}': {
    params: { churchId: string; batchId: string }
    query: Record<string, never>
    body: undefined
    answer: { songs: { uuid: string; songId: string | null; title: string | null }[] }
  }
  'POST /api/v2/churches/{churchId}/activity/seen': {
    params: { churchId: string }
    query: Record<string, never>
    body: { entry: string }
    answer: { seen: string }
  }
  'GET /api/v2/churches/{churchId}/activity/digest': {
    params: { churchId: string }
    query: Record<string, never>
    body: undefined
    answer: { enabled: boolean; mayEnable: boolean }
  }
  'PUT /api/v2/churches/{churchId}/activity/digest': {
    params: { churchId: string }
    query: Record<string, never>
    body: { enabled: boolean }
    answer: { enabled: boolean; mayEnable: boolean }
  }
  'GET /api/v2/teams/{teamId}/data': {
    params: { teamId: string }
    query: { all?: '1' }
    body: undefined
    answer: {
      setlists: Schemas['PersonalSetlist'][]
      songs: never[]
      people: {
        personId: string
        name: string
        emails: string[]
        teamMember: string
        mergedInto: null
        version: 1
        modifiedAt: string
        leaderEligible: boolean
      }[]
      padSets: never[]
      from: null
    }
  }
  'POST /api/v2/teams/{teamId}/batch': {
    params: { teamId: string }
    query: Record<string, never>
    body: {
      ops: (
        | {
            kind: 'setlist'
            id: string
            baseVersion: number | null
            op: 'put'
            record: Record<string, unknown>
          }
        | { kind: 'setlist'; id: string; baseVersion?: number | null; op: 'delete' }
      )[]
    }
    answer: {
      results: (
        | { status: 'ok'; version: number }
        | { status: 'invalid'; error: string }
        | { status: 'missing' }
        | { status: 'conflict'; current: Schemas['PersonalSetlist'] | null }
        | { status: 'forbidden'; error: string }
      )[]
    }
  }
  'POST /api/v2/teams/{teamId}/background-batch': {
    params: { teamId: string }
    query: Record<string, never>
    body: {
      ops: (
        | {
            kind: 'setlist'
            id: string
            baseVersion: number | null
            op: 'put'
            record: Record<string, unknown>
          }
        | { kind: 'setlist'; id: string; baseVersion?: number | null; op: 'delete' }
      )[]
    }
    answer: {
      results: (
        | { status: 'ok'; version: number }
        | { status: 'invalid'; error: string }
        | { status: 'missing' }
        | { status: 'conflict'; current: Schemas['PersonalSetlist'] | null }
        | { status: 'forbidden'; error: string }
      )[]
    }
  }
  'POST /api/v2/church-invites/lookup': {
    params: Record<string, never>
    query: Record<string, never>
    body: { code: string }
    answer: {
      teamId: string
      teamName: string
      teams: { id: string; name: string }[]
      role: 'admin' | 'writer' | 'reader'
      email: string
      churchName: string
    }
  }
  'GET /api/v2/shares': {
    params: Record<string, never>
    query: { setlistId: string }
    body: undefined
    answer: Schemas['ShareLink']
  }
  'POST /api/v2/shares': {
    params: Record<string, never>
    query: Record<string, never>
    body: { setlistId: string }
    answer: Schemas['ShareLink']
  }
  'GET /api/v2/shares/{shareId}': {
    params: { shareId: string }
    query: Record<string, never>
    body: undefined
    answer: Schemas['SharedSetlist']
  }
  'DELETE /api/v2/shares/{shareId}': {
    params: { shareId: string }
    query: Record<string, never>
    body: undefined
    answer: undefined
  }
  'GET /api/v2/setlists/{setlistId}/access': {
    params: { setlistId: string }
    query: Record<string, never>
    body: undefined
    answer: { teamId: string | null }
  }
  'POST /oauth/callback': {
    params: Record<string, never>
    query: Record<string, never>
    body: { code: string; redirect_uri?: string }
    answer: Schemas['GoogleLogin']
  }
  'POST /oauth/link': {
    params: Record<string, never>
    query: Record<string, never>
    body: { code: string; redirect_uri?: string }
    answer: Schemas['GoogleLogin']
  }
  'POST /session/token': {
    params: Record<string, never>
    query: Record<string, never>
    body: { refresh_token: string }
    answer: Schemas['SessionTokens']
  }
  'POST /session/upgrade': {
    params: Record<string, never>
    query: Record<string, never>
    body: { blob: string }
    answer: Schemas['SessionTokens']
  }
  'POST /session/cookie': {
    params: Record<string, never>
    query: Record<string, never>
    body: { refresh_token?: string } | undefined
    answer: { signed_in: true }
  }
  'POST /session/logout': {
    params: Record<string, never>
    query: Record<string, never>
    body: { refresh_token?: string } | undefined
    answer: { success: true }
  }
  'POST /session/email/start': {
    params: Record<string, never>
    query: Record<string, never>
    body: { address: string; next?: string }
    answer: { ok: true }
  }
  'POST /session/email/verify': {
    params: Record<string, never>
    query: Record<string, never>
    body: { address: string; code: string }
    answer: { access_token: string; refresh_token: string; expires_in: number; email: string }
  }
  'POST /session/email/link': {
    params: Record<string, never>
    query: Record<string, never>
    body: { id: string }
    answer: {
      access_token: string
      refresh_token: string
      expires_in: number
      email: string
      next: string
    }
  }
  'POST /session/email/link/peek': {
    params: Record<string, never>
    query: Record<string, never>
    body: { id: string }
    answer: { address: string; code: string; next: string }
  }
  'GET /api/v2/email-imports': {
    params: Record<string, never>
    query: Record<string, never>
    body: undefined
    answer: {
      imports: { id: string; receivedAt: string; name: string; date: string; songs: number }[]
    }
  }
  'GET /api/v2/email-imports/{importId}': {
    params: { importId: string }
    query: Record<string, never>
    body: undefined
    answer: { id: string; receivedAt: string; setlist: Schemas['EmailImportSetlist'] }
  }
  'DELETE /api/v2/email-imports/{importId}': {
    params: { importId: string }
    query: Record<string, never>
    body: undefined
    answer: { ok: true }
  }
  'GET /api/v2/email-imports/{importId}/charts': {
    params: { importId: string }
    query: Record<string, never>
    body: undefined
    answer: { charts: { filename: string; chordpro: string }[] }
  }
  'GET /api/v2/email-imports/{importId}/leader': {
    params: { importId: string }
    query: { team?: string }
    body: undefined
    answer: { leaderId: string | null }
  }
  'DELETE /api/v2/email-imports/{importId}/leader': {
    params: { importId: string }
    query: Record<string, never>
    body: undefined
    answer: { ok: true }
  }
  'GET /api/v2/song-imports': {
    params: Record<string, never>
    query: Record<string, never>
    body: undefined
    answer: { imports: Schemas['SongImport'][] }
  }
  'POST /api/v2/song-imports/files': {
    params: Record<string, never>
    query: {
      import?: string
      name?: string
      source?: string
      title?: string
      ccli?: string
      pickedKey?: string
      lacks?: ('chart' | 'sheet')[]
    }
    body: Blob
    answer: { import: Schemas['SongImport']; joined: boolean }
  }
  'GET /api/v2/song-imports/{importId}': {
    params: { importId: string }
    query: Record<string, never>
    body: undefined
    answer: { import: Schemas['SongImport']; chordpro: string | null; musicxml: string | null }
  }
  'PATCH /api/v2/song-imports/{importId}': {
    params: { importId: string }
    query: Record<string, never>
    body: { own: boolean }
    answer: { import: Schemas['SongImport'] }
  }
  'DELETE /api/v2/song-imports/{importId}': {
    params: { importId: string }
    query: Record<string, never>
    body: undefined
    answer: { ok: true }
  }
  'POST /api/v2/print/pdf': {
    params: Record<string, never>
    query: Record<string, never>
    body: {
      mode: 'everything' | 'as-set'
      songs: { title: string; parsed: { sections: unknown[] } }[]
      blackAndWhite?: boolean
      landscape?: boolean
      columns?: 1 | 2
      setlistName?: string
      display?: Record<string, unknown>
    }
    answer: Blob
  }
}
