import { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  CloudDownload,
  FileText,
  Folder,
  FolderInput,
  Frame,
  Pencil,
  Trash2,
} from "lucide-react";
import { Loading } from "@/presentation/components/ui/Loading/Loading";
import { PopupWindowIcon } from "@/presentation/components/icons";
import { useDocPopup } from "@/presentation/hooks/useDocPopup";
import { useGitTrackedEntities } from "@/presentation/hooks/useGitTrackedEntities";
import { EntityGitBadge } from "@/presentation/components/EntityGitBadge";
import type { MarqueeRect } from "../../hooks/useMarqueeSelection";
import type { FileSortConfig, FileSortField, UnifiedFileItem } from "../../types";
import "./FileList.scss";

export const TOMO_FILE_DRAG_MIME = "application/x-tomo-file-keys";

interface FileListProps {
  items: UnifiedFileItem[];
  isLoading?: boolean;
  selectedKeys?: Set<string>;
  focusedKey?: string | null;
  cutKeySet?: Set<string>;
  renamingKey?: string | null;
  onToggleSelect?: (key: string) => void;
  onRowClick?: (item: UnifiedFileItem, e: React.MouseEvent) => void;
  onRowDoubleClick?: (item: UnifiedFileItem) => void;
  onRowContextMenu?: (item: UnifiedFileItem, e: React.MouseEvent) => void;
  onEmptyContextMenu?: (e: React.MouseEvent) => void;
  onCommitRename?: (item: UnifiedFileItem, newTitle: string) => void;
  onCancelRename?: () => void;
  onDropItemsToFolder?: (draggedKeys: string[], targetFolderId: string | null) => void;
  canDropToFolder?: (draggedKeys: string[], targetFolderId: string) => boolean;
  draggedKeysRef?: React.MutableRefObject<string[]>;
  containerRef?: React.RefObject<HTMLDivElement | null>;
  marqueeRect?: MarqueeRect | null;
  onMarqueePointerDown?: (e: React.PointerEvent<HTMLElement>) => void;
  sortConfig?: FileSortConfig;
  onSortChange?: (field: FileSortField) => void;
  showFolderPath?: boolean;
  getFolderPathLabel?: (folderId: string | null) => string;
  onOpenFolder: (folderId: string) => void;
  onRenameFolder: (item: Extract<UnifiedFileItem, { kind: "folder" }>) => void;
  onMoveItem: (item: UnifiedFileItem) => void;
  onTrashItem: (item: UnifiedFileItem) => void;
  onRestoreServer?: (item: Extract<UnifiedFileItem, { kind: "doc" | "canvas" }>) => void;
  restoringKey?: string | null;
}

