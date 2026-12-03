import { ArrowDown, ArrowUp } from "lucide-react";
import type { DocDto } from "@/core/interfaces/docs";
import type { DeleteScope } from "@/infrastructure/api/docsApi";
import { Loading } from "@/presentation/components/ui/Loading/Loading";
import DocCard from "../DocCard";
import "./DocList.scss";

export type DocSortField = "title" | "series" | "status" | "updatedAt";
export type DocSortDirection = "ASC" | "DESC";

export interface DocSortConfig {
  field: DocSortField;
  direction: DocSortDirection;
}

interface DocListProps {
  docs: DocDto[];
  onDelete: (id: number, scope?: DeleteScope) => void;
  isDeleting?: boolean;
  isLoading?: boolean;
  selectedIds?: Set<number>;
  onToggleSelect?: (id: number) => void;
  onRestore?: (id: number) => void;
  restoringId?: number | null;
  sortConfig?: DocSortConfig;
  onSortChange?: (field: DocSortField) => void;
}

function SortIndicator({
  field,
  sortConfig,
}: {
  field: DocSortField;
  sortConfig?: DocSortConfig;
}) {
  if (!sortConfig || sortConfig.field !== field) return null;
  return sortConfig.direction === "ASC" ? (
    <ArrowUp size={12} className="doc-explorer-sort-icon" />
  ) : (
    <ArrowDown size={12} className="doc-explorer-sort-icon" />
  );
}

export default function DocList({
  docs,
  onDelete,
  isDeleting,
  isLoading,
  selectedIds,
  onToggleSelect,
  onRestore,
  restoringId,
  sortConfig,
  onSortChange,
}: DocListProps) {
  if (isLoading) {
    return (
      <div className="doc-list-empty">
        <Loading label="Đang tải…" />
      </div>
    );
  }

  if (docs.length === 0) {
    return (
      <div className="doc-list-empty">
        <p>No documents yet. Create your first doc!</p>
      </div>
    );
  }

  const hasCheckbox = Boolean(onToggleSelect);

  return (
    <div className="doc-list">
      <div className={`doc-explorer-header${hasCheckbox ? " has-checkbox" : ""}`}>
        {hasCheckbox && <span className="doc-explorer-header__spacer" />}
        <button
          type="button"
          className={`doc-explorer-col-btn${sortConfig?.field === "title" ? " is-active" : ""}`}
          onClick={() => onSortChange?.("title")}
        >
          <span>Name</span>
          <SortIndicator field="title" sortConfig={sortConfig} />
        </button>
        <button
          type="button"
          className={`doc-explorer-col-btn${sortConfig?.field === "series" ? " is-active" : ""}`}
          onClick={() => onSortChange?.("series")}
        >
          <span>Series</span>
          <SortIndicator field="series" sortConfig={sortConfig} />
        </button>
        <button
          type="button"
          className={`doc-explorer-col-btn${sortConfig?.field === "status" ? " is-active" : ""}`}
          onClick={() => onSortChange?.("status")}
        >
          <span>Status</span>
          <SortIndicator field="status" sortConfig={sortConfig} />
        </button>
        <button
          type="button"
          className={`doc-explorer-col-btn${sortConfig?.field === "updatedAt" ? " is-active" : ""}`}
          onClick={() => onSortChange?.("updatedAt")}
        >
          <span>Modified</span>
          <SortIndicator field="updatedAt" sortConfig={sortConfig} />
        </button>
        <span className="doc-explorer-header__actions-label">Actions</span>
      </div>
      {docs.map((doc) => (
        <DocCard
          key={doc.id}
          doc={doc}
          onDelete={onDelete}
          isDeleting={isDeleting}
          selected={selectedIds?.has(doc.id)}
          onToggleSelect={onToggleSelect}
          onRestore={onRestore}
          isRestoring={restoringId === doc.id}
        />
      ))}
    </div>
  );
}
