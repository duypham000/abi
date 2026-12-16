
function parseOrHashId(localId: string, prefix: string): number {
  if (localId.startsWith(prefix)) {
    const num = Number(localId.slice(prefix.length));
    if (!isNaN(num) && num > 0) return num;
  }
  const digits = localId.replace(/\D/g, '');
  if (digits.length > 0) {
    const num = Number(digits.slice(-9));
    if (!isNaN(num) && num > 0) return num;
  }
  let hash = 0;
  for (let i = 0; i < localId.length; i++) {
    hash = (hash << 5) - hash + localId.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash) || Date.now();
}
import type { CanvasDto, CanvasRequest } from "@/core/interfaces/canvas";
import type { PageResult } from "@/infrastructure/api/baseApi";
import { getDb, isTauri, now } from "./sqliteDb";
import { computeCanvasHash } from "@/core/utils/contentHash";
import { recordTombstones, hasTombstone } from "./tombstoneService";

export interface LocalCanvas {
  local_id: string;
  backend_id: number | null;
  backend_uuid?: string | null;
  slug?: string | null;
  title: string;
  scene: string | null;
  metadata: string | null;
  status: number;
  last_synced: string | null;
  updated_at: string;
  deleted: number;
  is_dirty: number;
  content_hash?: string | null;
}

let _canvasSchemaInit: Promise<void> | null = null;

async function ensureCanvasSchema() {
  const db = await getDb();
  if (!db) return;
  await db.execute(`
    CREATE TABLE IF NOT EXISTS canvas (
      local_id     TEXT    PRIMARY KEY,
      backend_id   INTEGER,
      backend_uuid TEXT,
      slug         TEXT,
      title        TEXT    NOT NULL DEFAULT 'Untitled Canvas',
      scene        TEXT,
      metadata     TEXT,
      status       INTEGER NOT NULL DEFAULT 0,
      last_synced  TEXT,
      updated_at   TEXT    NOT NULL,
      deleted      INTEGER NOT NULL DEFAULT 0,
      is_dirty     INTEGER NOT NULL DEFAULT 0,
      content_hash TEXT
    )
  `);

  const cols: { name: string }[] = await db.select("PRAGMA table_info(canvas)");
  const existing = new Set(cols.map((c) => c.name));
  const migrations: [string, string][] = [
    ["is_dirty", "ALTER TABLE canvas ADD COLUMN is_dirty INTEGER NOT NULL DEFAULT 0"],
    ["content_hash", "ALTER TABLE canvas ADD COLUMN content_hash TEXT"],
    ["backend_uuid", "ALTER TABLE canvas ADD COLUMN backend_uuid TEXT"],
    ["slug", "ALTER TABLE canvas ADD COLUMN slug TEXT"],
  ];
  for (const [col, sql] of migrations) {
    if (!existing.has(col)) {
      try {
        await db.execute(sql);
      } catch {
        /* already exists */
      }
    }
  }
}

async function canvasDb() {
  if (!isTauri()) return null;
  if (!_canvasSchemaInit) {
    _canvasSchemaInit = ensureCanvasSchema().then(() => undefined);
  }
  await _canvasSchemaInit;
  return getDb();
}

function rowToCanvasDto(r: LocalCanvas): CanvasDto {
  const idNum = r.backend_id ?? parseOrHashId(r.local_id, "canvas-");
  return {
    id: idNum,
    title: r.title || "Untitled Canvas",
    scene: r.scene,
    metadata: r.metadata,
    status: (r.status as 0 | 1) ?? 0,
    lastSync: r.last_synced,
    createdBy: null,
    backendUuid: r.backend_uuid ?? null,
    slug: r.slug ?? null,
    updatedAt: r.updated_at ?? null,
  };
}

export async function listCanvasFromSqlite(params?: { page?: number; size?: number }): Promise<PageResult<CanvasDto>> {
  const db = await canvasDb();
  if (!db) return { items: [], total: 0, page: 0, pageSize: 20 };
  const rows: LocalCanvas[] = await db.select(
    "SELECT * FROM canvas WHERE deleted = 0 ORDER BY updated_at DESC"
  );
  const items = rows.map(rowToCanvasDto);
  return {
    items,
    total: items.length,
    page: params?.page ?? 0,
    pageSize: params?.size ?? (items.length || 20),
  };
}

