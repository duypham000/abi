import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { message, Modal } from "antd";
import {
  ArrowLeft,
  ChevronRight,
  FileText,
  Folder,
  Frame,
  RotateCcw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import Sidebar from "@/presentation/features/dashboard/components/Sidebar";
import { AppBar } from "@/presentation/components/AppBar";
import { type AppDispatch, type RootState } from "@/presentation/store";
import { setPageTitle } from "@/presentation/store/appSlice";
import { useGoldenLayout } from "@/presentation/layout/golden/GoldenLayoutContext";
import { PANEL_TYPES } from "@/presentation/layout/golden/panelRegistry";
import { parseDocMetadata, serializeDocMetadata, type DocDto } from "@/core/interfaces/docs";
import { parseCanvasMetadata, serializeCanvasMetadata, type CanvasDto } from "@/core/interfaces/canvas";
import { useUpdateDocMutation, type DeleteScope } from "@/infrastructure/api/docsApi";
import { useUpdateCanvasMutation } from "@/infrastructure/api/canvasApi";
import { confirmDeleteWithScope } from "@/presentation/components/ui/ConfirmDeleteModal/confirmDeleteModal";
import { useDocs } from "@/presentation/features/docs/hooks/useDocs";
import { useCanvas } from "@/presentation/features/canvas/hooks/useCanvas";
import { Loading } from "@/presentation/components/ui/Loading/Loading";
import { useFolderTree } from "../../hooks/useFolderTree";
import { useTrashCleanup } from "../../hooks/useTrashCleanup";
import { getRemainingTrashDays, TRASH_RETENTION_DAYS, type FileItemKind } from "../../types";
import "./TrashPage.scss";

interface TrashPageProps {
  panelMode?: boolean;
}

type TrashItem =
  | {
      kind: "folder";
      key: string;
      id: string;
      title: string;
      deletedAt: string;
      folderId: string | null;
    }
  | {
      kind: "doc";
      key: string;
      id: number;
      title: string;
      deletedAt: string;
      doc: DocDto;
    }
  | {
      kind: "canvas";
      key: string;
      id: number;
      title: string;
      deletedAt: string;
      canvas: CanvasDto;
    };

export default function TrashPage({ panelMode }: TrashPageProps) {
  const dispatch = useDispatch<AppDispatch>();
  const navigate = useNavigate();
  const { layout, openPanel } = useGoldenLayout();
  const { theme } = useSelector((state: RootState) => state.app);

  const [searchQuery, setSearchQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<"all" | FileItemKind>("all");
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());

  const { trashedFolders, activeFolderById, restoreFolder, purgeFolderForever } = useFolderTree();
  const { docs, isLoading: isDocsLoading, deleteDoc } = useDocs(0, 200, undefined, "updatedAt", "DESC");
  const { canvases, isLoading: isCanvasesLoading, deleteCanvas } = useCanvas();
  const [updateDoc] = useUpdateDocMutation();
  const [updateCanvas] = useUpdateCanvasMutation();

  useTrashCleanup({ docs, canvases, deleteDoc, deleteCanvas });

  useEffect(() => {
    dispatch(setPageTitle("Trash"));
  }, [dispatch]);

  const trashItems = useMemo<TrashItem[]>(() => {
    const items: TrashItem[] = [];
    for (const f of trashedFolders) {
      if (!f.deletedAt) continue;
      items.push({
        kind: "folder",
        key: `folder:${f.id}`,
        id: f.id,
        title: f.name,
        deletedAt: f.deletedAt,
        folderId: f.parentId,
      });
    }
    for (const d of docs) {
      const meta = parseDocMetadata(d.metadata);
      if (!meta.deletedAt) continue;
      items.push({
        kind: "doc",
        key: `doc:${d.id}`,
        id: d.id,
        title: d.title || "Untitled",
        deletedAt: meta.deletedAt,
        doc: d,
      });
    }
    for (const c of canvases) {
      const meta = parseCanvasMetadata(c.metadata);
      if (!meta.deletedAt) continue;
      items.push({
        kind: "canvas",
        key: `canvas:${c.id}`,
        id: c.id,
        title: c.title || "Untitled Canvas",
        deletedAt: meta.deletedAt,
        canvas: c,
      });
    }
    return items.sort((a, b) => Date.parse(b.deletedAt) - Date.parse(a.deletedAt));
  }, [trashedFolders, docs, canvases]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return trashItems.filter((item) => {
      if (typeFilter !== "all" && item.kind !== typeFilter) return false;
      if (q && !item.title.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [trashItems, typeFilter, searchQuery]);

  const itemByKey = useMemo(() => {
    const map = new Map<string, TrashItem>();
    for (const i of filteredItems) map.set(i.key, i);
    return map;
  }, [filteredItems]);

  useEffect(() => {
    setSelectedKeys((prev) => {
      const next = new Set(Array.from(prev).filter((k) => itemByKey.has(k)));
      return next.size === prev.size ? prev : next;
    });
  }, [itemByKey]);

  const handleRestoreItems = useCallback(
    async (items: TrashItem[]) => {
      for (const item of items) {
        if (item.kind === "folder") {
          await restoreFolder(item.id);
        } else if (item.kind === "doc") {
          const meta = parseDocMetadata(item.doc.metadata);
          const validFolderId =
            meta.folderId && activeFolderById.has(meta.folderId) ? meta.folderId : null;
          await updateDoc({
            id: item.doc.id,
            body: {
              title: item.doc.title,
              content: item.doc.content,
              plainText: item.doc.plainText,
              metadata: serializeDocMetadata({
                ...meta,
                folderId: validFolderId,
                deletedAt: null,
              }),
              seriesId: item.doc.seriesId ?? null,
              lastSync: item.doc.lastSync,
              status: item.doc.status,
              yjsState: item.doc.yjsState,
              backendUuid: item.doc.backendUuid,
              slug: item.doc.slug,
            },
          }).unwrap();
        } else {
          const meta = parseCanvasMetadata(item.canvas.metadata);
          const validFolderId =
            meta.folderId && activeFolderById.has(meta.folderId) ? meta.folderId : null;
          await updateCanvas({
            id: item.canvas.id,
            body: {
              title: item.canvas.title,
              scene: item.canvas.scene,
              metadata: serializeCanvasMetadata({
                ...meta,
                folderId: validFolderId,
                deletedAt: null,
              }),
              lastSync: item.canvas.lastSync,
              status: item.canvas.status,
              backendUuid: item.canvas.backendUuid,
              slug: item.canvas.slug,
            },
          }).unwrap();
        }
      }
      setSelectedKeys(new Set());
      message.success(`Đã khôi phục ${items.length} mục`);
    },
    [restoreFolder, activeFolderById, updateDoc, updateCanvas]
  );

  const handlePurgeForever = useCallback(
    (items: TrashItem[]) => {
      if (items.length === 0) return;
      const hasRemoteEntities = items.some((i) => i.kind === "doc" || i.kind === "canvas");
      if (hasRemoteEntities) {
        const hasCanvas = items.some((i) => i.kind === "canvas");
        const hasDoc = items.some((i) => i.kind === "doc");
        confirmDeleteWithScope({
          entityLabel: hasCanvas && !hasDoc ? "canvas" : "tài liệu",
          title: items.length === 1 ? items[0].title : `${items.length} mục đã chọn`,
          onConfirm: async (scope: DeleteScope) => {
            for (const item of items) {
              if (item.kind === "folder") await purgeFolderForever(item.id);
              else if (item.kind === "doc") await deleteDoc(item.id, scope);
              else await deleteCanvas(item.id, scope);
            }
            setSelectedKeys(new Set());
            message.success(`Đã xoá vĩnh viễn ${items.length} mục`);
          },
        });
      } else {
        Modal.confirm({
          title: "Xoá vĩnh viễn thư mục?",
          content: `Thao tác này không thể hoàn tác (${items.length} thư mục).`,
          okText: "Xoá vĩnh viễn",
          okButtonProps: { danger: true },
          cancelText: "Huỷ",
          onOk: async () => {
            for (const item of items) {
              if (item.kind === "folder") await purgeFolderForever(item.id);
            }
            setSelectedKeys(new Set());
            message.success(`Đã xoá vĩnh viễn ${items.length} thư mục`);
          },
        });
      }
    },
    [purgeFolderForever, deleteDoc, deleteCanvas]
  );

  const allSelected =
    filteredItems.length > 0 && filteredItems.every((i) => selectedKeys.has(i.key));

  const content = (
    <main className="dashboard-main">
      <section className="dashboard-content trash-page-content">
        <header className="trash-explorer-bar">
          <div className="trash-explorer-top">
            <div className="trash-explorer-breadcrumb">
              <span className="trash-explorer-breadcrumb__icon" aria-hidden="true">
                <Trash2 size={16} />
              </span>
              <span className="trash-explorer-breadcrumb__root">Workspace</span>
              <ChevronRight size={14} className="trash-explorer-breadcrumb__sep" />
              <span className="trash-explorer-breadcrumb__title">Thùng rác</span>
              <span className="trash-explorer-count">{filteredItems.length}</span>
              <span className="trash-retention-pill">
                Tự động xoá sau {TRASH_RETENTION_DAYS} ngày
              </span>
            </div>

            <div className="trash-explorer-commands">
              <button
                type="button"
                className="trash-cmd-btn trash-cmd-btn--ghost"
                onClick={() =>
                  layout
                    ? openPanel(PANEL_TYPES.FILES_LIST, {}, { singleton: true })
                    : navigate("/files")
                }
              >
                <ArrowLeft size={14} />
                <span>Quay lại Files</span>
              </button>
              {trashItems.length > 0 && (
                <button
                  type="button"
                  className="trash-cmd-btn trash-cmd-btn--danger"
                  onClick={() => handlePurgeForever(trashItems)}
                >
                  <Trash2 size={14} />
                  <span>Dọn sạch thùng rác</span>
                </button>
              )}
            </div>
          </div>

          <div className="trash-explorer-toolbar">
            <div className="trash-explorer-search">
              <Search size={15} className="trash-explorer-search__icon" />
              <input
                type="text"
                placeholder="Tìm trong thùng rác…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="trash-explorer-search__input"
              />
              {searchQuery && (
                <button
                  type="button"
                  className="trash-explorer-search__clear"
                  onClick={() => setSearchQuery("")}
                  aria-label="Clear search"
                >
                  <X size={13} />
                </button>
              )}
            </div>

            <div className="trash-explorer-segmented" role="group" aria-label="Filter trash by type">
              {(
                [
                  { key: "all", label: "All" },
                  { key: "folder", label: "Folders" },
                  { key: "doc", label: "Docs" },
                  { key: "canvas", label: "Canvas" },
                ] as const
              ).map((t) => (
                <button
                  key={t.key}
                  type="button"
                  className={`trash-explorer-segmented__btn${typeFilter === t.key ? " is-active" : ""}`}
                  onClick={() => setTypeFilter(t.key)}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="trash-explorer-selection">
            <label className="trash-bulk-select-all">
              <input
                type="checkbox"
                checked={allSelected}
                onChange={() =>
                  setSelectedKeys(
                    allSelected ? new Set() : new Set(filteredItems.map((i) => i.key))
                  )
                }
                disabled={filteredItems.length === 0}
              />
              <span>
                {selectedKeys.size > 0
                  ? `Đã chọn ${selectedKeys.size}/${filteredItems.length}`
                  : `Chọn tất cả (${filteredItems.length})`}
              </span>
            </label>

            {selectedKeys.size > 0 && (
              <div className="trash-bulk-actions">
                <button
                  type="button"
                  className="trash-bulk-btn trash-bulk-btn--restore"
                  onClick={() => {
                    const items = Array.from(selectedKeys)
                      .map((k) => itemByKey.get(k))
                      .filter((i): i is TrashItem => Boolean(i));
                    void handleRestoreItems(items);
                  }}
                >
                  <RotateCcw size={13} />
                  <span>Khôi phục ({selectedKeys.size})</span>
                </button>
                <button
                  type="button"
                  className="trash-bulk-btn trash-bulk-btn--danger"
                  onClick={() => {
                    const items = Array.from(selectedKeys)
                      .map((k) => itemByKey.get(k))
                      .filter((i): i is TrashItem => Boolean(i));
                    handlePurgeForever(items);
                  }}
                >
                  <Trash2 size={13} />
                  <span>Xoá vĩnh viễn ({selectedKeys.size})</span>
                </button>
              </div>
            )}
          </div>
        </header>

        {isDocsLoading || isCanvasesLoading ? (
          <div className="trash-empty">
            <Loading label="Đang tải…" />
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="trash-empty">
            <p>Thùng rác đang trống.</p>
          </div>
        ) : (
          <div className="trash-list">
            {filteredItems.map((item) => {
              const remaining = getRemainingTrashDays(item.deletedAt);
              const isSelected = selectedKeys.has(item.key);
              return (
                <div
                  key={item.key}
                  className={`trash-row${isSelected ? " is-selected" : ""}`}
                >
                  <input
                    type="checkbox"
                    className="trash-row-checkbox"
                    checked={isSelected}
                    onChange={() =>
                      setSelectedKeys((prev) => {
                        const next = new Set(prev);
                        if (next.has(item.key)) next.delete(item.key);
                        else next.add(item.key);
                        return next;
                      })
                    }
                  />
                  <span className={`trash-row-icon trash-row-icon--${item.kind}`}>
                    {item.kind === "folder" ? (
                      <Folder size={16} />
                    ) : item.kind === "doc" ? (
                      <FileText size={16} />
                    ) : (
                      <Frame size={16} />
                    )}
                  </span>
                  <span className="trash-row-title" title={item.title}>
                    {item.title}
                  </span>
                  <span className="trash-row-badge">
                    {item.kind === "folder" ? "Folder" : item.kind === "doc" ? "Doc" : "Canvas"}
                  </span>
                  <span className="trash-row-ttl">Còn {remaining} ngày</span>
                  <div className="trash-row-actions">
                    <button
                      type="button"
                      className="trash-row-btn"
                      onClick={() => void handleRestoreItems([item])}
                      title="Khôi phục"
                    >
                      <RotateCcw size={14} />
                    </button>
                    <button
                      type="button"
                      className="trash-row-btn trash-row-btn--danger"
                      onClick={() => handlePurgeForever([item])}
                      title="Xoá vĩnh viễn"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </main>
  );

  if (panelMode) return content;

  return (
    <div className={`dashboard-layout theme-${theme}`}>
      <AppBar variant="dashboard" />
      <div className="dashboard-body">
        <Sidebar />
        {content}
      </div>
    </div>
  );
}
