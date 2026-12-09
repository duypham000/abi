import { useCallback, useEffect, useMemo, useState } from "react";
import {
  createFolder,
  FOLDERS_CHANGED_EVENT,
  listFolders,
  moveFolder,
  moveFoldersBatch,
  purgeFolderForever,
  renameFolder,
  restoreFolder,
  softDeleteFolder,
  syncFoldersWithServer,
  type FolderDto,
} from "@/infrastructure/tauri/folderService";

export function useFolderTree() {
  const [allFolders, setAllFolders] = useState<FolderDto[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const reload = useCallback(async () => {
    try {
      const items = await listFolders({ includeDeleted: true });
      setAllFolders(items);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
    void syncFoldersWithServer().catch(() => {});
    const handler = () => void reload();
    window.addEventListener(FOLDERS_CHANGED_EVENT, handler);
    return () => window.removeEventListener(FOLDERS_CHANGED_EVENT, handler);
  }, [reload]);

  const activeFolders = useMemo(
    () => allFolders.filter((f) => !f.deletedAt),
    [allFolders]
  );

  const trashedFolders = useMemo(
    () => allFolders.filter((f) => Boolean(f.deletedAt)),
    [allFolders]
  );

  const folderById = useMemo(() => {
    const map = new Map<string, FolderDto>();
    for (const f of allFolders) map.set(f.id, f);
    return map;
  }, [allFolders]);

  const activeFolderById = useMemo(() => {
    const map = new Map<string, FolderDto>();
    for (const f of activeFolders) map.set(f.id, f);
    return map;
  }, [activeFolders]);

  const childrenByParentId = useMemo(() => {
    const map = new Map<string | null, FolderDto[]>();
    for (const f of activeFolders) {
      const key = f.parentId && activeFolderById.has(f.parentId) ? f.parentId : null;
      const list = map.get(key) ?? [];
      list.push(f);
      map.set(key, list);
    }
    return map;
  }, [activeFolders, activeFolderById]);

  const getBreadcrumbs = useCallback(
    (folderId: string | null): FolderDto[] => {
      const trail: FolderDto[] = [];
      const visited = new Set<string>();
      let curr = folderId ? activeFolderById.get(folderId) : undefined;
      while (curr && !visited.has(curr.id)) {
        visited.add(curr.id);
        trail.unshift(curr);
        curr = curr.parentId ? activeFolderById.get(curr.parentId) : undefined;
      }
      return trail;
    },
    [activeFolderById]
  );

  const getFolderPathLabel = useCallback(
    (folderId: string | null): string => {
      if (!folderId) return "Root";
      const trail = getBreadcrumbs(folderId);
      return trail.length > 0 ? trail.map((f) => f.name).join(" / ") : "Root";
    },
    [getBreadcrumbs]
  );

  const getDescendantIds = useCallback(
    (rootId: string): Set<string> => {
      const result = new Set<string>([rootId]);
      let added = true;
      while (added) {
        added = false;
        for (const f of allFolders) {
          if (f.parentId && result.has(f.parentId) && !result.has(f.id)) {
            result.add(f.id);
            added = true;
          }
        }
      }
      return result;
    },
    [allFolders]
  );

  return {
    allFolders,
    activeFolders,
    trashedFolders,
    folderById,
    activeFolderById,
    childrenByParentId,
    isLoading,
    reload,
    getBreadcrumbs,
    getFolderPathLabel,
    getDescendantIds,
    createFolder,
    renameFolder,
    moveFolder,
    moveFoldersBatch,
    softDeleteFolder,
    restoreFolder,
    purgeFolderForever,
  };
}
