import { getDb, isTauri, now } from "./sqliteDb";
import { getAccessToken } from "./authBridge";
import { getGoApiBaseUrl } from "@/infrastructure/api/apiConfig";
import type { CreateNodeRequest, NodeDto, NodeKind, UpdateNodeRequest } from "@/core/interfaces/node";
import { getNodeKindDescriptor } from "@/core/nodes/nodeRegistry";

interface LocalNodeRow {
  id: string;
  parent_id: string | null;
  kind: string;
  title: string;
  slug: string;
  status: string;
  sort_order: number;
  metadata: string | null;
  content: string | null;
  content_hash: string | null;
  version: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

const LS_NODES_KEY = "tomo_local_nodes_v2";
export const NODES_CHANGED_EVENT = "tomo:nodes-changed";

let _nodeSchemaInit: Promise<void> | null = null;
let _nodeSyncInFlight: Promise<NodeDto[]> | null = null;

function emitNodesChanged() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(NODES_CHANGED_EVENT));
  }
}

function generateNodeId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `node-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function rowToNodeDto(r: LocalNodeRow): NodeDto {
  return {
    id: r.id,
    parentId: r.parent_id ?? null,
    kind: r.kind as NodeKind,
    title: r.title,
    slug: r.slug ?? "",
    status: r.status ?? "DRAFT",
    sortOrder: r.sort_order ?? 0,
    metadata: r.metadata ?? null,
    content: r.content ?? null,
    contentHash: r.content_hash ?? null,
    version: r.version ?? 1,
    deletedAt: r.deleted_at ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function readLsNodes(): NodeDto[] {
  try {
    const raw = window.localStorage.getItem(LS_NODES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLsNodes(nodes: NodeDto[]): void {
  try {
    window.localStorage.setItem(LS_NODES_KEY, JSON.stringify(nodes));
  } catch {
    // ignore storage quota errors
  }
}

async function ensureNodeSchema() {
  const db = await getDb();
  if (!db) return;
  await db.execute(`
    CREATE TABLE IF NOT EXISTS nodes (
      id           TEXT PRIMARY KEY,
      parent_id    TEXT,
      kind         TEXT NOT NULL,
      title        TEXT NOT NULL,
      slug         TEXT NOT NULL DEFAULT '',
      status       TEXT NOT NULL DEFAULT 'DRAFT',
      sort_order   INTEGER NOT NULL DEFAULT 0,
      metadata     TEXT,
      content      TEXT,
      content_hash TEXT,
      version      INTEGER NOT NULL DEFAULT 1,
      deleted_at   TEXT,
      created_at   TEXT NOT NULL,
      updated_at   TEXT NOT NULL
    )
  `);
  await migrateLegacyLocalTablesToNodes(db);
}

/**
 * Idempotently copies existing local folders, docs, and canvases into the unified `nodes` table.
 */
async function migrateLegacyLocalTablesToNodes(db: NonNullable<Awaited<ReturnType<typeof getDb>>>) {
  try {
    const existingRows: { id: string }[] = await db.select("SELECT id FROM nodes");
    const existing = new Set(existingRows.map((r) => r.id));

    // 1. Legacy folders
    try {
      const folders: {
        id: string;
        name: string;
        parent_id: string | null;
        deleted_at: string | null;
        created_at: string;
        updated_at: string;
      }[] = await db.select("SELECT id, name, parent_id, deleted_at, created_at, updated_at FROM folders");
      for (const f of folders) {
        if (existing.has(f.id)) continue;
        await db.execute(
          `INSERT OR IGNORE INTO nodes (id, parent_id, kind, title, slug, status, sort_order, metadata, content, version, deleted_at, created_at, updated_at)
           VALUES (?, ?, 'folder', ?, '', 'PUBLISHED', 0, NULL, NULL, 1, ?, ?, ?)`,
          [f.id, f.parent_id, f.name, f.deleted_at, f.created_at, f.updated_at]
        );
        existing.add(f.id);
      }
    } catch {
      // folders table may not exist yet
    }

    // 2. Legacy docs
    try {
      const docs: {
        local_id: string;
        backend_uuid: string | null;
        slug: string | null;
        title: string;
        content: string | null;
        metadata: string | null;
        status: number;
        updated_at: string;
      }[] = await db.select(
        "SELECT local_id, backend_uuid, slug, title, content, metadata, status, updated_at FROM docs"
      );
      for (const d of docs) {
        const id = d.backend_uuid || d.slug || d.local_id;
        if (!id || existing.has(id)) continue;
        let parentId: string | null = null;
        let deletedAt: string | null = null;
        if (d.metadata) {
          try {
            const parsed = JSON.parse(d.metadata) as { folderId?: string | null; deletedAt?: string | null };
            parentId = parsed.folderId ?? null;
            deletedAt = parsed.deletedAt ?? null;
          } catch {
            // ignore
          }
        }
        const status = d.status === 1 ? "PUBLISHED" : "DRAFT";
        await db.execute(
          `INSERT OR IGNORE INTO nodes (id, parent_id, kind, title, slug, status, sort_order, metadata, content, version, deleted_at, created_at, updated_at)
           VALUES (?, ?, 'doc', ?, ?, ?, 0, ?, ?, 1, ?, ?, ?)`,
          [id, parentId, d.title || "Untitled", d.slug || d.local_id, status, d.metadata, d.content, deletedAt, d.updated_at, d.updated_at]
        );
        existing.add(id);
      }
    } catch {
      // docs table may not exist yet
    }
  } catch {
    // non-fatal migration guard
  }
}

async function nodeDb() {
  if (!isTauri()) return null;
  if (!_nodeSchemaInit) {
    _nodeSchemaInit = ensureNodeSchema().then(() => undefined);
  }
  await _nodeSchemaInit;
  return getDb();
}

export async function listNodesFromLocal(options?: {
  kind?: NodeKind;
  parentId?: string | null;
  includeDeleted?: boolean;
}): Promise<NodeDto[]> {
  const includeDeleted = options?.includeDeleted ?? false;
  const db = await nodeDb();
  if (!db) {
    let items = readLsNodes();
    if (!includeDeleted) items = items.filter((n) => !n.deletedAt);
    if (options?.kind) items = items.filter((n) => n.kind === options.kind);
    if (options && "parentId" in options) items = items.filter((n) => n.parentId === (options.parentId ?? null));
    return items;
  }

  const clauses: string[] = [];
  const params: unknown[] = [];
  if (!includeDeleted) clauses.push("deleted_at IS NULL");
  if (options?.kind) {
    clauses.push("kind = ?");
    params.push(options.kind);
  }
  if (options && "parentId" in options) {
    if (options.parentId == null) {
      clauses.push("parent_id IS NULL");
    } else {
      clauses.push("parent_id = ?");
      params.push(options.parentId);
    }
  }
  const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
  const rows: LocalNodeRow[] = await db.select(
    `SELECT * FROM nodes ${where} ORDER BY sort_order ASC, updated_at DESC`,
    params
  );
  return rows.map(rowToNodeDto);
}

export async function getNodeFromLocal(id: string): Promise<NodeDto | null> {
  const db = await nodeDb();
  if (!db) {
    return readLsNodes().find((n) => n.id === id || n.slug === id) ?? null;
  }
  const rows: LocalNodeRow[] = await db.select("SELECT * FROM nodes WHERE id = ? OR slug = ? LIMIT 1", [id, id]);
  return rows.length > 0 ? rowToNodeDto(rows[0]) : null;
}

export async function createNodeInLocal(req: CreateNodeRequest): Promise<NodeDto> {
  const desc = getNodeKindDescriptor(req.kind);
  const ts = now();
  const node: NodeDto = {
    id: req.id?.trim() || generateNodeId(),
    parentId: req.parentId ?? null,
    kind: req.kind,
    title: req.title?.trim() || desc.defaultTitle,
    slug: req.slug?.trim() || "",
    status: req.status || desc.defaultStatus || "DRAFT",
    sortOrder: req.sortOrder ?? 0,
    metadata: req.metadata ?? (desc.defaultMetadata ? JSON.stringify(desc.defaultMetadata()) : null),
    content: req.content !== undefined ? req.content : (desc.defaultContent ? desc.defaultContent() : null),
    version: 1,
    deletedAt: null,
    createdAt: ts,
    updatedAt: ts,
  };

  const db = await nodeDb();
  if (!db) {
    const all = readLsNodes();
    all.push(node);
    writeLsNodes(all);
    emitNodesChanged();
    void syncNodesWithServer().catch(() => {});
    return node;
  }

  await db.execute(
    `INSERT INTO nodes (id, parent_id, kind, title, slug, status, sort_order, metadata, content, version, deleted_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
    [
      node.id,
      node.parentId,
      node.kind,
      node.title,
      node.slug,
      node.status,
      node.sortOrder,
      node.metadata,
      node.content,
      node.version ?? 1,
      node.createdAt,
      node.updatedAt,
    ]
  );
  emitNodesChanged();
  void syncNodesWithServer().catch(() => {});
  return node;
}

