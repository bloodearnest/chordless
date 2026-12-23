// Shared by the browser and the release manifest generator. Keep this module free of browser dependencies.

/** The unversioned business routes are v1. */
export const CLIENT_API_VERSION = 1

export const DB_VERSION = 17
/**
 * The oldest local IndexedDB database schema we can upgrade (docs/MIGRATIONS.md, "The floor").
 * Keep this path even when the API used by an older build retires.
 */
export const OLDEST_UPGRADABLE = 14
