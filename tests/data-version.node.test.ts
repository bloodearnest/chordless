/** Each field that is synced is of a data version (docs/FORWARD_COMPATIBILITY.md): one that is added raises it, and is listed */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  ADDED_IN,
  DATA_VERSION,
  DATA_VERSION_HEADER,
  dataVersionOf,
} from '../src/js/sync/data-version.ts'
import { PERSONAL_PREFERENCE_KEYS } from '../src/js/sync/personal-preference-keys.ts'
import { BUNDLE, DETAILS, OVERLAYS, SETLIST } from './everything.ts'

/** (what is by a setlist's id, a song's or a section's place, and not a field of its own) */
const IDS = /^(sunday|uuid-a|\d+)$/

/** Where each field of a value is. What a detector found and a song's form are documents with a version of their own, kept whole */
function fieldsOf(value: unknown, at: string): string[] {
  if (Array.isArray(value)) return value.flatMap(each => fieldsOf(each, `${at}.*`))
  if (typeof value !== 'object' || value === null || /^details\.(form|detection)$/.test(at))
    return [at]
  return Object.entries(value).flatMap(([name, field]) => [
    ...(IDS.test(name) ? [] : [`${at}.${name}`]),
    ...fieldsOf(field, `${at}.${IDS.test(name) ? '*' : name}`),
  ])
}
const FIELDS = [
  ...new Set([
    ...fieldsOf(SETLIST, 'setlist'),
    ...fieldsOf(BUNDLE, 'song'),
    ...fieldsOf(DETAILS, 'details'),
    ...fieldsOf(OVERLAYS.setlists, 'overlays.setlists'),
    ...fieldsOf(OVERLAYS.songs, 'overlays.songs'),
    ...PERSONAL_PREFERENCE_KEYS.map(name => `overlays.settings.${name}`),
  ]),
].sort()

