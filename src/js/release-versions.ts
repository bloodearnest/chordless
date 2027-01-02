// Shared by the browser and the release manifest generator. Keep this module free of browser dependencies.

/** The business routes this client calls: `/api/v2/…` (v1's had no number, and are retired) */
export const CLIENT_API_VERSION = 2

export const DB_VERSION = 18
/**
 * The oldest local IndexedDB database schema we can upgrade (docs/MIGRATIONS.md, "The floor").
 * Keep this path even when the API used by an older build retires.
 */
export const OLDEST_UPGRADABLE = 14