export async function updateNodeInLocal(id: string, req: UpdateNodeRequest): Promise<NodeDto | null> {
  const existing = await getNodeFromLocal(id);
  if (!existing) return null;
  const ts = now();
  const updated: NodeDto = {
    ...existing,
    parentId: req.parentId !== undefined ? req.parentId : existing.parentId,
    title: req.title !== undefined ? req.title : existing.title,
    slug: req.slug !== undefined ? req.slug : existing.slug,
    status: req.status !== undefined ? req.status : existing.status,
    sortOrder: req.sortOrder !== undefined ? req.sortOrder : existing.sortOrder,
    metadata: req.metadata !== undefined ? req.metadata : existing.metadata,
    content: req.content !== undefined ? req.content : existing.content,
    deletedAt: req.deletedAt !== undefined ? req.deletedAt : existing.deletedAt,
    version: (existing.version ?? 1) + 1,
    updatedAt: ts,
  };

  const db = await nodeDb();
  if (!db) {
    const all = readLsNodes().map((n) => (n.id === existing.id ? updated : n));
    writeLsNodes(all);
    emitNodesChanged();
    void syncNodesWithServer().catch(() => {});
    return updated;
  }

  await db.execute(
    `UPDATE nodes SET parent_id = ?, title = ?, slug = ?, status = ?, sort_order = ?, metadata = ?, content = ?, version = ?, deleted_at = ?, updated_at = ? WHERE id = ?`,
    [
      updated.parentId,
      updated.title,
      updated.slug,
      updated.status,
      updated.sortOrder,
      updated.metadata,
      updated.content,
      updated.version ?? 1,
      updated.deletedAt,
      updated.updatedAt,
      existing.id,
    ]
  );
  emitNodesChanged();
  void syncNodesWithServer().catch(() => {});
  return updated;
}