/** The fields from before there were versions, as they were on 2026-12-29. Never added to: a new field is in `ADDED_IN` */
const FIRST: string[] = [
  'details.ccli',
  'details.contentHash',
  'details.deletedAt',
  'details.detection',
  'details.form',
  'details.generator',
  'details.hasScore',
  'details.importSource',
  'details.isDefault',
  'details.key',
  'details.licence',
  'details.modifiedAt',
  'details.songId',
  'details.songUuid',
  'details.title',
  'details.variantLabel',
  'details.variantOf',
  'details.version',
  'overlays.setlists.*.local',
  'overlays.setlists.*.local.*.ccli',
  'overlays.setlists.*.local.*.key',
  'overlays.setlists.*.local.*.local',
  'overlays.setlists.*.local.*.notes',
  'overlays.setlists.*.local.*.order',
  'overlays.setlists.*.local.*.songId',
  'overlays.setlists.*.local.*.songUuid',
  'overlays.setlists.*.local.*.tempo',
  'overlays.setlists.*.local.*.title',
  'overlays.setlists.*.state',
  'overlays.setlists.*.state.annotations',
  'overlays.setlists.*.state.annotations.*.*.anchor',
  'overlays.setlists.*.state.annotations.*.*.anchor.after',
  'overlays.setlists.*.state.annotations.*.*.anchor.before',
  'overlays.setlists.*.state.annotations.*.*.anchor.kind',
  'overlays.setlists.*.state.annotations.*.*.anchor.label',
  'overlays.setlists.*.state.annotations.*.*.anchor.line',
  'overlays.setlists.*.state.annotations.*.*.anchor.nth',
  'overlays.setlists.*.state.annotations.*.*.anchor.offset',
  'overlays.setlists.*.state.annotations.*.*.body',
  'overlays.setlists.*.state.annotations.*.*.body.kind',
  'overlays.setlists.*.state.annotations.*.*.body.text',
  'overlays.setlists.*.state.annotations.*.*.createdBy',
  'overlays.setlists.*.state.annotations.*.*.id',
  'overlays.setlists.*.state.annotations.*.*.modified',
  'overlays.setlists.*.state.capos',
  'overlays.setlists.*.state.capos.*',
  'overlays.setlists.*.state.pitch',
  'overlays.setlists.*.state.pitches',
  'overlays.setlists.*.state.pitches.*',
  'overlays.setlists.*.state.sections',
  'overlays.setlists.*.state.sections.*.*.hideMode',
  'overlays.setlists.*.state.sections.*.*.isCollapsed',
  'overlays.setlists.*.state.sections.*.*.isHidden',
  'overlays.setlists.*.state.sections.*.*.showsNotSung',
  'overlays.setlists.*.state.tuning',
  'overlays.setlists.*.state.v',
  'overlays.settings.chart_colours_dark',
  'overlays.settings.chart_colours_light',
  'overlays.settings.chord_tint',
  'overlays.settings.enable_capo',
  'overlays.settings.enable_pitch',
  'overlays.settings.enabled_capo',
  'overlays.settings.lead-sheet-real-book',
  'overlays.settings.musician_type',
  'overlays.settings.nashville-minor',
  'overlays.settings.note-names',
  'overlays.settings.pitch',
  'overlays.settings.section_defaults',
  'overlays.settings.tuning',
  'overlays.settings.use-nashville',
  'overlays.settings.use-unicode-accidentals',
  'overlays.songs.*.doubleClick',
  'overlays.songs.*.padSetId',
  'setlist.body',
  'setlist.body.note',
  'setlist.body.owner',
  'setlist.body.ownerId',
  'setlist.createdAt',
  'setlist.createdBy',
  'setlist.date',
  'setlist.leaderId',
  'setlist.leaderName',
  'setlist.modifiedAt',
  'setlist.name',
  'setlist.setlistId',
  'setlist.songs',
  'setlist.songs.*.annotations',
  'setlist.songs.*.annotations.*.anchor',
  'setlist.songs.*.annotations.*.anchor.after',
  'setlist.songs.*.annotations.*.anchor.before',
  'setlist.songs.*.annotations.*.anchor.kind',
  'setlist.songs.*.annotations.*.anchor.label',
  'setlist.songs.*.annotations.*.anchor.line',
  'setlist.songs.*.annotations.*.anchor.nth',
  'setlist.songs.*.annotations.*.anchor.offset',
  'setlist.songs.*.annotations.*.body',
  'setlist.songs.*.annotations.*.body.kind',
  'setlist.songs.*.annotations.*.body.text',
  'setlist.songs.*.annotations.*.createdBy',
  'setlist.songs.*.annotations.*.id',
  'setlist.songs.*.annotations.*.modified',
  'setlist.songs.*.ccli',
  'setlist.songs.*.extra',
  'setlist.songs.*.extra.structure',
  'setlist.songs.*.extra.structure.edited',
  'setlist.songs.*.extra.structure.from',
  'setlist.songs.*.extra.structure.steps',
  'setlist.songs.*.extra.structure.steps.*',
  'setlist.songs.*.key',
  'setlist.songs.*.notes',
  'setlist.songs.*.songId',
  'setlist.songs.*.songUuid',
  'setlist.songs.*.tempo',
  'setlist.songs.*.title',
  'setlist.time',
  'setlist.type',
  'setlist.version',
  'song.base',
  'song.chordpro',
  'song.editedFrom',
  'song.format',
  'song.musicxml',
]

test('a field that is synced is from before there were versions, or is listed with the one it came with', () => {
  const first = new Set(FIRST)
  const unlisted = FIELDS.filter(field => !first.has(field) && !(field in ADDED_IN))
  assert.deepEqual(unlisted, [], 'raise DATA_VERSION, and list these in ADDED_IN with it')
  assert.deepEqual(
    Object.keys(ADDED_IN).filter(field => !FIELDS.includes(field)),
    [],
    'listed, and in no fixture of tests/everything.ts'
  )
  assert.equal(DATA_VERSION, Math.max(1, ...Object.values(ADDED_IN)))
})

test('the data version of who sent a request is 0 where it is not said, or cannot be read', () => {
  const said = (value?: string) =>
    dataVersionOf(new Headers(value === undefined ? {} : { [DATA_VERSION_HEADER]: value }))
  assert.equal(said(String(DATA_VERSION)), DATA_VERSION)
  assert.equal(said('12'), 12)
  for (const value of [undefined, '', 'x', '-1', '1.5', '1e99']) assert.equal(said(value), 0, value)
})
