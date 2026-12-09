import { getDb, isTauri, now } from "./sqliteDb";
import { getAccessToken } from "./authBridge";
import { getGoApiBaseUrl } from "@/infrastructure/api/apiConfig";

export interface FolderDto {
  id: string;
  name: string;
  parentId: string | null;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface LocalFolderRow {
  id: string;
  name: string;
  parent_id: string | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

const LS_FOLDERS_KEY = "tomo_local_folders_v1";
export const FOLDERS_CHANGED_EVENT = "tomo:folders-changed";

let _folderSchemaInit: Promise<void> | null = null;

async function ensureFolderSchema() {
  const db = await getDb();
  if (!db) return;
  await db.execute(`
    CREATE TABLE IF NOT EXISTS folders (
      id         TEXT PRIMARY KEY,
      name       TEXT NOT NULL,
      parent_id  TEXT,
      deleted_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
}

async function folderDb() {
  if (!isTauri()) return null;
  if (!_folderSchemaInit) {
    _folderSchemaInit = ensureFolderSchema().then(() => undefined);
  }
  await _folderSchemaInit;
  return getDb();
}

function emitFoldersChanged() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(FOLDERS_CHANGED_EVENT));
  }
}

function rowToDto(r: LocalFolderRow): FolderDto {
  return {
    id: r.id,
    name: r.name,
    parentId: r.parent_id ?? null,
    deletedAt: r.deleted_at ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function readLsFolders(): FolderDto[] {
  try {
    const raw = window.localStorage.getItem(LS_FOLDERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLsFolders(folders: FolderDto[]): void {
  try {
    window.localStorage.setItem(LS_FOLDERS_KEY, JSON.stringify(folders));
  } catch {
    // ignore storage quota errors
  }
}

function generateFolderId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `fld-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export async function listFolders(options?: { includeDeleted?: boolean }): Promise<FolderDto[]> {
  const includeDeleted = options?.includeDeleted ?? false;
  const db = await folderDb();
  if (!db) {
    const all = readLsFolders();
    return includeDeleted ? all : all.filter((f) => !f.deletedAt);
  }
  const rows: LocalFolderRow[] = await db.select(
    includeDeleted
      ? "SELECT * FROM folders ORDER BY name COLLATE NOCASE ASC"
      : "SELECT * FROM folders WHERE deleted_at IS NULL ORDER BY name COLLATE NOCASE ASC"
  );
  return rows.map(rowToDto);
}

export async function createFolder(name: string, parentId: string | null): Promise<FolderDto> {
  const trimmed = name.trim() || "Untitled Folder";
  const ts = now();
  const folder: FolderDto = {
    id: generateFolderId(),
    name: trimmed,
    parentId: parentId ?? null,
    deletedAt: null,
    createdAt: ts,
    updatedAt: ts,
  };

  const db = await folderDb();
  if (!db) {
    const all = readLsFolders();
    all.push(folder);
    writeLsFolders(all);
    emitFoldersChanged();
    void syncFoldersWithServer().catch(() => {});
    return folder;
  }

  await db.execute(
    `INSERT INTO folders (id, name, parent_id, deleted_at, created_at, updated_at)
     VALUES (?, ?, ?, NULL, ?, ?)`,
    [folder.id, folder.name, folder.parentId, folder.createdAt, folder.updatedAt]
  );
  emitFoldersChanged();
  void syncFoldersWithServer().catch(() => {});
  return folder;
}

export async function renameFolder(id: string, name: string): Promise<void> {
  const trimmed = name.trim() || "Untitled Folder";
  const ts = now();
  const db = await folderDb();
  if (!db) {
    const all = readLsFolders().map((f) =>
      f.id === id ? { ...f, name: trimmed, updatedAt: ts } : f
    );
    writeLsFolders(all);
    emitFoldersChanged();
    void syncFoldersWithServer().catch(() => {});
    return;
  }

  await db.execute(
    "UPDATE folders SET name = ?, updated_at = ? WHERE id = ?",
    [trimmed, ts, id]
  );
  emitFoldersChanged();
  void syncFoldersWithServer().catch(() => {});
}

function collectSubtreeIds(all: FolderDto[], rootId: string): Set<string> {
  const result = new Set<string>([rootId]);
  let added = true;
  while (added) {
    added = false;
    for (const f of all) {
      if (f.parentId && result.has(f.parentId) && !result.has(f.id)) {
        result.add(f.id);
        added = true;
      }
    }
  }
  return result;
}

export async function moveFolder(id: string, newParentId: string | null): Promise<void> {
  const all = await listFolders({ includeDeleted: true });
  const subtree = collectSubtreeIds(all, id);
  if (newParentId && subtree.has(newParentId)) {
    throw new Error("Không thể di chuyển thư mục vào chính thư mục con của nó.");
  }
  const ts = now();
  const db = await folderDb();
  if (!db) {
    const updated = all.map((f) =>
      f.id === id ? { ...f, parentId: newParentId ?? null, updatedAt: ts } : f
    );
    writeLsFolders(updated);
    emitFoldersChanged();
    void syncFoldersWithServer().catch(() => {});
    return;
  }

  await db.execute(
    "UPDATE folders SET parent_id = ?, updated_at = ? WHERE id = ?",
    [newParentId ?? null, ts, id]
  );
  emitFoldersChanged();
  void syncFoldersWithServer().catch(() => {});
}

export async function moveFoldersBatch(ids: string[], newParentId: string | null): Promise<void> {
  if (ids.length === 0) return;
  const all = await listFolders({ includeDeleted: true });
  const idSet = new Set(ids);
  for (const id of ids) {
    const subtree = collectSubtreeIds(all, id);
    if (newParentId && subtree.has(newParentId)) {
      throw new Error("Không thể di chuyển thư mục vào chính thư mục con của nó.");
    }
  }
  const ts = now();
  const db = await folderDb();
  if (!db) {
    const updated = all.map((f) =>
      idSet.has(f.id) ? { ...f, parentId: newParentId ?? null, updatedAt: ts } : f
    );
    writeLsFolders(updated);
    emitFoldersChanged();
    void syncFoldersWithServer().catch(() => {});
    return;
  }

  const placeholders = ids.map(() => "?").join(", ");
  await db.execute(
    `UPDATE folders SET parent_id = ?, updated_at = ? WHERE id IN (${placeholders})`,
    [newParentId ?? null, ts, ...ids]
  );
  emitFoldersChanged();
  void syncFoldersWithServer().catch(() => {});
}

export async function softDeleteFolder(id: string): Promise<string[]> {
  const all = await listFolders({ includeDeleted: true });
  const subtreeIds = collectSubtreeIds(all, id);
  const idList = Array.from(subtreeIds);
  if (idList.length === 0) return [];
  const ts = now();
  const db = await folderDb();

  if (!db) {
    const updated = all.map((f) =>
      subtreeIds.has(f.id) && !f.deletedAt ? { ...f, deletedAt: ts, updatedAt: ts } : f
    );
    writeLsFolders(updated);
    emitFoldersChanged();
    void syncFoldersWithServer().catch(() => {});
    return idList;
  }

  const placeholders = idList.map(() => "?").join(", ");
  await db.execute(
    `UPDATE folders SET deleted_at = COALESCE(deleted_at, ?), updated_at = ? WHERE id IN (${placeholders})`,
    [ts, ts, ...idList]
  );
  emitFoldersChanged();
  void syncFoldersWithServer().catch(() => {});
  return idList;
}

export async function restoreFolder(id: string): Promise<void> {
  const all = await listFolders({ includeDeleted: true });
  const byId = new Map(all.map((f) => [f.id, f]));
  const target = byId.get(id);
  if (!target) return;

  // If parent no longer exists or is still deleted, restore to Root (null)
  const parent = target.parentId ? byId.get(target.parentId) : null;
  const nextParentId = parent && !parent.deletedAt ? parent.id : null;
  const subtreeIds = collectSubtreeIds(all, id);
  const ts = now();

  const db = await folderDb();
  if (!db) {
    const updated = all.map((f) => {
      if (f.id === id) {
        return { ...f, parentId: nextParentId, deletedAt: null, updatedAt: ts };
      }
      if (subtreeIds.has(f.id)) {
        return { ...f, deletedAt: null, updatedAt: ts };
      }
      return f;
    });
    writeLsFolders(updated);
    emitFoldersChanged();
    void syncFoldersWithServer().catch(() => {});
    return;
  }

  await db.execute(
    "UPDATE folders SET parent_id = ?, deleted_at = NULL, updated_at = ? WHERE id = ?",
    [nextParentId, ts, id]
  );
  for (const fid of subtreeIds) {
    if (fid !== id) {
      await db.execute(
        "UPDATE folders SET deleted_at = NULL, updated_at = ? WHERE id = ?",
        [ts, fid]
      );
    }
  }
  emitFoldersChanged();
  void syncFoldersWithServer().catch(() => {});
}

export async function purgeFolderForever(id: string): Promise<string[]> {
  const all = await listFolders({ includeDeleted: true });
  const subtreeIds = collectSubtreeIds(all, id);
  const idList = Array.from(subtreeIds);
  const db = await folderDb();
  if (!db) {
    const remaining = all.filter((f) => !subtreeIds.has(f.id));
    writeLsFolders(remaining);
    emitFoldersChanged();
    void deleteFoldersOnServer(idList).catch(() => {});
    return idList;
  }

  for (const fid of subtreeIds) {
    await db.execute("DELETE FROM folders WHERE id = ?", [fid]);
  }
  emitFoldersChanged();
  void deleteFoldersOnServer(idList).catch(() => {});
  return idList;
}

export async function purgeExpiredFolders(retentionDays = 30): Promise<string[]> {
  const all = await listFolders({ includeDeleted: true });
  const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
  const expiredIds = all
    .filter((f) => f.deletedAt && Date.parse(f.deletedAt) <= cutoff)
    .map((f) => f.id);

  if (expiredIds.length === 0) return [];
  const expiredSet = new Set(expiredIds);
  const db = await folderDb();
  if (!db) {
    writeLsFolders(all.filter((f) => !expiredSet.has(f.id)));
    emitFoldersChanged();
    return expiredIds;
  }

  for (const fid of expiredIds) {
    await db.execute("DELETE FROM folders WHERE id = ?", [fid]);
  }
  emitFoldersChanged();
  void deleteFoldersOnServer(expiredIds).catch(() => {});
  return expiredIds;
}

let _folderSyncInFlight: Promise<FolderDto[]> | null = null;

function normalizeRemoteFolder(raw: unknown): FolderDto | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === "string" ? obj.id : "";
  if (!id) return null;
  const ts = now();
  return {
    id,
    name: typeof obj.name === "string" && obj.name ? obj.name : "Untitled Folder",
    parentId: (obj.parentId as string | null) ?? (obj.parent_id as string | null) ?? null,
    deletedAt: (obj.deletedAt as string | null) ?? (obj.deleted_at as string | null) ?? null,
    createdAt: (obj.createdAt as string) ?? (obj.created_at as string) ?? ts,
    updatedAt: (obj.updatedAt as string) ?? (obj.updated_at as string) ?? ts,
  };
}

async function deleteFoldersOnServer(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const token = await getAccessToken();
  if (!token || token === "local-standalone-token") return;
  const base = getGoApiBaseUrl();
  await Promise.all(
    ids.map((id) =>
      fetch(`${base}/folders/${encodeURIComponent(id)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {})
    )
  );
}

/**
 * Bidirectional LWW sync of local folders with Go backend (`/folders/sync`).
 */
export async function syncFoldersWithServer(): Promise<FolderDto[]> {
  if (_folderSyncInFlight) return _folderSyncInFlight;
  _folderSyncInFlight = (async () => {
    const localFolders = await listFolders({ includeDeleted: true });
    const token = await getAccessToken();
    if (!token || token === "local-standalone-token") {
      return localFolders;
    }

    const res = await fetch(`${getGoApiBaseUrl()}/folders/sync`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        folders: localFolders.map((f) => ({
          id: f.id,
          name: f.name,
          parent_id: f.parentId,
          deleted_at: f.deletedAt,
          created_at: f.createdAt,
          updated_at: f.updatedAt,
        })),
      }),
    });

    if (!res.ok) {
      return localFolders;
    }

    const json = await res.json();
    const rawItems = json?.data?.items ?? json?.items;
    if (!Array.isArray(rawItems)) {
      return localFolders;
    }

    const remoteFolders = rawItems
      .map(normalizeRemoteFolder)
      .filter((f): f is FolderDto => f !== null);

    const localById = new Map(localFolders.map((f) => [f.id, f]));
    const db = await folderDb();
    let changed = false;

    if (!db) {
      const merged = new Map(localFolders.map((f) => [f.id, f]));
      for (const remote of remoteFolders) {
        const local = merged.get(remote.id);
        if (!local) {
          merged.set(remote.id, remote);
          changed = true;
        } else {
          const remoteTs = Date.parse(remote.updatedAt) || 0;
          const localTs = Date.parse(local.updatedAt) || 0;
          if (
            remoteTs >= localTs &&
            (local.name !== remote.name ||
              local.parentId !== remote.parentId ||
              local.deletedAt !== remote.deletedAt ||
              local.updatedAt !== remote.updatedAt)
          ) {
            merged.set(remote.id, remote);
            changed = true;
          }
        }
      }
      if (changed) {
        writeLsFolders(Array.from(merged.values()));
        emitFoldersChanged();
      }
      return Array.from(merged.values());
    }

    for (const remote of remoteFolders) {
      const local = localById.get(remote.id);
      if (!local) {
        await db.execute(
          `INSERT INTO folders (id, name, parent_id, deleted_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [remote.id, remote.name, remote.parentId, remote.deletedAt, remote.createdAt, remote.updatedAt]
        );
        changed = true;
      } else {
        const remoteTs = Date.parse(remote.updatedAt) || 0;
        const localTs = Date.parse(local.updatedAt) || 0;
        if (
          remoteTs >= localTs &&
          (local.name !== remote.name ||
            local.parentId !== remote.parentId ||
            local.deletedAt !== remote.deletedAt ||
            local.updatedAt !== remote.updatedAt)
        ) {
          await db.execute(
            `UPDATE folders SET name = ?, parent_id = ?, deleted_at = ?, updated_at = ? WHERE id = ?`,
            [remote.name, remote.parentId, remote.deletedAt, remote.updatedAt, remote.id]
          );
          changed = true;
        }
      }
    }

    if (changed) {
      emitFoldersChanged();
    }
    return listFolders({ includeDeleted: true });
  })().finally(() => {
    _folderSyncInFlight = null;
  });
  return _folderSyncInFlight;
}