export async function batchMoveNodesInLocal(ids: string[], parentId: string | null): Promise<void> {
  if (ids.length === 0) return;
  const ts = now();
  const idSet = new Set(ids);
  const db = await nodeDb();
  if (!db) {
    const all = readLsNodes().map((n) =>
      idSet.has(n.id) && n.id !== parentId ? { ...n, parentId, updatedAt: ts } : n
    );
    writeLsNodes(all);
    emitNodesChanged();
    void syncNodesWithServer().catch(() => {});
    return;
  }

  const placeholders = ids.map(() => "?").join(", ");
  await db.execute(
    `UPDATE nodes SET parent_id = ?, updated_at = ? WHERE id IN (${placeholders})`,
    [parentId, ts, ...ids]
  );
  emitNodesChanged();
  void syncNodesWithServer().catch(() => {});
}

export async function batchDeleteNodesInLocal(ids: string[], forever = false): Promise<void> {
  if (ids.length === 0) return;
  const ts = now();
  const idSet = new Set(ids);
  const db = await nodeDb();
  if (!db) {
    const all = readLsNodes();
    const next = forever
      ? all.filter((n) => !idSet.has(n.id))
      : all.map((n) => (idSet.has(n.id) ? { ...n, deletedAt: n.deletedAt ?? ts, updatedAt: ts } : n));
    writeLsNodes(next);
    emitNodesChanged();
    void syncNodesWithServer().catch(() => {});
    return;
  }

  const placeholders = ids.map(() => "?").join(", ");
  if (forever) {
    await db.execute(`DELETE FROM nodes WHERE id IN (${placeholders})`, ids);
  } else {
    await db.execute(
      `UPDATE nodes SET deleted_at = COALESCE(deleted_at, ?), updated_at = ? WHERE id IN (${placeholders})`,
      [ts, ts, ...ids]
    );
  }
  emitNodesChanged();
  void syncNodesWithServer().catch(() => {});
}

function normalizeRemoteNode(raw: unknown): NodeDto | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === "string" ? obj.id : "";
  if (!id) return null;
  const ts = now();
  return {
    id,
    ownerId: (obj.ownerId as string) ?? (obj.owner_id as string) ?? undefined,
    parentId: (obj.parentId as string | null) ?? (obj.parent_id as string | null) ?? null,
    kind: ((obj.kind as string) || "doc") as NodeKind,
    title: typeof obj.title === "string" ? obj.title : "Untitled",
    slug: typeof obj.slug === "string" ? obj.slug : "",
    status: typeof obj.status === "string" ? obj.status : "DRAFT",
    sortOrder: typeof obj.sortOrder === "number" ? obj.sortOrder : Number(obj.sort_order ?? 0),
    metadata: (obj.metadata as string | null) ?? null,
    content: (obj.content as string | null) ?? null,
    contentHash: (obj.contentHash as string | null) ?? (obj.content_hash as string | null) ?? null,
    version: typeof obj.version === "number" ? obj.version : 1,
    deletedAt: (obj.deletedAt as string | null) ?? (obj.deleted_at as string | null) ?? null,
    createdAt: (obj.createdAt as string) ?? (obj.created_at as string) ?? ts,
    updatedAt: (obj.updatedAt as string) ?? (obj.updated_at as string) ?? ts,
  };
}