export async function getCanvasFromSqlite(id: number | string): Promise<CanvasDto | null> {
  const db = await canvasDb();
  if (!db) return null;
  const numId = typeof id === "number" ? id : Number(id);
  const strId = String(id);
  const rows: LocalCanvas[] = await db.select(
    "SELECT * FROM canvas WHERE (backend_id = ? OR backend_uuid = ? OR slug = ? OR local_id = ? OR local_id = ?) AND deleted = 0 LIMIT 1",
    [numId || -1, strId, strId, strId, `canvas-${strId}`]
  );
  if (!rows.length) return null;
  return rowToCanvasDto(rows[0]);
}

export async function createCanvasInSqlite(req: CanvasRequest): Promise<CanvasDto> {
  const db = await canvasDb();
  const ts = now();
  let nextId = Date.now();
  if (db) {
    const res = await db.select("SELECT MAX(COALESCE(backend_id, 0)) as max_id FROM canvas");
    if (res && res[0] && typeof res[0].max_id === "number" && res[0].max_id > 0) {
      nextId = res[0].max_id + 1;
    }
  }
  const localId = `canvas-${nextId}`;
  const title = req.title || "Untitled Canvas";
  const scene = req.scene ?? null;
  const metadata = req.metadata ?? null;
  const status = req.status ?? 0;
  const hash = await computeCanvasHash({ title, scene, metadata });

  if (db) {
    await db.execute(
      `INSERT INTO canvas (local_id, backend_id, title, scene, metadata, status, updated_at, deleted, is_dirty, content_hash)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?)`,
      [localId, nextId, title, scene, metadata, status, ts, hash]
    );
  }

  return {
    id: nextId,
    title,
    scene,
    metadata,
    status: (status as 0 | 1) ?? 0,
    lastSync: ts,
    createdBy: null,
  };
}

export async function updateCanvasInSqlite(id: number, req: CanvasRequest): Promise<CanvasDto> {
  const db = await canvasDb();
  const ts = now();
  const strId = String(id);

  if (db) {
    await db.execute(
      `UPDATE canvas SET
         title = COALESCE(?, title),
         scene = COALESCE(?, scene),
         metadata = COALESCE(?, metadata),
         status = COALESCE(?, status),
         updated_at = ?
       WHERE backend_id = ? OR local_id = ? OR local_id = ?`,
      [
        req.title ?? null,
        req.scene ?? null,
        req.metadata ?? null,
        req.status ?? null,
        ts,
        id,
        strId,
        `canvas-${strId}`,
      ]
    );
  }

  const existing = await getCanvasFromSqlite(id);
  if (existing) return existing;

  return {
    id,
    title: req.title ?? "Untitled Canvas",
    scene: req.scene ?? null,
    metadata: req.metadata ?? null,
    status: (req.status as 0 | 1) ?? 0,
    lastSync: ts,
    createdBy: null,
  };
}

export async function deleteCanvasFromSqlite(id: number | string): Promise<void> {
  const db = await canvasDb();
  if (!db) return;
  const numId = typeof id === "number" ? id : Number(id);
  const strId = String(id).trim();
  const withPrefix = strId.startsWith("canvas-") ? strId : `canvas-${strId}`;
  const effectiveNumId = Number.isFinite(numId) && numId > 0 ? numId : -1;

  const rows: LocalCanvas[] = await db.select(
    `SELECT local_id, backend_id, backend_uuid, slug FROM canvas
     WHERE backend_id = ? OR backend_uuid = ? OR local_id = ? OR local_id = ? OR slug = ? OR slug = ?`,
    [effectiveNumId, strId, strId, withPrefix, strId, withPrefix]
  );

  const tombstoneKeys: Array<string | number | null | undefined> = [
    id,
    effectiveNumId > 0 ? effectiveNumId : null,
    effectiveNumId > 0 ? `canvas-${effectiveNumId}` : null,
    strId,
    withPrefix,
  ];
  for (const row of rows) {
    tombstoneKeys.push(row.local_id, row.backend_id, row.backend_uuid, row.slug);
  }

  await db.execute(
    "UPDATE canvas SET deleted = 1, updated_at = ? WHERE backend_id = ? OR backend_uuid = ? OR local_id = ? OR local_id = ? OR slug = ? OR slug = ?",
    [now(), effectiveNumId, strId, strId, withPrefix, strId, withPrefix]
  );
  await recordTombstones("canvas", tombstoneKeys);
}

