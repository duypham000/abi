import { useNavigate } from "react-router-dom";
import { CloudDownload, FileText } from "lucide-react";
import type { DocDto } from "@/core/interfaces/docs";
import type { DeleteScope } from "@/infrastructure/api/docsApi";
import { confirmDeleteWithScope } from "@/presentation/components/ui/ConfirmDeleteModal/confirmDeleteModal";
import { useDocPopup } from "@/presentation/hooks/useDocPopup";
import { PopupWindowIcon } from "@/presentation/components/icons";
import { useGoldenLayout } from "@/presentation/layout/golden/GoldenLayoutContext";
import { PANEL_TYPES } from "@/presentation/layout/golden/panelRegistry";
import { useGitTrackedEntities } from "@/presentation/hooks/useGitTrackedEntities";
import { EntityGitBadge } from "@/presentation/components/EntityGitBadge";
import "./DocCard.scss";

interface DocCardProps {
  doc: DocDto;
  onDelete: (id: number, scope?: DeleteScope) => void;
  isDeleting?: boolean;
  selected?: boolean;
  onToggleSelect?: (id: number) => void;
  onRestore?: (id: number) => void;
  isRestoring?: boolean;
}

function formatModifiedDate(timestamp: string | null | undefined): string {
  if (!timestamp) return "No changes yet";
  const d = new Date(timestamp);
  if (Number.isNaN(d.getTime())) return "No changes yet";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export default function DocCard({
  doc,
  onDelete,
  isDeleting,
  selected,
  onToggleSelect,
  onRestore,
  isRestoring,
}: DocCardProps) {
  const navigate = useNavigate();
  const { openDocPopup } = useDocPopup();
  const { layout, openPanel } = useGoldenLayout();
  const { isDocOnGit, getDocGitStatus } = useGitTrackedEntities();

  const timestamp = doc.updatedAt || doc.lastSync;
  const formattedDate = formatModifiedDate(timestamp);
  const fullDateTitle = formattedDate;
  const isPublished = doc.status === 1;

  return (
    <div
      className={`doc-card${onToggleSelect ? " has-checkbox" : ""}${selected ? " is-selected" : ""}`}
      onClick={() =>
        layout
          ? openPanel(PANEL_TYPES.DOC_EDITOR, { id: doc.id }, { title: doc.title || "Untitled", singleton: true })
          : navigate(`/docs/${doc.id}`)
      }
    >
      {onToggleSelect && (
        <input
          type="checkbox"
          className="doc-card-checkbox"
          checked={Boolean(selected)}
          onClick={(e) => e.stopPropagation()}
          onChange={() => onToggleSelect(doc.id)}
          aria-label="Select document"
        />
      )}

      <div className="doc-card-main">
        <div className="doc-card-name">
          <span className="doc-card-icon">
            <FileText size={16} />
          </span>
          <span className="doc-card-title-text" title={doc.title || "Untitled"}>
            {doc.title || "Untitled"}
          </span>
          <EntityGitBadge
            isOnGit={isDocOnGit(doc.slug, doc.backendUuid, doc.id)}
            gitStatus={getDocGitStatus(doc.slug, doc.backendUuid, doc.id)}
            size={12}
          />
        </div>

        <div className="doc-card-submeta">
          <div className="doc-card-series">
            {doc.seriesName ? (
              <span className="doc-card-badge doc-card-badge--series" title={doc.seriesName}>
                {doc.seriesName}
              </span>
            ) : (
              <span className="doc-card-empty-cell">—</span>
            )}
          </div>

          <div className="doc-card-status">
            <span className={`doc-card-badge ${isPublished ? "doc-card-badge--published" : "doc-card-badge--draft"}`}>
              {isPublished ? "Published" : "Draft"}
            </span>
          </div>

          <div className="doc-card-meta">
            <span className="doc-card-date" title={fullDateTitle}>
              {formattedDate}
            </span>
          </div>
        </div>
      </div>

      <div className="doc-card-actions">
        {onRestore && (
          <button
            className="doc-card-action"
            onClick={(e) => {
              e.stopPropagation();
              onRestore(doc.id);
            }}
            disabled={isRestoring}
            aria-label="Restore from server"
            title="Khôi phục từ Server"
          >
            <CloudDownload size={15} />
          </button>
        )}
        <button
          className="doc-card-action"
          onClick={(e) => {
            e.stopPropagation();
            openDocPopup(doc.id, doc.title ?? undefined);
          }}
          aria-label="Open in popup window"
          title="Open in popup window"
        >
          <PopupWindowIcon />
        </button>
        <button
          className="doc-card-delete"
          onClick={(e) => {
            e.stopPropagation();
            confirmDeleteWithScope({
              entityLabel: "tài liệu",
              title: doc.title || "Untitled",
              onConfirm: (scope) => onDelete(doc.id, scope),
            });
          }}
          disabled={isDeleting}
          aria-label="Delete document"
        >
          ×
        </button>
      </div>
    </div>
  );
}
