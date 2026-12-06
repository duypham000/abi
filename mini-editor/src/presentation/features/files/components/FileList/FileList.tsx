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

interface FileListProps {
  items: UnifiedFileItem[];
  isLoading?: boolean;
  selectedKeys?: Set<string>;
  focusedKey?: string | null;
  cutKeySet?: Set<string>;
  draggingKeySet?: Set<string>;
  dropTargetFolderId?: string | null;
  renamingKey?: string | null;
  onToggleSelect?: (key: string) => void;
  onRowClick?: (item: UnifiedFileItem, e: React.MouseEvent) => void;
  onRowDoubleClick?: (item: UnifiedFileItem) => void;
  onRowPointerDown?: (item: UnifiedFileItem, e: React.PointerEvent<HTMLElement>) => void;
  onRowContextMenu?: (item: UnifiedFileItem, e: React.MouseEvent) => void;
  onEmptyContextMenu?: (e: React.MouseEvent) => void;
  onCommitRename?: (item: UnifiedFileItem, newTitle: string) => void;
  onCancelRename?: () => void;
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
  draggingKeySet,
  dropTargetFolderId,
  renamingKey,
  onToggleSelect,
  onRowClick,
  onRowDoubleClick,
  onRowPointerDown,
  onRowContextMenu,
  onEmptyContextMenu,
  onCommitRename,
  onCancelRename,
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
        const isDragging = Boolean(draggingKeySet?.has(item.key));
        const isRenaming = renamingKey === item.key;
        const isRestoring = restoringKey === item.key;
        const isDropTarget = item.kind === "folder" && dropTargetFolderId === item.id;
        const folderPath = showFolderPath && getFolderPathLabel ? getFolderPathLabel(item.folderId) : null;

        return (
          <div
            key={item.key}
            data-file-key={item.key}
            data-drop-folder-id={item.kind === "folder" ? item.id : undefined}
            className={[
              "file-row",
              hasCheckbox && "has-checkbox",
              isSelected && "is-selected",
              isFocused && "is-focused",
              isCut && "is-cut",
              isDragging && "is-dragging",
              item.kind === "folder" && "is-folder",
              isDropTarget && "is-drop-target",
            ]
              .filter(Boolean)
              .join(" ")}
            onPointerDown={(e) => onRowPointerDown?.(item, e)}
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
