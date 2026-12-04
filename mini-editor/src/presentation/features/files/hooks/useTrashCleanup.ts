import { useEffect, useRef } from "react";
import { parseDocMetadata, type DocDto } from "@/core/interfaces/docs";
import { parseCanvasMetadata, type CanvasDto } from "@/core/interfaces/canvas";
import { purgeExpiredFolders } from "@/infrastructure/tauri/folderService";
import type { DeleteScope } from "@/infrastructure/api/docsApi";
import { TRASH_RETENTION_DAYS } from "../types";

interface UseTrashCleanupParams {
  docs: DocDto[];
  canvases: CanvasDto[];
  deleteDoc: (id: number, scope?: DeleteScope) => Promise<unknown> | void;
  deleteCanvas: (id: number, scope?: DeleteScope) => Promise<unknown> | void;
  enabled?: boolean;
}

export function useTrashCleanup({
  docs,
  canvases,
  deleteDoc,
  deleteCanvas,
  enabled = true,
}: UseTrashCleanupParams) {
  const purgedKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!enabled) return;
    const cutoff = Date.now() - TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000;

    void purgeExpiredFolders(TRASH_RETENTION_DAYS);

    for (const d of docs) {
      const meta = parseDocMetadata(d.metadata);
      if (!meta.deletedAt) continue;
      const ts = Date.parse(meta.deletedAt);
      const key = `doc:${d.id}`;
      if (!Number.isNaN(ts) && ts <= cutoff && !purgedKeysRef.current.has(key)) {
        purgedKeysRef.current.add(key);
        void deleteDoc(d.id, "local");
      }
    }

    for (const c of canvases) {
      const meta = parseCanvasMetadata(c.metadata);
      if (!meta.deletedAt) continue;
      const ts = Date.parse(meta.deletedAt);
      const key = `canvas:${c.id}`;
      if (!Number.isNaN(ts) && ts <= cutoff && !purgedKeysRef.current.has(key)) {
        purgedKeysRef.current.add(key);
        void deleteCanvas(c.id, "local");
      }
    }
  }, [enabled, docs, canvases, deleteDoc, deleteCanvas]);
}
