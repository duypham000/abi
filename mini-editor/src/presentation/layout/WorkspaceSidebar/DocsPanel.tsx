import { useState, useEffect, useCallback, useMemo } from "react";
import { SearchIcon, FilePlusIcon, ClockIcon, FileTextIcon } from "lucide-react";
import { useGoldenLayout } from "../golden/GoldenLayoutContext";
import { PANEL_TYPES } from "../golden/panelRegistry";
import { useDocs } from "@/presentation/features/docs/hooks/useDocs";
import { useSearchDocsQuery, useCreateDocMutation } from "@/infrastructure/api/docsApi";
import { parseDocMetadata, type DocDto } from "@/core/interfaces/docs";
import {
  getRecent,
  addRecent,
  RECENT_DOCS_CHANGED_EVENT,
  type RecentEntry,
} from "@/presentation/features/docs/utils/recentDocs";
import { useGitTrackedEntities } from "@/presentation/hooks/useGitTrackedEntities";
import { EntityGitBadge } from "@/presentation/components/EntityGitBadge";
import "./DocsPanel.scss";

export function DocsPanel() {
  const { openPanel } = useGoldenLayout();
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [recent, setRecent] = useState<RecentEntry[]>(getRecent);
  const { isDocOnGit, getDocGitStatus } = useGitTrackedEntities();

  useEffect(() => {
    const syncRecent = () => setRecent(getRecent());
    window.addEventListener(RECENT_DOCS_CHANGED_EVENT, syncRecent);
    return () => window.removeEventListener(RECENT_DOCS_CHANGED_EVENT, syncRecent);
  }, []);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query), 300);
    return () => clearTimeout(t);
  }, [query]);

  const { docs, isLoading } = useDocs();
  const [createDoc] = useCreateDocMutation();
  const { data: searchResults, isFetching: isSearching } = useSearchDocsQuery(
    debouncedQuery,
    { skip: !debouncedQuery }
  );

  const displayDocs: DocDto[] = useMemo(
    () =>
      (debouncedQuery ? (searchResults ?? []) : docs).filter(
        (d) => !parseDocMetadata(d.metadata).deletedAt
      ),
    [debouncedQuery, searchResults, docs]
  );
  const isLoadingDisplay = debouncedQuery ? isSearching : isLoading;

  const docTitleById = useMemo(() => {
    const map = new Map<number, string>();
    for (const d of docs) {
      map.set(d.id, d.title);
    }
    return map;
  }, [docs]);

  const resolvedRecent = useMemo(
    () =>
      recent.map((r) => ({
        ...r,
        title: docTitleById.get(r.id) ?? r.title,
      })),
    [recent, docTitleById]
  );

  const handleOpen = useCallback((doc: { id: number; title: string }) => {
    addRecent({ id: doc.id, title: doc.title });
    setRecent(getRecent());
    openPanel(PANEL_TYPES.DOC_EDITOR, { id: doc.id }, { title: doc.title || "Untitled", singleton: true });
  }, [openPanel]);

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
        console.error("[DocsPanel New Doc] missing doc.id:", doc);
        return;
      }
      addRecent({ id: doc.id, title: doc.title || "Untitled" });
      setRecent(getRecent());
      openPanel(PANEL_TYPES.DOC_EDITOR, { id: doc.id }, { title: doc.title || "Untitled", singleton: true });
    } catch (err) {
      console.error("[DocsPanel New Doc] failed:", err);
    }
  };

  return (
    <div className="docs-panel">
      {/* Header */}
      <div className="docs-panel__header">
        <span className="docs-panel__title">Docs</span>
        <button className="docs-panel__new-btn" onClick={handleNewDoc} title="New Doc">
          <FilePlusIcon size={14} />
        </button>
      </div>

      {/* Search */}
      <div className="docs-panel__search">
        <SearchIcon size={13} className="docs-panel__search-icon" />
        <input
          className="docs-panel__search-input"
          type="text"
          placeholder="Search docs…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      <div className="docs-panel__body">
        {/* Recent section — only shown when not searching */}
        {!debouncedQuery && resolvedRecent.length > 0 && (
          <div className="docs-panel__section">
            <div className="docs-panel__section-label">
              <ClockIcon size={11} />
              Recent
            </div>
            {resolvedRecent.map((r) => (
              <button
                key={r.id}
                className="docs-panel__row docs-panel__row--recent"
                onClick={() => handleOpen(r)}
                title={r.title}
              >
                <FileTextIcon size={13} className="docs-panel__row-icon" />
                <span className="docs-panel__row-name">{r.title || "Untitled"}</span>
                <EntityGitBadge isOnGit={isDocOnGit(r.id)} gitStatus={getDocGitStatus(r.id)} />
              </button>
            ))}
          </div>
        )}

        {/* All docs / search results */}
        <div className="docs-panel__section">
          {!debouncedQuery && (
            <div className="docs-panel__section-label">
              <FileTextIcon size={11} />
              All Docs
            </div>
          )}
          {debouncedQuery && (
            <div className="docs-panel__section-label">
              <SearchIcon size={11} />
              Results
            </div>
          )}

          {isLoadingDisplay && <div className="docs-panel__state">Loading docs…</div>}

          {!isLoadingDisplay && displayDocs.length === 0 && (
            <div className="docs-panel__state">
              {debouncedQuery ? "No matching docs" : "No docs yet"}
            </div>
          )}

          {!isLoadingDisplay &&
            displayDocs.map((doc) => (
              <button
                key={doc.id}
                className="docs-panel__row"
                onClick={() => handleOpen(doc)}
                title={doc.title || "Untitled"}
              >
                <FileTextIcon size={13} className="docs-panel__row-icon" />
                <span className="docs-panel__row-name">{doc.title || "Untitled"}</span>
                <EntityGitBadge isOnGit={isDocOnGit(doc.id)} gitStatus={getDocGitStatus(doc.id)} />
              </button>
            ))}
        </div>
      </div>
    </div>
  );
}
