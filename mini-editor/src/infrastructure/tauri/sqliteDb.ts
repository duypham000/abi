/**
 * Shared SQLite connection singleton for tomo-docs.db.
 * All services (kvStore, docCacheService, entityCacheService, resourceCacheService,
 * outboxService) share this single connection per window.
 *
 * Configured in WAL (Write-Ahead Logging) mode with a 5s busy_timeout so
 * multiple Tauri windows (`main`, `doc-popup-*`, `panel-popup-*`, `search-overlay`)
 * can read concurrently without blocking while another window commits sync writes.
 */

export const isTauri = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let _db: any = null;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let _dbPromise: Promise<any> | null = null;

async function configureWalPragmas(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: any
): Promise<void> {
  const pragmas = [
    "PRAGMA journal_mode = WAL",
    "PRAGMA synchronous = NORMAL",
    "PRAGMA busy_timeout = 5000",
    "PRAGMA temp_store = MEMORY",
  ];
  for (const pragma of pragmas) {
    try {
      await db.execute(pragma);
    } catch {
      // ignore unsupported pragma on restricted platforms
    }
  }
}

export async function getDb() {
  if (_db) return _db;
  if (!isTauri()) return null;
  if (!_dbPromise) {
    _dbPromise = (async () => {
      const { default: Database } = await import("@tauri-apps/plugin-sql");
      const loaded = await Database.load("sqlite:tomo-docs.db");
      await configureWalPragmas(loaded);
      _db = loaded;
      return loaded;
    })().catch((err) => {
      _dbPromise = null;
      throw err;
    });
  }
  return _dbPromise;
}

export function now(): string {
  return new Date().toISOString();
}
