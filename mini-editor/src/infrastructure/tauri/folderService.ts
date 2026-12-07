import { getDb, isTauri, now } from "./sqliteDb";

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
    return folder;
  }

  await db.execute(
    `INSERT INTO folders (id, name, parent_id, deleted_at, created_at, updated_at)
     VALUES (?, ?, ?, NULL, ?, ?)`,
    [folder.id, folder.name, folder.parentId, folder.createdAt, folder.updatedAt]
  );
  emitFoldersChanged();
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
    return;
  }

  await db.execute(
    "UPDATE folders SET name = ?, updated_at = ? WHERE id = ?",
    [trimmed, ts, id]
  );
  emitFoldersChanged();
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
    return;
  }

  await db.execute(
    "UPDATE folders SET parent_id = ?, updated_at = ? WHERE id = ?",
    [newParentId ?? null, ts, id]
  );
  emitFoldersChanged();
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
    return;
  }

  const placeholders = ids.map(() => "?").join(", ");
  await db.execute(
    `UPDATE folders SET parent_id = ?, updated_at = ? WHERE id IN (${placeholders})`,
    [newParentId ?? null, ts, ...ids]
  );
  emitFoldersChanged();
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
    return idList;
  }

  const placeholders = idList.map(() => "?").join(", ");
  await db.execute(
    `UPDATE folders SET deleted_at = COALESCE(deleted_at, ?), updated_at = ? WHERE id IN (${placeholders})`,
    [ts, ts, ...idList]
  );
  emitFoldersChanged();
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
}

export async function purgeFolderForever(id: string): Promise<string[]> {
  const all = await listFolders({ includeDeleted: true });
  const subtreeIds = collectSubtreeIds(all, id);
  const db = await folderDb();
  if (!db) {
    const remaining = all.filter((f) => !subtreeIds.has(f.id));
    writeLsFolders(remaining);
    emitFoldersChanged();
    return Array.from(subtreeIds);
  }

  for (const fid of subtreeIds) {
    await db.execute("DELETE FROM folders WHERE id = ?", [fid]);
  }
  emitFoldersChanged();
  return Array.from(subtreeIds);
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
  return expiredIds;
}
