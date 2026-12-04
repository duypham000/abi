import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useSelector, useDispatch } from "react-redux";
import { message, Select } from "antd";
import {
  ChevronRight,
  CloudDownload,
  FileText,
  FolderKanban,
  FolderOpen,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import Sidebar from "@/presentation/features/dashboard/components/Sidebar";
import { AppBar } from "@/presentation/components/AppBar";
import { type RootState, type AppDispatch } from "@/presentation/store";
import { setPageTitle } from "@/presentation/store/appSlice";
import { useGoldenLayout } from "@/presentation/layout/golden/GoldenLayoutContext";
import { PANEL_TYPES } from "@/presentation/layout/golden/panelRegistry";
import { usePersistedState } from "@/presentation/hooks/usePersistedState";
import { addRecent } from "../../utils/recentDocs";
import { useDocs } from "../../hooks/useDocs";
import { useSearchDocsQuery, useCreateDocMutation, useRestoreDocsFromServerMutation, type DeleteScope } from "@/infrastructure/api/docsApi";
import { useListSeriesQuery } from "@/infrastructure/api/seriesApi";
import { confirmDeleteWithScope } from "@/presentation/components/ui/ConfirmDeleteModal/confirmDeleteModal";
import { ImportModal, type ImportFormat, type ImportTextFormat } from "../DocEditorPage/components/ImportModal/ImportModal";
import DocList, { type DocSortConfig, type DocSortField } from "../../components/DocList";
import { SeriesManagerModal } from "../../components";
import "./DocsPage.scss";

type DocStatusFilter = "all" | "published" | "draft";

interface DocsPageProps {
  panelMode?: boolean;
}

export default function DocsPage({ panelMode }: DocsPageProps) {
  const dispatch = useDispatch<AppDispatch>();
  const navigate = useNavigate();
  const { openPanel } = useGoldenLayout();
  const { theme } = useSelector((state: RootState) => state.app);
  
  const [selectedSeriesId, setSelectedSeriesId] = useState<number | undefined>(undefined);
  const [statusFilter, setStatusFilter] = useState<DocStatusFilter>("all");
  const [seriesManagerOpen, setSeriesManagerOpen] = useState(false);
  const [sortConfig, setSortConfig] = usePersistedState<DocSortConfig>("docs-list-sort", {
    field: "updatedAt",
    direction: "DESC",
  });

  const { docs, isLoading, isDeleting, deleteDoc } = useDocs(
    0,
    20,
    selectedSeriesId,
    sortConfig.field,
    sortConfig.direction
  );

  const { data: seriesList, isLoading: seriesLoading } = useListSeriesQuery({ page: 0, size: 100 });

  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [createDoc] = useCreateDocMutation();
  const [restoreDocs, { isLoading: isRestoringBulk }] = useRestoreDocsFromServerMutation();
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [restoringId, setRestoringId] = useState<number | null>(null);
  const pageContentRef = useRef<HTMLElement | null>(null);
  const explorerBarRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const bar = explorerBarRef.current;
    const contentEl = pageContentRef.current;
    if (!bar || !contentEl) return;

    const updateHeight = () => {
      const h = bar.getBoundingClientRect().height;
      contentEl.style.setProperty("--docs-explorer-bar-height", `${Math.round(h)}px`);
    };

    updateHeight();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(updateHeight);
    ro.observe(bar);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(searchQuery), 300);
    return () => clearTimeout(t);
  }, [searchQuery]);

  const { data: searchResults, isFetching: isSearching } = useSearchDocsQuery(
    debouncedQuery,
    { skip: !debouncedQuery }
  );

  const seriesNameById = useMemo(() => {
    const map = new Map<number, string>();
    for (const s of seriesList?.items ?? []) {
      map.set(s.id, s.name);
    }
    return map;
  }, [seriesList]);

  const rawDocs = debouncedQuery ? (searchResults ?? []) : docs;
  const displayDocs = useMemo(() => {
    const filtered = rawDocs.filter((d) => {
      if (selectedSeriesId !== undefined && d.seriesId !== selectedSeriesId) return false;
      if (statusFilter === "published" && d.status !== 1) return false;
      if (statusFilter === "draft" && d.status === 1) return false;
      return true;
    });
    const enriched = filtered.map((d) =>
      !d.seriesName && d.seriesId && seriesNameById.has(d.seriesId)
        ? { ...d, seriesName: seriesNameById.get(d.seriesId) ?? null }
        : d
    );
    const dir = sortConfig.direction === "ASC" ? 1 : -1;
    return [...enriched].sort((a, b) => {
      let cmp = 0;
      switch (sortConfig.field) {
        case "title":
          cmp = (a.title || "Untitled").localeCompare(b.title || "Untitled", undefined, {
            sensitivity: "base",
          });
          break;
        case "series": {
          const sa = a.seriesName || "";
          const sb = b.seriesName || "";
          if (!sa && !sb) cmp = 0;
          else if (!sa) return 1; // Keep unassigned series at the bottom
          else if (!sb) return -1;
          else cmp = sa.localeCompare(sb, undefined, { sensitivity: "base" });
          break;
        }
        case "status":
          cmp = (a.status ?? 0) - (b.status ?? 0);
          break;
        case "updatedAt":
        default: {
          const ta = Date.parse(a.updatedAt || a.lastSync || "") || 0;
          const tb = Date.parse(b.updatedAt || b.lastSync || "") || 0;
          cmp = ta - tb;
          break;
        }
      }
      if (cmp !== 0) return cmp * dir;
      return b.id - a.id;
    });
  }, [rawDocs, selectedSeriesId, statusFilter, seriesNameById, sortConfig]);

  const activeSeriesName =
    selectedSeriesId !== undefined ? seriesNameById.get(selectedSeriesId) ?? `Series #${selectedSeriesId}` : null;
  const hasActiveFilters = Boolean(searchQuery.trim() || selectedSeriesId !== undefined || statusFilter !== "all");

  const handleResetFilters = useCallback(() => {
    setSearchQuery("");
    setDebouncedQuery("");
    setSelectedSeriesId(undefined);
    setStatusFilter("all");
  }, []);

  const isLoadingDisplay = debouncedQuery ? isSearching : isLoading;

  const handleSortChange = useCallback(
    (field: DocSortField) => {
      if (sortConfig.field === field) {
        setSortConfig({
          field,
          direction: sortConfig.direction === "ASC" ? "DESC" : "ASC",
        });
      } else {
        setSortConfig({
          field,
          direction: field === "title" || field === "series" ? "ASC" : "DESC",
        });
      }
    },
    [sortConfig, setSortConfig]
  );

  useEffect(() => {
    setSelectedIds((prev) => {
      const validIds = new Set(displayDocs.map((d) => d.id));
      const next = new Set(Array.from(prev).filter((id) => validIds.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [displayDocs]);

  const handleToggleSelect = useCallback((id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const allSelected = displayDocs.length > 0 && displayDocs.every((d) => selectedIds.has(d.id));

  const handleToggleSelectAll = useCallback(() => {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(displayDocs.map((d) => d.id)));
    }
  }, [allSelected, displayDocs]);

  const handleRestoreOne = useCallback(async (id: number) => {
    setRestoringId(id);
    try {
      const res = await restoreDocs({ ids: [id] }).unwrap();
      if (res.count > 0) {
        message.success("Đã khôi phục tài liệu từ Server!");
      } else {
        message.warning("Không tìm thấy bản lưu của tài liệu này trên Server.");
      }
    } catch (err: any) {
      message.error(err?.data?.message || "Khôi phục từ Server thất bại");
    } finally {
      setRestoringId(null);
    }
  }, [restoreDocs]);

  const handleRestoreSelectedOrAll = useCallback(async () => {
    const ids = Array.from(selectedIds);
    try {
      const res = await restoreDocs(ids.length > 0 ? { ids } : undefined).unwrap();
      if (res.count > 0) {
        message.success(`Đã khôi phục ${res.count} tài liệu từ Server!`);
      } else {
        message.warning("Không có tài liệu nào được khôi phục từ Server.");
      }
      if (ids.length > 0) setSelectedIds(new Set());
    } catch (err: any) {
      message.error(err?.data?.message || "Khôi phục từ Server thất bại");
    }
  }, [restoreDocs, selectedIds]);

  const handleDeleteSelected = useCallback(() => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    confirmDeleteWithScope({
      entityLabel: "tài liệu",
      title: `${ids.length} tài liệu đã chọn`,
      onConfirm: async (scope: DeleteScope) => {
        for (const id of ids) {
          await deleteDoc(id, scope);
        }
        setSelectedIds(new Set());
        message.success(`Đã xoá ${ids.length} tài liệu`);
      },
    });
  }, [selectedIds, deleteDoc]);

  const handleDeleteAll = useCallback(() => {
    if (displayDocs.length === 0) return;
    const ids = displayDocs.map((d) => d.id);
    confirmDeleteWithScope({
      entityLabel: "tài liệu",
      title: `toàn bộ ${ids.length} tài liệu`,
      onConfirm: async (scope: DeleteScope) => {
        for (const id of ids) {
          await deleteDoc(id, scope);
        }
        setSelectedIds(new Set());
        message.success(`Đã xoá toàn bộ ${ids.length} tài liệu`);
      },
    });
  }, [displayDocs, deleteDoc]);

  useEffect(() => {
    dispatch(setPageTitle("Docs"));
  }, [dispatch]);

  const handleNewDoc = async () => {
    try {
      const doc = await createDoc({
        title: "Untitled",
        content: null,
        metadata: null,
        lastSync: null,
        status: 0,
      }).unwrap();
      if (!doc?.id) {
        message.error("Không thể mở tài liệu mới tạo");
        return;
      }
      addRecent({ id: doc.id, title: doc.title || "Untitled" });
      if (panelMode) {
        openPanel(PANEL_TYPES.DOC_EDITOR, { id: doc.id }, { title: doc.title || "Untitled", singleton: true });
      } else {
        navigate(`/docs/${doc.id}`);
      }
    } catch (err) {
      console.error("[New Doc] failed:", err);
      message.error("Failed to create document");
    }
  };

  const handleImport = useCallback(async (format: ImportFormat, file: File) => {
    try {
      if (format === "markdown") {
        const text = await file.text();
        const { blocknoteMarkdownToBlocks } = await import("../DocEditorPage/importHelpers");
        const blocks = await blocknoteMarkdownToBlocks(text);
        const result = await createDoc({
          title: file.name.replace(/\.md$/, ""),
          content: JSON.stringify(blocks),
          metadata: null,
          lastSync: null,
          status: 1,
        }).unwrap();
        if (panelMode) {
          openPanel(PANEL_TYPES.DOC_EDITOR, { id: result.id }, { title: result.title ?? "Document" });
        } else {
          navigate(`/docs/${result.id}`);
        }
        return;
      }

      if (format === "html") {
        const text = await file.text();
        const { blocknoteHTMLToBlocks } = await import("../DocEditorPage/importHelpers");
        const blocks = await blocknoteHTMLToBlocks(text);
        const result = await createDoc({
          title: file.name.replace(/\.html?$/, ""),
          content: JSON.stringify(blocks),
          metadata: null,
          lastSync: null,
          status: 1,
        }).unwrap();
        if (panelMode) {
          openPanel(PANEL_TYPES.DOC_EDITOR, { id: result.id }, { title: result.title ?? "Document" });
        } else {
          navigate(`/docs/${result.id}`);
        }
        return;
      }

      if (format === "markdown-zip") {
        const { importMarkdownZip } = await import("@/presentation/features/docs/importers/markdownZipImporter");
        const docs = await importMarkdownZip(file);
        for (const d of docs) {
          await createDoc({
            title: d.title,
            content: JSON.stringify(d.blocks),
            metadata: null,
            lastSync: null,
            status: 1,
          });
        }
        message.success(`Imported ${docs.length} document(s) from zip`);
        return;
      }

      if (format === "notion") {
        const { importNotionZip } = await import("@/presentation/features/docs/importers/notionZipImporter");
        const docs = await importNotionZip(file);
        for (const d of docs) {
          await createDoc({
            title: d.title,
            content: JSON.stringify(d.blocks),
            metadata: null,
            lastSync: null,
            status: 1,
          });
        }
        message.success(`Imported ${docs.length} Notion page(s)`);
        return;
      }

      if (format === "snapshot") {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const result = await createDoc({
          title: parsed.title || file.name.replace(/\.json$/, ""),
          content: typeof parsed.content === "string" ? parsed.content : JSON.stringify(parsed.content ?? []),
          metadata: typeof parsed.metadata === "string" || parsed.metadata === null
            ? parsed.metadata
            : JSON.stringify(parsed.metadata),
          lastSync: null,
          status: 1,
        }).unwrap();
        if (panelMode) {
          openPanel(PANEL_TYPES.DOC_EDITOR, { id: result.id }, { title: result.title ?? "Document" });
        } else {
          navigate(`/docs/${result.id}`);
        }
        return;
      }
    } catch (err) {
      console.error("[Import] failed:", format, err);
      message.error(`Import failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [createDoc, navigate, openPanel, panelMode]);

  const handleImportText = useCallback(async (format: ImportTextFormat, text: string) => {
    try {
      if (format === "markdown") {
        const { blocknoteMarkdownToBlocks } = await import("../DocEditorPage/importHelpers");
        const blocks = await blocknoteMarkdownToBlocks(text);
        const result = await createDoc({
          title: "Imported markdown",
          content: JSON.stringify(blocks),
          metadata: null,
          lastSync: null,
          status: 1,
        }).unwrap();
        if (panelMode) {
          openPanel(PANEL_TYPES.DOC_EDITOR, { id: result.id }, { title: result.title ?? "Document" });
        } else {
          navigate(`/docs/${result.id}`);
        }
        return;
      }

      if (format === "html") {
        const { blocknoteHTMLToBlocks } = await import("../DocEditorPage/importHelpers");
        const blocks = await blocknoteHTMLToBlocks(text);
        const result = await createDoc({
          title: "Imported HTML",
          content: JSON.stringify(blocks),
          metadata: null,
          lastSync: null,
          status: 1,
        }).unwrap();
        if (panelMode) {
          openPanel(PANEL_TYPES.DOC_EDITOR, { id: result.id }, { title: result.title ?? "Document" });
        } else {
          navigate(`/docs/${result.id}`);
        }
        return;
      }

      if (format === "snapshot") {
        const parsed = JSON.parse(text);
        const result = await createDoc({
          title: parsed.title || "Imported snapshot",
          content: typeof parsed.content === "string" ? parsed.content : JSON.stringify(parsed.content ?? []),
          metadata: typeof parsed.metadata === "string" || parsed.metadata === null
            ? parsed.metadata
            : JSON.stringify(parsed.metadata),
          lastSync: null,
          status: 1,
        }).unwrap();
        if (panelMode) {
          openPanel(PANEL_TYPES.DOC_EDITOR, { id: result.id }, { title: result.title ?? "Document" });
        } else {
          navigate(`/docs/${result.id}`);
        }
        return;
      }
    } catch (err) {
      console.error("[Import text] failed:", format, err);
      message.error(`Import failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [createDoc, navigate, openPanel, panelMode]);

  const content = (
    <main className="dashboard-main">
      <section ref={pageContentRef} className="dashboard-content docs-page-content">
        <header ref={explorerBarRef} className="docs-explorer-bar">
          {/* Row 1: File Explorer Breadcrumb / Address Bar + Primary Commands */}
          <div className="docs-explorer-top">
            <div className="docs-explorer-breadcrumb" aria-label="Docs location">
              <span className="docs-explorer-breadcrumb__icon" aria-hidden="true">
                {activeSeriesName ? <FolderOpen size={16} /> : <FileText size={16} />}
              </span>
              <span className="docs-explorer-breadcrumb__root">Workspace</span>
              <ChevronRight size={14} className="docs-explorer-breadcrumb__sep" />
              <button
                type="button"
                className={`docs-explorer-breadcrumb__crumb${!activeSeriesName ? " is-current" : ""}`}
                onClick={() => setSelectedSeriesId(undefined)}
              >
                Docs
              </button>
              {activeSeriesName && (
                <>
                  <ChevronRight size={14} className="docs-explorer-breadcrumb__sep" />
                  <span className="docs-explorer-breadcrumb__crumb is-current" title={activeSeriesName}>
                    {activeSeriesName}
                    <button
                      type="button"
                      className="docs-explorer-breadcrumb__clear"
                      onClick={() => setSelectedSeriesId(undefined)}
                      aria-label="Clear series filter"
                      title="Back to all Docs"
                    >
                      <X size={12} />
                    </button>
                  </span>
                </>
              )}
              <span className="docs-explorer-count" title="Visible documents">
                {displayDocs.length}
                {rawDocs.length !== displayDocs.length ? ` / ${rawDocs.length}` : ""}
              </span>
            </div>

            <div className="docs-explorer-commands">
              <button
                type="button"
                className="docs-cmd-btn docs-cmd-btn--ghost"
                onClick={() => setSeriesManagerOpen(true)}
                title="Manage Series"
              >
                <FolderKanban size={15} />
                <span>Series</span>
              </button>
              <button
                type="button"
                className="docs-cmd-btn docs-cmd-btn--outline"
                onClick={() => setImportModalOpen(true)}
                title="Import documents"
              >
                <Upload size={15} />
                <span>Import</span>
              </button>
              <button
                type="button"
                className="docs-cmd-btn docs-cmd-btn--primary"
                onClick={handleNewDoc}
              >
                <Plus size={15} />
                <span>New Doc</span>
              </button>
            </div>
          </div>

          {/* Row 2: Search & Filter Strip */}
          <div className="docs-explorer-toolbar">
            <div className="docs-explorer-search">
              <Search size={15} className="docs-explorer-search__icon" />
              <input
                type="text"
                placeholder="Search docs…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="docs-explorer-search__input"
                aria-label="Search docs"
              />
              {searchQuery && (
                <button
                  type="button"
                  className="docs-explorer-search__clear"
                  onClick={() => {
                    setSearchQuery("");
                    setDebouncedQuery("");
                  }}
                  aria-label="Clear search"
                >
                  <X size={13} />
                </button>
              )}
            </div>

            <div className="docs-explorer-filters">
              <div className="docs-explorer-segmented" role="group" aria-label="Filter by status">
                {(
                  [
                    { key: "all", label: "All" },
                    { key: "published", label: "Published" },
                    { key: "draft", label: "Draft" },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    className={`docs-explorer-segmented__btn${statusFilter === item.key ? " is-active" : ""}`}
                    onClick={() => setStatusFilter(item.key)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <Select
                placeholder="All Series"
                allowClear
                showSearch
                optionFilterProp="label"
                loading={seriesLoading}
                value={selectedSeriesId}
                onChange={(val) => setSelectedSeriesId(val)}
                className="docs-explorer-select"
                options={(seriesList?.items ?? []).map((s) => ({
                  value: s.id,
                  label: s.name,
                }))}
              />

              <Select
                value={`${sortConfig.field}:${sortConfig.direction}`}
                onChange={(val) => {
                  const [field, direction] = val.split(":") as [DocSortField, "ASC" | "DESC"];
                  setSortConfig({ field, direction });
                }}
                className="docs-explorer-sort"
                options={[
                  { value: "updatedAt:DESC", label: "Modified (Newest)" },
                  { value: "updatedAt:ASC", label: "Modified (Oldest)" },
                  { value: "title:ASC", label: "Name (A → Z)" },
                  { value: "title:DESC", label: "Name (Z → A)" },
                  { value: "series:ASC", label: "Series (A → Z)" },
                  { value: "status:DESC", label: "Status (Published first)" },
                ]}
              />

              {hasActiveFilters && (
                <button
                  type="button"
                  className="docs-explorer-reset-btn"
                  onClick={handleResetFilters}
                  title="Reset all filters"
                >
                  <RotateCcw size={13} />
                  <span>Reset</span>
                </button>
              )}
            </div>
          </div>

          {/* Row 3: Selection & Bulk Command Strip */}
          <div className="docs-explorer-selection">
            <div className="docs-explorer-selection__left">
              <label className="docs-bulk-select-all">
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={handleToggleSelectAll}
                  disabled={displayDocs.length === 0}
                />
                <span>
                  {selectedIds.size > 0
                    ? `Đã chọn ${selectedIds.size}/${displayDocs.length}`
                    : `Chọn tất cả (${displayDocs.length})`}
                </span>
              </label>
              {selectedIds.size > 0 && (
                <button
                  type="button"
                  className="docs-explorer-selection__clear"
                  onClick={() => setSelectedIds(new Set())}
                >
                  Bỏ chọn
                </button>
              )}
            </div>

            <div className="docs-bulk-actions">
              <button
                type="button"
                className="docs-bulk-btn docs-bulk-btn--restore"
                onClick={handleRestoreSelectedOrAll}
                disabled={isRestoringBulk}
              >
                <CloudDownload size={14} />
                <span>
                  {isRestoringBulk
                    ? "Đang khôi phục…"
                    : selectedIds.size > 0
                      ? `Khôi phục (${selectedIds.size})`
                      : "Khôi phục từ Server"}
                </span>
              </button>
              {selectedIds.size > 0 && (
                <button
                  type="button"
                  className="docs-bulk-btn docs-bulk-btn--danger"
                  onClick={handleDeleteSelected}
                  disabled={isDeleting}
                >
                  <Trash2 size={14} />
                  <span>Xoá đã chọn ({selectedIds.size})</span>
                </button>
              )}
              {displayDocs.length > 0 && (
                <button
                  type="button"
                  className="docs-bulk-btn docs-bulk-btn--danger-outline"
                  onClick={handleDeleteAll}
                  disabled={isDeleting}
                >
                  <Trash2 size={14} />
                  <span>Xoá toàn bộ</span>
                </button>
              )}
            </div>
          </div>
        </header>

        <DocList
              docs={displayDocs}
              onDelete={deleteDoc}
              isDeleting={isDeleting}
              isLoading={isLoadingDisplay}
              selectedIds={selectedIds}
              onToggleSelect={handleToggleSelect}
              onRestore={handleRestoreOne}
              restoringId={restoringId}
              sortConfig={sortConfig}
              onSortChange={handleSortChange}
            />
          </section>
    </main>
  );

  const modals = (
    <>
      <ImportModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        onImport={handleImport}
        onImportText={handleImportText}
      />
      <SeriesManagerModal
        open={seriesManagerOpen}
        onClose={() => setSeriesManagerOpen(false)}
      />
    </>
  );

  if (panelMode) return <>{content}{modals}</>;

  return (
    <div className={`dashboard-layout theme-${theme}`}>
      <AppBar variant="dashboard" />
      <div className="dashboard-body">
        <Sidebar />
        {content}
      </div>
      {modals}
    </div>
  );
}
