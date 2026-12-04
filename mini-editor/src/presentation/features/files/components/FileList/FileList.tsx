import { useNavigate } from "react-router-dom";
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
import { useGoldenLayout } from "@/presentation/layout/golden/GoldenLayoutContext";
import { PANEL_TYPES } from "@/presentation/layout/golden/panelRegistry";
import { useGitTrackedEntities } from "@/presentation/hooks/useGitTrackedEntities";
import { EntityGitBadge } from "@/presentation/components/EntityGitBadge";
import type { FileSortConfig, FileSortField, UnifiedFileItem } from "../../types";
import "./FileList.scss";

interface FileListProps {
  items: UnifiedFileItem[];
  isLoading?: boolean;
  selectedKeys?: Set<string>;
  onToggleSelect?: (key: string) => void;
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
  onToggleSelect,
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
  const navigate = useNavigate();
  const { openDocPopup } = useDocPopup();
  const { layout, openPanel } = useGoldenLayout();
  const { isDocOnGit, getDocGitStatus } = useGitTrackedEntities();

  if (isLoading) {
    return (
      <div className="file-list-empty">
        <Loading label="Đang tải…" />
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="file-list-empty">
        <p>Thư mục trống. Hãy tạo thư mục con, tài liệu hoặc canvas mới!</p>
      </div>
    );
  }

  const hasCheckbox = Boolean(onToggleSelect);

  const handleOpenItem = (item: UnifiedFileItem) => {
    if (item.kind === "folder") {
      onOpenFolder(item.id);
      return;
    }
    if (item.kind === "doc") {
      if (layout) {
        openPanel(PANEL_TYPES.DOC_EDITOR, { id: item.id }, { title: item.title || "Untitled", singleton: true });
      } else {
        navigate(`/docs/${item.id}`);
      }
      return;
    }
    if (layout) {
      openPanel(PANEL_TYPES.CANVAS_EDITOR, { id: item.id }, { title: item.title || "Untitled Canvas", singleton: true });
    } else {
      navigate(`/canvas/${item.id}`);
    }
  };

  return (
    <div className="file-list">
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
          className={`file-explorer-col-btn${sortConfig?.field === "series" ? " is-active" : ""}`}
          onClick={() => onSortChange?.("series")}
        >
          <span>Series</span>
          <SortIndicator field="series" sortConfig={sortConfig} />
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
        const isRestoring = restoringKey === item.key;
        const folderPath = showFolderPath && getFolderPathLabel ? getFolderPathLabel(item.folderId) : null;

        return (
          <div
            key={item.key}
            className={`file-row${hasCheckbox ? " has-checkbox" : ""}${isSelected ? " is-selected" : ""}${item.kind === "folder" ? " is-folder" : ""}`}
            onClick={() => handleOpenItem(item)}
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
                  <span className="file-row-title-text" title={item.title}>
                    {item.title}
                  </span>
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

                <div className="file-row-series">
                  {item.kind === "doc" && item.seriesName ? (
                    <span className="file-row-badge file-row-badge--series" title={item.seriesName}>
                      {item.seriesName}
                    </span>
                  ) : (
                    <span className="file-row-empty-cell">—</span>
                  )}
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

            <div className="file-row-actions" onClick={(e) => e.stopPropagation()}>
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
