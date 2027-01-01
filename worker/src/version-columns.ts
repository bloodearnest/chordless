/**
 * The two columns of `library_songs` that say which song this is a version of, and what the version is called: `variant_of` and
 * `variant_label`, renamed to `version_of` and `version_label` by migration 0042. A deploy puts the Worker out before it migrates, so
 * this Worker takes them by either name, whichever the Cloudflare D1 database has now. To be removed once 0042 has been applied.
 */
import type { D1Db } from './d1.ts'
import { query, sql } from './sql.ts'

interface Renamed {
  version_of: string | null
  version_label: string
}
interface Before {
  variant_of: string | null
  variant_label: string
}
export type VersionColumns = Renamed | Before

const isRenamed = (row: VersionColumns): row is Renamed => 'version_of' in row

/** What a row says of its version, by the names the app and the API use */
export const versionIn = (row: VersionColumns) =>
  isRenamed(row)
    ? { variantOf: row.version_of, variantLabel: row.version_label }
    : { variantOf: row.variant_of, variantLabel: row.variant_label }

/** The columns to write, by the names they have now: those of a row just read, or asked of the database where there is none */
export async function versionColumns(
  db: D1Db,
  row: VersionColumns | null,
  { variantOf, variantLabel }: { variantOf: string | null; variantLabel: string }
): Promise<Record<string, string | null>> {
  const renamed = row
    ? isRenamed(row)
    : (await query(db, sql`PRAGMA table_info(library_songs)`).all<{ name: string }>()).results.some(
        ({ name }) => name === 'version_of'
      )
  return renamed
    ? { version_of: variantOf, version_label: variantLabel }
    : { variant_of: variantOf, variant_label: variantLabel }
}