/**
 * Bidirectional LWW sync of all local nodes with Go backend (`POST /nodes/sync`).
 */
export async function syncNodesWithServer(): Promise<NodeDto[]> {
  if (_nodeSyncInFlight) return _nodeSyncInFlight;
  _nodeSyncInFlight = (async () => {
    const localNodes = await listNodesFromLocal({ includeDeleted: true });
    const token = await getAccessToken();
    if (!token || token === "local-standalone-token") {
      return localNodes;
    }

    const res = await fetch(`${getGoApiBaseUrl()}/nodes/sync`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        nodes: localNodes.map((n) => ({
          id: n.id,
          parent_id: n.parentId,
          kind: n.kind,
          title: n.title,
          slug: n.slug,
          status: n.status,
          sort_order: n.sortOrder,
          metadata: n.metadata ?? "",
          content: n.content ?? "",
          content_hash: n.contentHash ?? "",
          deleted_at: n.deletedAt,
          created_at: n.createdAt,
          updated_at: n.updatedAt,
        })),
      }),
    });

    if (!res.ok) {
      return localNodes;
    }

    const json = await res.json();
    const rawItems = json?.data?.items ?? json?.items;
    if (!Array.isArray(rawItems)) {
      return localNodes;
    }

    const remoteNodes = rawItems
      .map(normalizeRemoteNode)
      .filter((n): n is NodeDto => n !== null);

    const localById = new Map(localNodes.map((n) => [n.id, n]));
    const db = await nodeDb();
    let changed = false;

    if (!db) {
      const merged = new Map(localNodes.map((n) => [n.id, n]));
      for (const remote of remoteNodes) {
        const local = merged.get(remote.id);
        if (!local) {
          merged.set(remote.id, remote);
          changed = true;
        } else {
          const remoteTs = Date.parse(remote.updatedAt) || 0;
          const localTs = Date.parse(local.updatedAt) || 0;
          if (remoteTs >= localTs && remote.updatedAt !== local.updatedAt) {
            merged.set(remote.id, remote);
            changed = true;
          }
        }
      }
      if (changed) {
        writeLsNodes(Array.from(merged.values()));
        emitNodesChanged();
      }
      return Array.from(merged.values());
    }

    for (const remote of remoteNodes) {
      const local = localById.get(remote.id);
      if (!local) {
        await db.execute(
          `INSERT INTO nodes (id, parent_id, kind, title, slug, status, sort_order, metadata, content, content_hash, version, deleted_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            remote.id,
            remote.parentId,
            remote.kind,
            remote.title,
            remote.slug,
            remote.status,
            remote.sortOrder,
            remote.metadata,
            remote.content,
            remote.contentHash ?? null,
            remote.version ?? 1,
            remote.deletedAt,
            remote.createdAt,
            remote.updatedAt,
          ]
        );
        changed = true;
      } else {
        const remoteTs = Date.parse(remote.updatedAt) || 0;
        const localTs = Date.parse(local.updatedAt) || 0;
        if (
          remoteTs >= localTs &&
          (local.title !== remote.title ||
            local.parentId !== remote.parentId ||
            local.deletedAt !== remote.deletedAt ||
            local.status !== remote.status ||
            local.metadata !== remote.metadata ||
            local.updatedAt !== remote.updatedAt)
        ) {
          await db.execute(
            `UPDATE nodes SET parent_id = ?, kind = ?, title = ?, slug = ?, status = ?, sort_order = ?, metadata = ?, content = ?, content_hash = ?, version = ?, deleted_at = ?, updated_at = ? WHERE id = ?`,
            [
              remote.parentId,
              remote.kind,
              remote.title,
              remote.slug,
              remote.status,
              remote.sortOrder,
              remote.metadata,
              remote.content ?? local.content,
              remote.contentHash ?? local.contentHash ?? null,
              remote.version ?? local.version ?? 1,
              remote.deletedAt,
              remote.updatedAt,
              remote.id,
            ]
          );
          changed = true;
        }
      }
    }

    if (changed) {
      emitNodesChanged();
    }
    return listNodesFromLocal({ includeDeleted: true });
  })().finally(() => {
    _nodeSyncInFlight = null;
  });
  return _nodeSyncInFlight;
}
