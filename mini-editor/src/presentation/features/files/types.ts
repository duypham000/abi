import type { DocDto } from "@/core/interfaces/docs";
import type { CanvasDto } from "@/core/interfaces/canvas";
import type { FolderDto } from "@/infrastructure/tauri/folderService";

export const TRASH_RETENTION_DAYS = 30;

export type FileItemKind = "folder" | "doc" | "canvas";

export type FileSortField = "title" | "type" | "series" | "status" | "updatedAt";
export type FileSortDirection = "ASC" | "DESC";

export interface FileSortConfig {
  field: FileSortField;
  direction: FileSortDirection;
}

export type FileTypeFilter = "all" | "doc" | "canvas";
export type FileStatusFilter = "all" | "published" | "draft";

export type UnifiedFileItem =
  | {
      kind: "folder";
      key: string;
      id: string;
      title: string;
      folderId: string | null;
      updatedAt: string;
      childCount: number;
      folder: FolderDto;
    }
  | {
      kind: "doc";
      key: string;
      id: number;
      title: string;
      folderId: string | null;
      seriesId: number | null;
      seriesName: string | null;
      status: 0 | 1;
      updatedAt: string | null;
      doc: DocDto;
    }
  | {
      kind: "canvas";
      key: string;
      id: number;
      title: string;
      folderId: string | null;
      seriesId: null;
      seriesName: null;
      status: 0 | 1;
      updatedAt: string | null;
      canvas: CanvasDto;
    };

export function getRemainingTrashDays(deletedAt: string | null | undefined, retentionDays = TRASH_RETENTION_DAYS): number {
  if (!deletedAt) return retentionDays;
  const deletedMs = Date.parse(deletedAt);
  if (Number.isNaN(deletedMs)) return retentionDays;
  const elapsedDays = (Date.now() - deletedMs) / (24 * 60 * 60 * 1000);
  return Math.max(0, Math.ceil(retentionDays - elapsedDays));
}
