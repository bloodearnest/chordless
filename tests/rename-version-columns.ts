import type { DatabaseSync } from 'node:sqlite'

/** The two columns of `library_songs` that migration 0042 renames, by the names of before it or of after it, whichever they have now */
export function nameVersionColumns(sql: DatabaseSync, to: 'variant' | 'version'): void {
  const names = sql.prepare("SELECT name FROM pragma_table_info('library_songs')").all()
  const from = to === 'variant' ? 'version' : 'variant'
  if (!names.some(({ name }) => name === `${from}_of`)) return
  sql.exec(`ALTER TABLE library_songs RENAME COLUMN ${from}_of TO ${to}_of`)
  sql.exec(`ALTER TABLE library_songs RENAME COLUMN ${from}_label TO ${to}_label`)
}