/**
 * Restore or upsert a canvas fetched from Server/Git into SQLite (including clearing deleted=1).
 */
export async function upsertCanvasFromServerInSqlite(
  id: number,
  req: CanvasRequest,
  opts?: { ignoreTombstone?: boolean }
): Promise<CanvasDto | null> {
  const db = await canvasDb();
  const ts = now();
  const strId = String(id);
  const localId = `canvas-${id}`;
  const title = req.title || "Untitled Canvas";
  const scene = req.scene ?? null;
  const metadata = req.metadata ?? null;
  const status = req.status ?? 1;
  const lastSynced = req.lastSync ?? ts;
  const backendUuid = req.backendUuid ?? null;
  const slug = req.slug ?? null;

  if (!opts?.ignoreTombstone) {
    const isDeletedLocally = await hasTombstone("canvas", [
      id,
      localId,
      backendUuid,
      slug,
    ]);
    if (isDeletedLocally) {
      return null;
    }
  }
  const hash = await computeCanvasHash({ title, scene, metadata });

  if (db) {
    const existing: LocalCanvas[] = await db.select(
      `SELECT * FROM canvas
       WHERE (? != '' AND backend_uuid = ?)
          OR (? != '' AND slug = ?)
          OR backend_id = ?
          OR local_id = ?
          OR local_id = ?
       LIMIT 1`,
      [backendUuid ?? "", backendUuid ?? "", slug ?? "", slug ?? "", id, strId, localId]
    );
    if (existing.length > 0) {
      await db.execute(
        `UPDATE canvas SET
           title = ?,
           scene = ?,
           metadata = ?,
           status = ?,
           last_synced = ?,
           updated_at = ?,
           deleted = 0,
           is_dirty = 0,
           content_hash = ?,
           backend_uuid = COALESCE(?, backend_uuid),
           slug = COALESCE(?, slug)
         WHERE local_id = ?`,
        [title, scene, metadata, status, lastSynced, ts, hash, backendUuid, slug, existing[0].local_id]
      );
      return {
        id: existing[0].backend_id ?? id,
        title,
        scene,
        metadata,
        status: (status as 0 | 1) ?? 1,
        lastSync: lastSynced,
        createdBy: null,
        backendUuid: backendUuid ?? existing[0].backend_uuid ?? null,
        slug: slug ?? existing[0].slug ?? null,
      };
    } else {
      await db.execute(
        `INSERT INTO canvas (local_id, backend_id, backend_uuid, slug, title, scene, metadata, status, last_synced, updated_at, deleted, is_dirty, content_hash)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?)`,
        [localId, id, backendUuid, slug, title, scene, metadata, status, lastSynced, ts, hash]
      );
    }
  }

  return {
    id,
    title,
    scene,
    metadata,
    status: (status as 0 | 1) ?? 1,
    lastSync: lastSynced,
    createdBy: null,
    backendUuid,
    slug,
  };
}

export async function searchCanvasFromSqlite(q: string): Promise<CanvasDto[]> {
  const db = await canvasDb();
  if (!db || !q.trim()) return [];
  const term = `%${q.trim()}%`;
  const rows: LocalCanvas[] = await db.select(
    "SELECT * FROM canvas WHERE (title LIKE ? OR scene LIKE ?) AND deleted = 0 ORDER BY updated_at DESC",
    [term, term]
  );
  return rows.map(rowToCanvasDto);
}
