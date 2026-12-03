/**
 * Persists local-deletion tombstones in SQLite so background server/Git syncs
 * do not resurrect docs or canvases that the user intentionally deleted locally.
 */

import { getDb, isTauri, now } from "./sqliteDb";

export type TombstoneEntityType = "doc" | "canvas";

let _schemaInit: Promise<void> | null = null;

async function ensureSchema(): Promise<void> {
  const d = await getDb();
  if (!d) return;
  await d.execute(`
    CREATE TABLE IF NOT EXISTS deleted_tombstones (
      entity_type TEXT NOT NULL,
      entity_key  TEXT NOT NULL,
      deleted_at  TEXT NOT NULL,
      PRIMARY KEY (entity_type, entity_key)
    )
  `);
}

async function tombstoneDb() {
  if (!isTauri()) return null;
  if (!_schemaInit) {
    _schemaInit = ensureSchema().then(() => undefined);
  }
  await _schemaInit;
  return getDb();
}

function normalizeKeys(
  keys: Array<string | number | null | undefined>
): string[] {
  const out = new Set<string>();
  for (const raw of keys) {
    if (raw === null || raw === undefined) continue;
    const s = String(raw).trim();
    if (!s || s === "-1" || s === "0") continue;
    out.add(s);
  }
  return Array.from(out);
}

export async function recordTombstones(
  entityType: TombstoneEntityType,
  keys: Array<string | number | null | undefined>
): Promise<void> {
  const normalized = normalizeKeys(keys);
  if (normalized.length === 0) return;
  const db = await tombstoneDb();
  if (!db) return;
  const ts = now();
  for (const key of normalized) {
    await db.execute(
      `INSERT OR REPLACE INTO deleted_tombstones (entity_type, entity_key, deleted_at)
       VALUES (?, ?, ?)`,
      [entityType, key, ts]
    );
  }
}

export async function hasTombstone(
  entityType: TombstoneEntityType,
  keys: Array<string | number | null | undefined>
): Promise<boolean> {
  const normalized = normalizeKeys(keys);
  if (normalized.length === 0) return false;
  const db = await tombstoneDb();
  if (!db) return false;
  const placeholders = normalized.map(() => "?").join(", ");
  const rows: { entity_key: string }[] = await db.select(
    `SELECT entity_key FROM deleted_tombstones
     WHERE entity_type = ? AND entity_key IN (${placeholders})
     LIMIT 1`,
    [entityType, ...normalized]
  );
  return rows.length > 0;
}

export async function clearTombstones(
  entityType: TombstoneEntityType,
  keys: Array<string | number | null | undefined>
): Promise<void> {
  const normalized = normalizeKeys(keys);
  if (normalized.length === 0) return;
  const db = await tombstoneDb();
  if (!db) return;
  const placeholders = normalized.map(() => "?").join(", ");
  await db.execute(
    `DELETE FROM deleted_tombstones
     WHERE entity_type = ? AND entity_key IN (${placeholders})`,
    [entityType, ...normalized]
  );
}

export async function clearAllTombstones(
  entityType: TombstoneEntityType
): Promise<void> {
  const db = await tombstoneDb();
  if (!db) return;
  await db.execute(
    `DELETE FROM deleted_tombstones WHERE entity_type = ?`,
    [entityType]
  );
}