function formatModifiedDate(timestamp: string | null | undefined): string {
  if (!timestamp) return "No changes yet";
  const d = new Date(timestamp);
  if (Number.isNaN(d.getTime())) return "No changes yet";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function SortIndicator({
  field,
  sortConfig,
}: {
  field: FileSortField;
  sortConfig?: FileSortConfig;
}) {
  if (!sortConfig || sortConfig.field !== field) return null;
  return sortConfig.direction === "ASC" ? (
    <ArrowUp size={12} className="file-explorer-sort-icon" />
  ) : (
    <ArrowDown size={12} className="file-explorer-sort-icon" />
  );
}

export default function FileList({
  items,
  isLoading,
  selectedKeys,
  focusedKey,
  cutKeySet,
  renamingKey,
  onToggleSelect,
  onRowClick,
  onRowDoubleClick,
  onRowContextMenu,
  onEmptyContextMenu,
  onCommitRename,
  onCancelRename,
  onDropItemsToFolder,
  canDropToFolder,
  draggedKeysRef,
  containerRef,
  marqueeRect,
  onMarqueePointerDown,
  sortConfig,
  onSortChange,
  showFolderPath,
  getFolderPathLabel,
  onOpenFolder,
  onRenameFolder,
  onMoveItem,
  onTrashItem,
  onRestoreServer,
  restoringKey,
}: FileListProps) {
  const { openDocPopup } = useDocPopup();
  const { isDocOnGit, getDocGitStatus } = useGitTrackedEntities();
  const [dropTargetFolderId, setDropTargetFolderId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const renameInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!renamingKey) return;
    const target = items.find((i) => i.key === renamingKey);
    if (target) {
      setRenameDraft(target.title);
      requestAnimationFrame(() => {
        renameInputRef.current?.focus();
        renameInputRef.current?.select();
      });
    }
  }, [renamingKey, items]);

  if (isLoading) {
    return (
      <div className="file-list-empty">
        <Loading label="Đang tải…" />
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div
        className="file-list-empty"
        onContextMenu={(e) => {
          if (onEmptyContextMenu) {
            e.preventDefault();
            onEmptyContextMenu(e);
          }
        }}
      >
        <p>Thư mục trống. Hãy tạo thư mục con, tài liệu hoặc canvas mới!</p>
      </div>
    );
  }

  const hasCheckbox = Boolean(onToggleSelect);

  const handleRowDragStart = (item: UnifiedFileItem, e: React.DragEvent<HTMLDivElement>) => {
    const keys =
      selectedKeys?.has(item.key) && selectedKeys.size > 0
        ? Array.from(selectedKeys)
        : [item.key];
    if (draggedKeysRef) {
      draggedKeysRef.current = keys;
    }
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData(TOMO_FILE_DRAG_MIME, JSON.stringify(keys));
    e.dataTransfer.setData("text/plain", keys.length === 1 ? item.title : `${keys.length} items`);

    // Custom lightweight drag badge
    const badge = document.createElement("div");
    badge.className = "file-drag-badge";
    badge.textContent =
      keys.length === 1 ? item.title : `Di chuyển ${keys.length} mục`;
    document.body.appendChild(badge);
    e.dataTransfer.setDragImage(badge, 14, 14);
    requestAnimationFrame(() => {
      badge.remove();
    });
  };

  const handleRowDragEnd = () => {
    setDropTargetFolderId(null);
    if (draggedKeysRef) {
      draggedKeysRef.current = [];
    }
  };

  const getDraggedKeysFromEvent = (e: React.DragEvent): string[] => {
    if (draggedKeysRef && draggedKeysRef.current.length > 0) {
      return draggedKeysRef.current;
    }
    try {
      const raw = e.dataTransfer.getData(TOMO_FILE_DRAG_MIME);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return [];
  };

  return (
    <div
      ref={containerRef}
      className="file-list"
      onPointerDown={onMarqueePointerDown}
      onContextMenu={(e) => {
        if (!onEmptyContextMenu) return;
        const target = e.target as HTMLElement | null;
        if (target?.closest("[data-file-key]")) return;
        e.preventDefault();
        onEmptyContextMenu(e);
      }}
    >
      {marqueeRect && (
        <div
          className="file-marquee-box"
          style={{
            left: marqueeRect.left,
            top: marqueeRect.top,
            width: marqueeRect.width,
            height: marqueeRect.height,
          }}
        />
      )}

      <div className={`file-explorer-header${hasCheckbox ? " has-checkbox" : ""}`}>
        {hasCheckbox && <span className="file-explorer-header__spacer" />}
        <button
          type="button"
          className={`file-explorer-col-btn${sortConfig?.field === "title" ? " is-active" : ""}`}
          onClick={() => onSortChange?.("title")}
        >
          <span>Name</span>
          <SortIndicator field="title" sortConfig={sortConfig} />
        </button>
        <button
          type="button"
          className={`file-explorer-col-btn${sortConfig?.field === "type" ? " is-active" : ""}`}
          onClick={() => onSortChange?.("type")}
        >
          <span>Type</span>
          <SortIndicator field="type" sortConfig={sortConfig} />
        </button>
        <button
          type="button"
          className={`file-explorer-col-btn${sortConfig?.field === "status" ? " is-active" : ""}`}
          onClick={() => onSortChange?.("status")}
        >
          <span>Status</span>
          <SortIndicator field="status" sortConfig={sortConfig} />
        </button>
        <button
          type="button"
          className={`file-explorer-col-btn${sortConfig?.field === "updatedAt" ? " is-active" : ""}`}
          onClick={() => onSortChange?.("updatedAt")}
        >
          <span>Modified</span>
          <SortIndicator field="updatedAt" sortConfig={sortConfig} />
        </button>
        <span className="file-explorer-header__actions-label">Actions</span>
      </div>

      {items.map((item) => {
        const isSelected = Boolean(selectedKeys?.has(item.key));
        const isFocused = focusedKey === item.key;
        const isCut = Boolean(cutKeySet?.has(item.key));
        const isRenaming = renamingKey === item.key;
        const isRestoring = restoringKey === item.key;
        const isDropTarget = item.kind === "folder" && dropTargetFolderId === item.id;
        const folderPath = showFolderPath && getFolderPathLabel ? getFolderPathLabel(item.folderId) : null;

        return (
          <div
            key={item.key}
            data-file-key={item.key}
            draggable={!isRenaming}
            className={[
              "file-row",
              hasCheckbox && "has-checkbox",
              isSelected && "is-selected",
              isFocused && "is-focused",
              isCut && "is-cut",
              item.kind === "folder" && "is-folder",
              isDropTarget && "is-drop-target",
            ]
              .filter(Boolean)
              .join(" ")}
            onClick={(e) => {
              if (onRowClick) onRowClick(item, e);
              else if (item.kind === "folder") onOpenFolder(item.id);
            }}
            onDoubleClick={() => onRowDoubleClick?.(item)}
            onContextMenu={(e) => {
              if (!onRowContextMenu) return;
              e.preventDefault();
              e.stopPropagation();
              onRowContextMenu(item, e);
            }}
            onDragStart={(e) => handleRowDragStart(item, e)}
            onDragEnd={handleRowDragEnd}
            onDragOver={
              item.kind === "folder"
                ? (e) => {
                    if (!e.dataTransfer.types.includes(TOMO_FILE_DRAG_MIME)) return;
                    const keys = getDraggedKeysFromEvent(e);
                    if (canDropToFolder && !canDropToFolder(keys, item.id)) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "move";
                    if (dropTargetFolderId !== item.id) {
                      setDropTargetFolderId(item.id);
                    }
                  }
                : undefined
            }
            onDragLeave={
              item.kind === "folder"
                ? (e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                      setDropTargetFolderId((prev) => (prev === item.id ? null : prev));
                    }
                  }
                : undefined
            }
            onDrop={
              item.kind === "folder"
                ? (e) => {
                    if (!e.dataTransfer.types.includes(TOMO_FILE_DRAG_MIME)) return;
                    e.preventDefault();
                    e.stopPropagation();
                    setDropTargetFolderId(null);
                    const keys = getDraggedKeysFromEvent(e);
                    if (keys.length > 0 && (!canDropToFolder || canDropToFolder(keys, item.id))) {
                      onDropItemsToFolder?.(keys, item.id);
                    }
                  }
                : undefined
            }
          >
            {hasCheckbox && (
              <input
                type="checkbox"
                className="file-row-checkbox"
                checked={isSelected}
                onClick={(e) => e.stopPropagation()}
                onChange={() => onToggleSelect?.(item.key)}
                aria-label={`Select ${item.title}`}
              />
            )}

            <div className="file-row-main">
              <div className="file-row-name">
                <span className={`file-row-icon file-row-icon--${item.kind}`}>
                  {item.kind === "folder" ? (
                    <Folder size={16} />
                  ) : item.kind === "doc" ? (
                    <FileText size={16} />
                  ) : (
                    <Frame size={16} />
                  )}
                </span>
                <div className="file-row-title-wrap">
                  {isRenaming ? (
                    <input
                      ref={renameInputRef}
                      type="text"
                      className="file-row-rename-input"
                      value={renameDraft}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      onClick={(e) => e.stopPropagation()}
                      onDoubleClick={(e) => e.stopPropagation()}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === "Enter") {
                          const trimmed = renameDraft.trim();
                          if (trimmed && trimmed !== item.title) {
                            onCommitRename?.(item, trimmed);
                          } else {
                            onCancelRename?.();
                          }
                        } else if (e.key === "Escape") {
                          onCancelRename?.();
                        }
                      }}
                      onBlur={() => {
                        const trimmed = renameDraft.trim();
                        if (trimmed && trimmed !== item.title) {
                          onCommitRename?.(item, trimmed);
                        } else {
                          onCancelRename?.();
                        }
                      }}
                    />
                  ) : (
                    <span className="file-row-title-text" title={item.title}>
                      {item.title}
                    </span>
                  )}
                  {folderPath && (
                    <span className="file-row-path" title={folderPath}>
                      {folderPath}
                    </span>
                  )}
                </div>
                {item.kind === "doc" && (
                  <EntityGitBadge
                    isOnGit={isDocOnGit(item.doc.slug, item.doc.backendUuid, item.doc.id)}
                    gitStatus={getDocGitStatus(item.doc.slug, item.doc.backendUuid, item.doc.id)}
                    size={12}
                  />
                )}
              </div>

              <div className="file-row-submeta">
                <div className="file-row-type">
                  <span className={`file-row-badge file-row-badge--${item.kind}`}>
                    {item.kind === "folder" ? "Folder" : item.kind === "doc" ? "Doc" : "Canvas"}
                  </span>
                </div>

                <div className="file-row-status">
                  {item.kind === "folder" ? (
                    <span className="file-row-empty-cell">{item.childCount} mục</span>
                  ) : (
                    <span
                      className={`file-row-badge ${item.status === 1 ? "file-row-badge--published" : "file-row-badge--draft"}`}
                    >
                      {item.status === 1 ? "Published" : "Draft"}
                    </span>
                  )}
                </div>

                <div className="file-row-meta">
                  <span className="file-row-date">{formatModifiedDate(item.updatedAt)}</span>
                </div>
              </div>
            </div>

            <div
              className="file-row-actions"
              onClick={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
            >
              {item.kind === "folder" && (
                <button
                  type="button"
                  className="file-row-action"
                  onClick={() => onRenameFolder(item)}
                  title="Đổi tên thư mục"
                  aria-label="Đổi tên thư mục"
                >
                  <Pencil size={14} />
                </button>
              )}

              {item.kind === "doc" && (
                <button
                  type="button"
                  className="file-row-action"
                  onClick={() => openDocPopup(item.id, item.title || "Untitled")}
                  title="Mở cửa sổ riêng"
                  aria-label="Mở cửa sổ riêng"
                >
                  <PopupWindowIcon />
                </button>
              )}

              <button
                type="button"
                className="file-row-action"
                onClick={() => onMoveItem(item)}
                title="Di chuyển tới thư mục…"
                aria-label="Di chuyển tới thư mục"
              >
                <FolderInput size={14} />
              </button>

              {item.kind !== "folder" && onRestoreServer && (
                <button
                  type="button"
                  className="file-row-action"
                  disabled={isRestoring}
                  onClick={() => onRestoreServer(item)}
                  title="Khôi phục bản lưu từ Server"
                  aria-label="Khôi phục bản lưu từ Server"
                >
                  <CloudDownload size={14} />
                </button>
              )}

              <button
                type="button"
                className="file-row-action file-row-action--danger"
                onClick={() => onTrashItem(item)}
                title="Chuyển vào thùng rác"
                aria-label="Chuyển vào thùng rác"
              >
                <Trash2 size={14} />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
