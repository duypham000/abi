import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { message, Select } from "antd";
import {
  ChevronRight,
  CloudDownload,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Frame,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import Sidebar from "@/presentation/features/dashboard/components/Sidebar";
import { AppBar } from "@/presentation/components/AppBar";
import { type AppDispatch, type RootState } from "@/presentation/store";
import {
  advanceActivity,
  finishActivity,
  setPageTitle,
  startActivity,
} from "@/presentation/store/appSlice";
import { useGoldenLayout } from "@/presentation/layout/golden/GoldenLayoutContext";
import { PANEL_TYPES } from "@/presentation/layout/golden/panelRegistry";
import { usePersistedState } from "@/presentation/hooks/usePersistedState";
import {
  parseDocMetadata,
  serializeDocMetadata,
  type DocDto,
} from "@/core/interfaces/docs";
import {
  parseCanvasMetadata,
  serializeCanvasMetadata,
} from "@/core/interfaces/canvas";
import {
  useBatchMoveDocsMutation,
  useCreateDocMutation,
  useRestoreDocsFromServerMutation,
  useSearchDocsQuery,
  useUpdateDocMutation,
} from "@/infrastructure/api/docsApi";
import {
  useBatchUpdateCanvasesMetadataMutation,
  useRestoreCanvasesFromServerMutation,
  useUpdateCanvasMutation,
} from "@/infrastructure/api/canvasApi";
import { useDocs } from "@/presentation/features/docs/hooks/useDocs";
import { addRecent } from "@/presentation/features/docs/utils/recentDocs";
import { useDocPopup } from "@/presentation/hooks/useDocPopup";
import {
  ImportModal,
  type ImportFormat,
  type ImportTextFormat,
} from "@/presentation/features/docs/pages/DocEditorPage/components/ImportModal/ImportModal";
import { useCanvas } from "@/presentation/features/canvas/hooks/useCanvas";
import { EMPTY_SCENE } from "@/presentation/features/canvas/hooks/useCanvasEditor";
import FileList from "../../components/FileList/FileList";
import {
  FileContextMenu,
  type FileContextMenuState,
} from "../../components/FileContextMenu/FileContextMenu";
import { FolderModal, type FolderModalMode } from "../../components/FolderModal/FolderModal";
import { useExplorerSelection, type ExplorerClipboard } from "../../hooks/useExplorerSelection";
import { ROOT_DROP_ID, useFilePointerDrag } from "../../hooks/useFilePointerDrag";
import { useFolderTree } from "../../hooks/useFolderTree";
import { useMarqueeSelection } from "../../hooks/useMarqueeSelection";
import { useTrashCleanup } from "../../hooks/useTrashCleanup";
import type {
  FileSortConfig,
  FileSortField,
  FileStatusFilter,
  FileTypeFilter,
  UnifiedFileItem,
} from "../../types";
import "./FileListPage.scss";

interface FileListPageProps {
  panelMode?: boolean;
  initialTypeFilter?: FileTypeFilter;
}

export default function FileListPage({
  panelMode,
  initialTypeFilter = "all",
}: FileListPageProps) {
  const dispatch = useDispatch<AppDispatch>();
  const navigate = useNavigate();
  const { layout, openPanel } = useGoldenLayout();
  const { theme } = useSelector((state: RootState) => state.app);

  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [searchAllFolders, setSearchAllFolders] = useState(false);
  const [typeFilter, setTypeFilter] = useState<FileTypeFilter>(initialTypeFilter);
  const [statusFilter, setStatusFilter] = useState<FileStatusFilter>("all");
  const [sortConfig, setSortConfig] = usePersistedState<FileSortConfig>("files-list-sort", {
    field: "updatedAt",
    direction: "DESC",
  });

  const [importModalOpen, setImportModalOpen] = useState(false);
  const [folderModalMode, setFolderModalMode] = useState<FolderModalMode | null>(null);
  const [restoringKey, setRestoringKey] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<FileContextMenuState | null>(null);
  const [isExternalDragOver, setIsExternalDragOver] = useState(false);

  const pageContentRef = useRef<HTMLElement | null>(null);
  const explorerBarRef = useRef<HTMLElement | null>(null);
  const fileListContainerRef = useRef<HTMLDivElement | null>(null);
  const disabledDropIdsRef = useRef<Set<string>>(new Set());
  const externalDragDepthRef = useRef(0);

  const { openDocPopup } = useDocPopup();

  const {
    activeFolders,
    trashedFolders,
    activeFolderById,
    childrenByParentId,
    getBreadcrumbs,
    getFolderPathLabel,
    getDescendantIds,
    createFolder,
    renameFolder,
    moveFoldersBatch,
    softDeleteFolder,
  } = useFolderTree();

  const { docs, isLoading: isDocsLoading, deleteDoc } = useDocs(0, 200, "updatedAt", "DESC");
  const {
    canvases,
    isLoading: isCanvasesLoading,
    isCreating: isCreatingCanvas,
    createCanvas,
    deleteCanvas,
  } = useCanvas();

  const [createDoc] = useCreateDocMutation();
  const [updateDoc] = useUpdateDocMutation();
  const [batchMoveDocs] = useBatchMoveDocsMutation();
  const [updateCanvas] = useUpdateCanvasMutation();
  const [batchUpdateCanvasesMetadata] = useBatchUpdateCanvasesMetadataMutation();
  const [restoreDocs, { isLoading: isRestoringDocs }] = useRestoreDocsFromServerMutation();
  const [restoreCanvases, { isLoading: isRestoringCanvases }] = useRestoreCanvasesFromServerMutation();
  const isRestoringBulk = isRestoringDocs || isRestoringCanvases;

  useTrashCleanup({ docs, canvases, deleteDoc, deleteCanvas });

  useEffect(() => {
    dispatch(setPageTitle("Files"));
  }, [dispatch]);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(searchQuery.trim()), 250);
    return () => clearTimeout(t);
  }, [searchQuery]);

  const { data: searchDocResults, isFetching: isSearchingDocs } = useSearchDocsQuery(
    debouncedQuery,
    { skip: !debouncedQuery }
  );

  // If currentFolderId no longer exists (e.g. trashed), fall back to Root
  useEffect(() => {
    if (currentFolderId && !activeFolderById.has(currentFolderId)) {
      setCurrentFolderId(null);
    }
  }, [currentFolderId, activeFolderById]);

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

  const docMetaById = useMemo(() => {
    const map = new Map<number, ReturnType<typeof parseDocMetadata>>();
    for (const d of docs) map.set(d.id, parseDocMetadata(d.metadata));
    return map;
  }, [docs]);

  const canvasMetaById = useMemo(() => {
    const map = new Map<number, ReturnType<typeof parseCanvasMetadata>>();
    for (const c of canvases) map.set(c.id, parseCanvasMetadata(c.metadata));
    return map;
  }, [canvases]);

  const activeDocs = useMemo(
    () => docs.filter((d) => !docMetaById.get(d.id)?.deletedAt),
    [docs, docMetaById]
  );

  const activeCanvases = useMemo(
    () => canvases.filter((c) => !canvasMetaById.get(c.id)?.deletedAt),
    [canvases, canvasMetaById]
  );

  const trashCount = useMemo(() => {
    const td = docs.length - activeDocs.length;
    const tc = canvases.length - activeCanvases.length;
    return trashedFolders.length + td + tc;
  }, [trashedFolders.length, docs.length, activeDocs.length, canvases.length, activeCanvases.length]);

  const folderChildCountMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const f of activeFolders) {
      if (f.parentId && activeFolderById.has(f.parentId)) {
        map.set(f.parentId, (map.get(f.parentId) ?? 0) + 1);
      }
    }
    for (const d of activeDocs) {
      const fid = docMetaById.get(d.id)?.folderId;
      if (fid && activeFolderById.has(fid)) {
        map.set(fid, (map.get(fid) ?? 0) + 1);
      }
    }
    for (const c of activeCanvases) {
      const fid = canvasMetaById.get(c.id)?.folderId;
      if (fid && activeFolderById.has(fid)) {
        map.set(fid, (map.get(fid) ?? 0) + 1);
      }
    }
    return map;
  }, [activeFolders, activeFolderById, activeDocs, activeCanvases, docMetaById, canvasMetaById]);

  const breadcrumbs = useMemo(() => getBreadcrumbs(currentFolderId), [getBreadcrumbs, currentFolderId]);

  const normalizeFolderId = useCallback(
    (rawFolderId?: string | null): string | null => {
      if (!rawFolderId) return null;
      return activeFolderById.has(rawFolderId) ? rawFolderId : null;
    },
    [activeFolderById]
  );

  const displayItems = useMemo<UnifiedFileItem[]>(() => {
    const queryLower = debouncedQuery.toLowerCase();
    const isGlobalSearch = Boolean(searchAllFolders && queryLower);

    // Folders
    const candidateFolders = isGlobalSearch
      ? activeFolders
      : (childrenByParentId.get(currentFolderId) ?? []);

    const folderItems: UnifiedFileItem[] =
      typeFilter === "all" && statusFilter === "all"
        ? candidateFolders
            .filter((f) => !queryLower || f.name.toLowerCase().includes(queryLower))
            .map((f) => ({
              kind: "folder",
              key: `folder:${f.id}`,
              id: f.id,
              title: f.name,
              folderId: normalizeFolderId(f.parentId),
              updatedAt: f.updatedAt,
              childCount: folderChildCountMap.get(f.id) ?? 0,
              folder: f,
            }))
        : [];

    // Docs
    const baseDocs: DocDto[] = debouncedQuery
      ? (searchDocResults ?? []).filter((d) => !parseDocMetadata(d.metadata).deletedAt)
      : activeDocs;

    const docItems: UnifiedFileItem[] =
      typeFilter === "canvas"
        ? []
        : baseDocs
            .filter((d) => {
              const meta = docMetaById.get(d.id) ?? parseDocMetadata(d.metadata);
              const fid = normalizeFolderId(meta.folderId);
              if (!isGlobalSearch && fid !== currentFolderId) return false;
              if (statusFilter === "published" && d.status !== 1) return false;
              if (statusFilter === "draft" && d.status === 1) return false;
              if (queryLower && !debouncedQuery && !d.title.toLowerCase().includes(queryLower)) return false;
              return true;
            })
            .map((d) => {
              const meta = docMetaById.get(d.id) ?? parseDocMetadata(d.metadata);
              return {
                kind: "doc",
                key: `doc:${d.id}`,
                id: d.id,
                title: d.title || "Untitled",
                folderId: normalizeFolderId(meta.folderId),
                status: d.status === 1 ? 1 : 0,
                updatedAt: d.updatedAt || d.lastSync || null,
                doc: d,
              };
            });

    // Canvases
    const canvasItems: UnifiedFileItem[] =
      typeFilter === "doc"
        ? []
        : activeCanvases
            .filter((c) => {
              const meta = canvasMetaById.get(c.id) ?? parseCanvasMetadata(c.metadata);
              const fid = normalizeFolderId(meta.folderId);
              if (!isGlobalSearch && fid !== currentFolderId) return false;
              if (statusFilter === "published" && c.status !== 1) return false;
              if (statusFilter === "draft" && c.status === 1) return false;
              if (queryLower && !(c.title || "Untitled Canvas").toLowerCase().includes(queryLower)) {
                return false;
              }
              return true;
            })
            .map((c) => {
              const meta = canvasMetaById.get(c.id) ?? parseCanvasMetadata(c.metadata);
              return {
                kind: "canvas",
                key: `canvas:${c.id}`,
                id: c.id,
                title: c.title || "Untitled Canvas",
                folderId: normalizeFolderId(meta.folderId),
                status: c.status === 1 ? 1 : 0,
                updatedAt: c.updatedAt || c.lastSync || null,
                canvas: c,
              };
            });

    const dir = sortConfig.direction === "ASC" ? 1 : -1;
    const sortEntries = (list: UnifiedFileItem[]) =>
      [...list].sort((a, b) => {
        let cmp = 0;
        switch (sortConfig.field) {
          case "title":
            cmp = a.title.localeCompare(b.title, undefined, { sensitivity: "base" });
            break;
          case "type":
            cmp = a.kind.localeCompare(b.kind);
            break;
          case "status": {
            const stA = a.kind === "folder" ? -1 : a.status;
            const stB = b.kind === "folder" ? -1 : b.status;
            cmp = stA - stB;
            break;
          }
          case "updatedAt":
          default: {
            const ta = Date.parse(a.updatedAt || "") || 0;
            const tb = Date.parse(b.updatedAt || "") || 0;
            cmp = ta - tb;
            break;
          }
        }
        if (cmp !== 0) return cmp * dir;
        return a.title.localeCompare(b.title, undefined, { sensitivity: "base" });
      });

    return [...sortEntries(folderItems), ...sortEntries([...docItems, ...canvasItems])];
  }, [
    debouncedQuery,
    searchAllFolders,
    activeFolders,
    childrenByParentId,
    currentFolderId,
    typeFilter,
    statusFilter,
    folderChildCountMap,
    searchDocResults,
    activeDocs,
    activeCanvases,
    docMetaById,
    canvasMetaById,
    sortConfig,
    normalizeFolderId,
  ]);

  const handleOpenItem = useCallback(
    (item: UnifiedFileItem) => {
      if (item.kind === "folder") {
        setCurrentFolderId(item.id);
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
        openPanel(
          PANEL_TYPES.CANVAS_EDITOR,
          { id: item.id },
          { title: item.title || "Untitled Canvas", singleton: true }
        );
      } else {
        navigate(`/canvas/${item.id}`);
      }
    },
    [layout, openPanel, navigate]
  );

  const handleNavigateUp = useCallback(() => {
    if (!currentFolderId) return;
    const curr = activeFolderById.get(currentFolderId);
    setCurrentFolderId(curr?.parentId ?? null);
  }, [currentFolderId, activeFolderById]);

  const moveItemsToFolder = useCallback(
    async (itemsToMove: UnifiedFileItem[], targetFolderId: string | null) => {
      const folderIds: string[] = [];
      const docItems: { id: number; body: Parameters<typeof updateDoc>[0]["body"] }[] = [];
      const canvasItems: { id: number; body: Parameters<typeof updateCanvas>[0]["body"] }[] = [];

      for (const item of itemsToMove) {
        if (item.kind === "folder") {
          if (item.id === targetFolderId) continue;
          const desc = getDescendantIds(item.id);
          if (targetFolderId && desc.has(targetFolderId)) continue;
          if (item.folderId !== targetFolderId) folderIds.push(item.id);
        } else if (item.kind === "doc") {
          const meta = docMetaById.get(item.id) ?? parseDocMetadata(item.doc.metadata);
          if (meta.folderId === targetFolderId) continue;
          docItems.push({
            id: item.doc.id,
            body: {
              title: item.doc.title,
              content: item.doc.content,
              plainText: item.doc.plainText,
              metadata: serializeDocMetadata({ ...meta, folderId: targetFolderId }),
              lastSync: item.doc.lastSync,
              status: item.doc.status,
              yjsState: item.doc.yjsState,
              backendUuid: item.doc.backendUuid,
              slug: item.doc.slug,
            },
          });
        } else {
          const meta = canvasMetaById.get(item.id) ?? parseCanvasMetadata(item.canvas.metadata);
          if (meta.folderId === targetFolderId) continue;
          canvasItems.push({
            id: item.canvas.id,
            body: {
              title: item.canvas.title,
              scene: item.canvas.scene,
              metadata: serializeCanvasMetadata({ ...meta, folderId: targetFolderId }),
              lastSync: item.canvas.lastSync,
              status: item.canvas.status,
              backendUuid: item.canvas.backendUuid,
              slug: item.canvas.slug,
            },
          });
        }
      }

      const ops: Promise<unknown>[] = [];
      if (folderIds.length > 0) ops.push(moveFoldersBatch(folderIds, targetFolderId));
      if (docItems.length > 0) ops.push(batchMoveDocs({ items: docItems, targetFolderId }).unwrap());
      if (canvasItems.length > 0) ops.push(batchUpdateCanvasesMetadata({ items: canvasItems }).unwrap());
      if (ops.length === 0) return;

      const movedCount = folderIds.length + docItems.length + canvasItems.length;
      dispatch(startActivity({ label: `Đang di chuyển ${movedCount} mục…`, total: ops.length }));
      try {
        let done = 0;
        await Promise.all(
          ops.map((p) =>
            p.then((res) => {
              done += 1;
              dispatch(advanceActivity({ completed: done, total: ops.length }));
              return res;
            })
          )
        );
        dispatch(finishActivity({ label: `Đã di chuyển ${movedCount} mục` }));
        message.success(`Đã di chuyển ${movedCount} mục`);
      } catch (err) {
        dispatch(finishActivity({ label: "Di chuyển thất bại", error: true }));
        throw err;
      }
    },
    [
      dispatch,
      getDescendantIds,
      docMetaById,
      canvasMetaById,
      moveFoldersBatch,
      batchMoveDocs,
      batchUpdateCanvasesMetadata,
    ]
  );

  const moveItemsToTrash = useCallback(
    async (itemsToTrash: UnifiedFileItem[]) => {
      if (itemsToTrash.length === 0) return;
      dispatch(startActivity({ label: `Đang chuyển ${itemsToTrash.length} mục vào Thùng rác…` }));
      const ts = new Date().toISOString();
      const folderSubtreeIds = new Set<string>();
      const docItems: { id: number; body: Parameters<typeof updateDoc>[0]["body"] }[] = [];
      const canvasItems: { id: number; body: Parameters<typeof updateCanvas>[0]["body"] }[] = [];

      for (const item of itemsToTrash) {
        if (item.kind === "folder") {
          const ids = await softDeleteFolder(item.id);
          for (const fid of ids) folderSubtreeIds.add(fid);
        } else if (item.kind === "doc") {
          const meta = docMetaById.get(item.id) ?? parseDocMetadata(item.doc.metadata);
          docItems.push({
            id: item.doc.id,
            body: {
              title: item.doc.title,
              content: item.doc.content,
              plainText: item.doc.plainText,
              metadata: serializeDocMetadata({ ...meta, deletedAt: ts }),
              lastSync: item.doc.lastSync,
              status: item.doc.status,
              yjsState: item.doc.yjsState,
              backendUuid: item.doc.backendUuid,
              slug: item.doc.slug,
            },
          });
        } else {
          const meta = canvasMetaById.get(item.id) ?? parseCanvasMetadata(item.canvas.metadata);
          canvasItems.push({
            id: item.canvas.id,
            body: {
              title: item.canvas.title,
              scene: item.canvas.scene,
              metadata: serializeCanvasMetadata({ ...meta, deletedAt: ts }),
              lastSync: item.canvas.lastSync,
              status: item.canvas.status,
              backendUuid: item.canvas.backendUuid,
              slug: item.canvas.slug,
            },
          });
        }
      }

      if (folderSubtreeIds.size > 0) {
        for (const d of activeDocs) {
          const meta = docMetaById.get(d.id) ?? parseDocMetadata(d.metadata);
          if (meta.folderId && folderSubtreeIds.has(meta.folderId)) {
            docItems.push({
              id: d.id,
              body: {
                title: d.title,
                content: d.content,
                plainText: d.plainText,
                metadata: serializeDocMetadata({ ...meta, deletedAt: ts }),
                lastSync: d.lastSync,
                status: d.status,
                yjsState: d.yjsState,
                backendUuid: d.backendUuid,
                slug: d.slug,
              },
            });
          }
        }
        for (const c of activeCanvases) {
          const meta = canvasMetaById.get(c.id) ?? parseCanvasMetadata(c.metadata);
          if (meta.folderId && folderSubtreeIds.has(meta.folderId)) {
            canvasItems.push({
              id: c.id,
              body: {
                title: c.title,
                scene: c.scene,
                metadata: serializeCanvasMetadata({ ...meta, deletedAt: ts }),
                lastSync: c.lastSync,
                status: c.status,
                backendUuid: c.backendUuid,
                slug: c.slug,
              },
            });
          }
        }
      }

      const ops: Promise<unknown>[] = [];
      if (docItems.length > 0) {
        ops.push(batchMoveDocs({ items: docItems, targetFolderId: currentFolderId }).unwrap());
      }
      if (canvasItems.length > 0) {
        ops.push(batchUpdateCanvasesMetadata({ items: canvasItems }).unwrap());
      }
      try {
        if (ops.length > 0) await Promise.all(ops);
        dispatch(finishActivity({ label: `Đã chuyển ${itemsToTrash.length} mục vào Thùng rác` }));
        message.success(`Đã chuyển ${itemsToTrash.length} mục vào Thùng rác`);
      } catch (err) {
        dispatch(finishActivity({ label: "Chuyển vào thùng rác thất bại", error: true }));
        throw err;
      }
    },
    [
      dispatch,
      softDeleteFolder,
      docMetaById,
      canvasMetaById,
      activeDocs,
      activeCanvases,
      batchMoveDocs,
      batchUpdateCanvasesMetadata,
      currentFolderId,
    ]
  );

  const allItemsByKey = useMemo(() => {
    const map = new Map<string, UnifiedFileItem>();
    for (const f of activeFolders) {
      map.set(`folder:${f.id}`, {
        kind: "folder",
        key: `folder:${f.id}`,
        id: f.id,
        title: f.name,
        folderId: normalizeFolderId(f.parentId),
        updatedAt: f.updatedAt,
        childCount: folderChildCountMap.get(f.id) ?? 0,
        folder: f,
      });
    }
    for (const d of activeDocs) {
      const meta = docMetaById.get(d.id) ?? parseDocMetadata(d.metadata);
      map.set(`doc:${d.id}`, {
        kind: "doc",
        key: `doc:${d.id}`,
        id: d.id,
        title: d.title || "Untitled",
        folderId: normalizeFolderId(meta.folderId),
        status: d.status === 1 ? 1 : 0,
        updatedAt: d.updatedAt || d.lastSync || null,
        doc: d,
      });
    }
    for (const c of activeCanvases) {
      const meta = canvasMetaById.get(c.id) ?? parseCanvasMetadata(c.metadata);
      map.set(`canvas:${c.id}`, {
        kind: "canvas",
        key: `canvas:${c.id}`,
        id: c.id,
        title: c.title || "Untitled Canvas",
        folderId: normalizeFolderId(meta.folderId),
        status: c.status === 1 ? 1 : 0,
        updatedAt: c.updatedAt || c.lastSync || null,
        canvas: c,
      });
    }
    return map;
  }, [activeFolders, activeDocs, activeCanvases, normalizeFolderId, folderChildCountMap, docMetaById, canvasMetaById]);

  const handlePasteItems = useCallback(
    async (clip: ExplorerClipboard) => {
      const clipItems = clip.keys
        .map((k) => allItemsByKey.get(k))
        .filter((i): i is UnifiedFileItem => Boolean(i));
      if (clipItems.length === 0) return;

      if (clip.mode === "cut") {
        await moveItemsToFolder(clipItems, currentFolderId);
        return;
      }

      // Copy mode: duplicate docs & canvases into currentFolderId
      const copyable = clipItems.filter((i) => i.kind === "doc" || i.kind === "canvas");
      if (copyable.length === 0) {
        message.info("Chỉ hỗ trợ sao chép Doc và Canvas (dùng Ctrl+X để di chuyển thư mục).");
        return;
      }
      dispatch(startActivity({ label: `Đang sao chép ${copyable.length} mục…`, total: copyable.length }));
      let copied = 0;
      try {
        for (const item of copyable) {
          if (item.kind === "doc") {
            const meta = docMetaById.get(item.id) ?? parseDocMetadata(item.doc.metadata);
            await createDoc({
              title: `${item.title} (Copy)`,
              content: item.doc.content,
              plainText: item.doc.plainText,
              metadata: serializeDocMetadata({ ...meta, folderId: currentFolderId }),
              lastSync: null,
              status: item.doc.status,
            }).unwrap();
            copied++;
          } else if (item.kind === "canvas") {
            const meta = canvasMetaById.get(item.id) ?? parseCanvasMetadata(item.canvas.metadata);
            await createCanvas({
              title: `${item.title} (Copy)`,
              scene: item.canvas.scene,
              metadata: serializeCanvasMetadata({ ...meta, folderId: currentFolderId }),
              lastSync: null,
              status: item.canvas.status,
            });
            copied++;
          }
          dispatch(advanceActivity({ completed: copied, total: copyable.length }));
        }
        dispatch(finishActivity({ label: `Đã sao chép ${copied} mục` }));
        message.success(`Đã sao chép ${copied} mục`);
      } catch (err) {
        dispatch(finishActivity({ label: "Sao chép thất bại", error: true }));
        throw err;
      }
    },
    [dispatch, allItemsByKey, moveItemsToFolder, currentFolderId, docMetaById, canvasMetaById, createDoc, createCanvas]
  );

  const {
    selectedKeys,
    setSelectedKeys,
    focusedKey,
    renamingKey,
    setRenamingKey,
    clipboard,
    cutKeySet,
    itemByKey,
    handleRowClick,
    handleToggleSelect,
    handleSelectAll,
    handleClearSelection,
    copyToClipboard,
    clearClipboard,
    handleKeyDown,
  } = useExplorerSelection({
    items: displayItems,
    onOpenItem: handleOpenItem,
    onNavigateUp: handleNavigateUp,
    onTrashItems: (itemsToTrash) => {
      void moveItemsToTrash(itemsToTrash).then(() => setSelectedKeys(new Set()));
    },
    onPasteItems: (clip) => {
      void handlePasteItems(clip).then(() => {
        if (clip.mode === "cut") clearClipboard();
      });
    },
  });

  const handleMarqueeSelection = useCallback(
    (keys: Set<string>, additive: boolean) => {
      if (!additive) {
        setSelectedKeys(keys);
      } else {
        setSelectedKeys((prev) => new Set([...prev, ...keys]));
      }
    },
    [setSelectedKeys]
  );

  const { marqueeRect, handleMarqueePointerDown } = useMarqueeSelection({
    containerRef: fileListContainerRef,
    disabled: renamingKey !== null,
    onSelectionChange: handleMarqueeSelection,
  });

  const handleSortChange = useCallback(
    (field: FileSortField) => {
      if (sortConfig.field === field) {
        setSortConfig({
          field,
          direction: sortConfig.direction === "ASC" ? "DESC" : "ASC",
        });
      } else {
        setSortConfig({
          field,
          direction: field === "title" || field === "type" ? "ASC" : "DESC",
        });
      }
    },
    [sortConfig, setSortConfig]
  );

  const allSelected = displayItems.length > 0 && displayItems.every((i) => selectedKeys.has(i.key));

  const handleToggleSelectAll = useCallback(() => {
    if (allSelected) {
      handleClearSelection();
    } else {
      handleSelectAll();
    }
  }, [allSelected, handleClearSelection, handleSelectAll]);

  const handleCommitRename = useCallback(
    async (item: UnifiedFileItem, newTitle: string) => {
      setRenamingKey(null);
      dispatch(startActivity({ label: `Đang đổi tên "${item.title}"…` }));
      try {
        if (item.kind === "folder") {
          await renameFolder(item.id, newTitle);
        } else if (item.kind === "doc") {
          await updateDoc({
            id: item.doc.id,
            body: {
              title: newTitle,
              content: item.doc.content,
              plainText: item.doc.plainText,
              metadata: item.doc.metadata,
              lastSync: item.doc.lastSync,
              status: item.doc.status,
              yjsState: item.doc.yjsState,
              backendUuid: item.doc.backendUuid,
              slug: item.doc.slug,
            },
          }).unwrap();
        } else {
          await updateCanvas({
            id: item.canvas.id,
            body: {
              title: newTitle,
              scene: item.canvas.scene,
              metadata: item.canvas.metadata,
              lastSync: item.canvas.lastSync,
              status: item.canvas.status,
              backendUuid: item.canvas.backendUuid,
              slug: item.canvas.slug,
            },
          }).unwrap();
        }
        dispatch(finishActivity({ label: `Đã đổi tên thành "${newTitle}"` }));
        message.success("Đã đổi tên");
      } catch {
        dispatch(finishActivity({ label: "Đổi tên thất bại", error: true }));
        message.error("Đổi tên thất bại");
      }
    },
    [dispatch, setRenamingKey, renameFolder, updateDoc, updateCanvas]
  );

  const handleDragKeysStart = useCallback(
    (keys: string[]) => {
      const disabled = new Set<string>();
      for (const k of keys) {
        const it = allItemsByKey.get(k);
        if (it?.kind === "folder") {
          for (const id of getDescendantIds(it.id)) disabled.add(id);
        }
      }
      disabledDropIdsRef.current = disabled;
    },
    [allItemsByKey, getDescendantIds]
  );

  const handleDragKeysEnd = useCallback(() => {
    disabledDropIdsRef.current = new Set();
  }, []);

  const canDropToFolder = useCallback(
    (draggedKeys: string[], targetFolderId: string | null): boolean => {
      if (draggedKeys.length === 0) return false;
      if (targetFolderId && disabledDropIdsRef.current.has(targetFolderId)) return false;
      // Only allow drop if at least one dragged item is not already in targetFolderId
      return draggedKeys.some((k) => {
        const it = allItemsByKey.get(k);
        return it ? it.folderId !== targetFolderId : true;
      });
    },
    [allItemsByKey]
  );

  const handleDropItemsToFolder = useCallback(
    (draggedKeys: string[], targetFolderId: string | null) => {
      const itemsToMove = draggedKeys
        .map((k) => allItemsByKey.get(k))
        .filter((i): i is UnifiedFileItem => Boolean(i));
      if (itemsToMove.length === 0) return;
      void moveItemsToFolder(itemsToMove, targetFolderId).then(() => {
        setSelectedKeys(new Set());
      });
    },
    [allItemsByKey, moveItemsToFolder, setSelectedKeys]
  );

  const {
    dragState,
    dropTargetFolderId,
    justFinishedDragRef,
    handleRowPointerDown,
  } = useFilePointerDrag({
    selectedKeys,
    renamingKey,
    canDropToFolder,
    onDragKeysStart: handleDragKeysStart,
    onDragKeysEnd: handleDragKeysEnd,
    onDropItemsToFolder: handleDropItemsToFolder,
    onSpringOpenFolder: (folderId) => setCurrentFolderId(folderId),
  });

  const draggingKeySet = useMemo(
    () => (dragState ? new Set(dragState.keys) : new Set<string>()),
    [dragState]
  );

  const handleOpenMoveModalForItem = useCallback(
    (item: UnifiedFileItem) => {
      const disabledFolderIds =
        item.kind === "folder" ? getDescendantIds(item.id) : new Set<string>();
      setFolderModalMode({
        type: "move",
        title: `Di chuyển "${item.title}"`,
        initialTargetId: item.folderId,
        disabledFolderIds,
        onConfirmMove: async (targetFolderId) => {
          await moveItemsToFolder([item], targetFolderId);
        },
      });
    },
    [getDescendantIds, moveItemsToFolder]
  );

  const handleMoveSelected = useCallback(() => {
    const selectedItems = Array.from(selectedKeys)
      .map((k) => itemByKey.get(k))
      .filter((i): i is UnifiedFileItem => Boolean(i));
    if (selectedItems.length === 0) return;

    const disabledFolderIds = new Set<string>();
    for (const item of selectedItems) {
      if (item.kind === "folder") {
        for (const id of getDescendantIds(item.id)) disabledFolderIds.add(id);
      }
    }

    setFolderModalMode({
      type: "move",
      title: `Di chuyển ${selectedItems.length} mục đã chọn`,
      initialTargetId: currentFolderId,
      disabledFolderIds,
      onConfirmMove: async (targetFolderId) => {
        await moveItemsToFolder(selectedItems, targetFolderId);
        setSelectedKeys(new Set());
      },
    });
  }, [selectedKeys, itemByKey, getDescendantIds, currentFolderId, moveItemsToFolder, setSelectedKeys]);

  const handleRestoreServerOne = useCallback(
    async (item: Extract<UnifiedFileItem, { kind: "doc" | "canvas" }>) => {
      setRestoringKey(item.key);
      try {
        const res =
          item.kind === "doc"
            ? await restoreDocs({ ids: [item.id] }).unwrap()
            : await restoreCanvases({ ids: [item.id] }).unwrap();
        if (res.count > 0) {
          message.success("Đã khôi phục từ Server!");
        } else {
          message.warning("Không tìm thấy bản lưu trên Server.");
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Khôi phục từ Server thất bại";
        message.error(msg);
      } finally {
        setRestoringKey(null);
      }
    },
    [restoreDocs, restoreCanvases]
  );

  const handleRestoreServerBulk = useCallback(async () => {
    const selectedItems = Array.from(selectedKeys)
      .map((k) => itemByKey.get(k))
      .filter((i): i is UnifiedFileItem => Boolean(i));
    const docIds = selectedItems.filter((i) => i.kind === "doc").map((i) => i.id);
    const canvasIds = selectedItems.filter((i) => i.kind === "canvas").map((i) => i.id);

    try {
      let total = 0;
      if (selectedItems.length === 0) {
        const [dRes, cRes] = await Promise.all([
          restoreDocs(undefined).unwrap(),
          restoreCanvases(undefined).unwrap(),
        ]);
        total = dRes.count + cRes.count;
      } else {
        if (docIds.length > 0) {
          total += (await restoreDocs({ ids: docIds }).unwrap()).count;
        }
        if (canvasIds.length > 0) {
          total += (await restoreCanvases({ ids: canvasIds }).unwrap()).count;
        }
        setSelectedKeys(new Set());
      }
      if (total > 0) {
        message.success(`Đã khôi phục ${total} mục từ Server!`);
      } else {
        message.warning("Không có mục nào được khôi phục từ Server.");
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Khôi phục từ Server thất bại";
      message.error(msg);
    }
  }, [selectedKeys, itemByKey, restoreDocs, restoreCanvases]);

  const handleNewDoc = async () => {
    try {
      const meta = currentFolderId
        ? serializeDocMetadata({
            ...parseDocMetadata(null),
            folderId: currentFolderId,
          })
        : null;
      const doc = await createDoc({
        title: "Untitled",
        content: null,
        metadata: meta,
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

  const handleNewCanvas = async () => {
    const meta = currentFolderId
      ? serializeCanvasMetadata({
          ...parseCanvasMetadata(null),
          folderId: currentFolderId,
        })
      : null;
    const newCanvas = await createCanvas({
      title: "Untitled Canvas",
      scene: JSON.stringify(EMPTY_SCENE),
      metadata: meta,
      lastSync: null,
      status: 1,
    });
    if (panelMode) {
      openPanel(
        PANEL_TYPES.CANVAS_EDITOR,
        { id: newCanvas.id },
        { title: newCanvas.title || "Untitled Canvas", singleton: true }
      );
    } else {
      navigate(`/canvas/${newCanvas.id}`);
    }
  };

  const handleImport = useCallback(
    async (format: ImportFormat, file: File) => {
      const folderMeta = currentFolderId
        ? serializeDocMetadata({ ...parseDocMetadata(null), folderId: currentFolderId })
        : null;

      try {
        if (format === "markdown") {
          const text = await file.text();
          const { blocknoteMarkdownToBlocks } = await import(
            "@/presentation/features/docs/pages/DocEditorPage/importHelpers"
          );
          const blocks = await blocknoteMarkdownToBlocks(text);
          const result = await createDoc({
            title: file.name.replace(/\.md$/, ""),
            content: JSON.stringify(blocks),
            metadata: folderMeta,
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
          const { blocknoteHTMLToBlocks } = await import(
            "@/presentation/features/docs/pages/DocEditorPage/importHelpers"
          );
          const blocks = await blocknoteHTMLToBlocks(text);
          const result = await createDoc({
            title: file.name.replace(/\.html?$/, ""),
            content: JSON.stringify(blocks),
            metadata: folderMeta,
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
          const { importMarkdownZip } = await import(
            "@/presentation/features/docs/importers/markdownZipImporter"
          );
          const imported = await importMarkdownZip(file);
          for (const d of imported) {
            await createDoc({
              title: d.title,
              content: JSON.stringify(d.blocks),
              metadata: folderMeta,
              lastSync: null,
              status: 1,
            });
          }
          message.success(`Imported ${imported.length} document(s) from zip`);
          return;
        }
        if (format === "notion") {
          const { importNotionZip } = await import(
            "@/presentation/features/docs/importers/notionZipImporter"
          );
          const imported = await importNotionZip(file);
          for (const d of imported) {
            await createDoc({
              title: d.title,
              content: JSON.stringify(d.blocks),
              metadata: folderMeta,
              lastSync: null,
              status: 1,
            });
          }
          message.success(`Imported ${imported.length} Notion page(s)`);
          return;
        }
        if (format === "snapshot") {
          const text = await file.text();
          const parsed = JSON.parse(text);
          const parsedMeta = parseDocMetadata(
            typeof parsed.metadata === "string" || parsed.metadata === null
              ? parsed.metadata
              : JSON.stringify(parsed.metadata)
          );
          const mergedMeta = currentFolderId
            ? serializeDocMetadata({ ...parsedMeta, folderId: currentFolderId })
            : serializeDocMetadata(parsedMeta);
          const result = await createDoc({
            title: parsed.title || file.name.replace(/\.json$/, ""),
            content:
              typeof parsed.content === "string"
                ? parsed.content
                : JSON.stringify(parsed.content ?? []),
            metadata: mergedMeta,
            lastSync: null,
            status: 1,
          }).unwrap();
          if (panelMode) {
            openPanel(PANEL_TYPES.DOC_EDITOR, { id: result.id }, { title: result.title ?? "Document" });
          } else {
            navigate(`/docs/${result.id}`);
          }
        }
      } catch (err) {
        console.error("[Import] failed:", format, err);
        message.error(`Import failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [createDoc, currentFolderId, navigate, openPanel, panelMode]
  );

  const handleImportText = useCallback(
    async (format: ImportTextFormat, text: string) => {
      const folderMeta = currentFolderId
        ? serializeDocMetadata({ ...parseDocMetadata(null), folderId: currentFolderId })
        : null;
      try {
        if (format === "markdown") {
          const { blocknoteMarkdownToBlocks } = await import(
            "@/presentation/features/docs/pages/DocEditorPage/importHelpers"
          );
          const blocks = await blocknoteMarkdownToBlocks(text);
          const result = await createDoc({
            title: "Imported markdown",
            content: JSON.stringify(blocks),
            metadata: folderMeta,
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
          const { blocknoteHTMLToBlocks } = await import(
            "@/presentation/features/docs/pages/DocEditorPage/importHelpers"
          );
          const blocks = await blocknoteHTMLToBlocks(text);
          const result = await createDoc({
            title: "Imported HTML",
            content: JSON.stringify(blocks),
            metadata: folderMeta,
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
          const parsedMeta = parseDocMetadata(
            typeof parsed.metadata === "string" || parsed.metadata === null
              ? parsed.metadata
              : JSON.stringify(parsed.metadata)
          );
          const mergedMeta = currentFolderId
            ? serializeDocMetadata({ ...parsedMeta, folderId: currentFolderId })
            : serializeDocMetadata(parsedMeta);
          const result = await createDoc({
            title: parsed.title || "Imported snapshot",
            content:
              typeof parsed.content === "string"
                ? parsed.content
                : JSON.stringify(parsed.content ?? []),
            metadata: mergedMeta,
            lastSync: null,
            status: 1,
          }).unwrap();
          if (panelMode) {
            openPanel(PANEL_TYPES.DOC_EDITOR, { id: result.id }, { title: result.title ?? "Document" });
          } else {
            navigate(`/docs/${result.id}`);
          }
        }
      } catch (err) {
        console.error("[Import text] failed:", format, err);
        message.error(`Import failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [createDoc, currentFolderId, navigate, openPanel, panelMode]
  );

  const hasActiveFilters = Boolean(
    searchQuery.trim() ||
      typeFilter !== "all" ||
      statusFilter !== "all"
  );

  const handleResetFilters = useCallback(() => {
    setSearchQuery("");
    setDebouncedQuery("");
    setTypeFilter("all");
    setStatusFilter("all");
  }, []);

  const isLoadingDisplay =
    (debouncedQuery ? isSearchingDocs : isDocsLoading) || isCanvasesLoading;

  const content = (
    <main className="dashboard-main">
      <section
        ref={pageContentRef}
        tabIndex={0}
        onKeyDown={handleKeyDown}
        onDragEnter={(e) => {
          if (e.dataTransfer.types.includes("Files")) {
            externalDragDepthRef.current += 1;
            setIsExternalDragOver(true);
          }
        }}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes("Files")) {
            e.preventDefault();
            e.dataTransfer.dropEffect = "copy";
          }
        }}
        onDragLeave={() => {
          if (externalDragDepthRef.current > 0) {
            externalDragDepthRef.current -= 1;
            if (externalDragDepthRef.current === 0) {
              setIsExternalDragOver(false);
            }
          }
        }}
        onDrop={(e) => {
          externalDragDepthRef.current = 0;
          setIsExternalDragOver(false);
          const droppedFiles = Array.from(e.dataTransfer.files || []);
          if (droppedFiles.length === 0) return;
          e.preventDefault();
          for (const file of droppedFiles) {
            const lower = file.name.toLowerCase();
            if (lower.endsWith(".md")) void handleImport("markdown", file);
            else if (lower.endsWith(".html") || lower.endsWith(".htm")) void handleImport("html", file);
            else if (lower.endsWith(".json")) void handleImport("snapshot", file);
            else if (lower.endsWith(".zip")) void handleImport("markdown-zip", file);
            else message.warning(`Không hỗ trợ định dạng tệp "${file.name}"`);
          }
        }}
        className={`dashboard-content files-page-content${isExternalDragOver ? " is-external-drag-over" : ""}`}
      >
        <header ref={explorerBarRef} className="files-explorer-bar">
          {/* Row 1: Breadcrumb + Commands */}
          <div className="files-explorer-top">
            <div className="files-explorer-breadcrumb" aria-label="Files location">
              <span className="files-explorer-breadcrumb__icon" aria-hidden="true">
                <FolderOpen size={16} />
              </span>
              <span className="files-explorer-breadcrumb__root">Workspace</span>
              <ChevronRight size={14} className="files-explorer-breadcrumb__sep" />
              <button
                type="button"
                data-drop-folder-id={ROOT_DROP_ID}
                className={`files-explorer-breadcrumb__crumb${currentFolderId === null ? " is-current" : ""}${dropTargetFolderId === null ? " is-drop-target" : ""}`}
                onClick={() => setCurrentFolderId(null)}
              >
                Files
              </button>
              {breadcrumbs.map((folder, idx) => {
                const isLast = idx === breadcrumbs.length - 1;
                return (
                  <span key={folder.id} className="files-explorer-breadcrumb__segment">
                    <ChevronRight size={14} className="files-explorer-breadcrumb__sep" />
                    <button
                      type="button"
                      data-drop-folder-id={folder.id}
                      className={`files-explorer-breadcrumb__crumb${isLast ? " is-current" : ""}${dropTargetFolderId === folder.id ? " is-drop-target" : ""}`}
                      onClick={() => setCurrentFolderId(folder.id)}
                      title={folder.name}
                    >
                      {folder.name}
                    </button>
                  </span>
                );
              })}
              <span className="files-explorer-count" title="Số mục đang hiển thị">
                {displayItems.length}
              </span>
            </div>

            <div className="files-explorer-commands">
              <button
                type="button"
                className="files-cmd-btn files-cmd-btn--ghost"
                onClick={() =>
                  layout
                    ? openPanel(PANEL_TYPES.TRASH, {}, { singleton: true })
                    : navigate("/trash")
                }
                title="Mở Thùng rác"
              >
                <Trash2 size={14} />
                <span>Thùng rác{trashCount > 0 ? ` (${trashCount})` : ""}</span>
              </button>
              <button
                type="button"
                className="files-cmd-btn files-cmd-btn--outline"
                onClick={() => setImportModalOpen(true)}
                title="Import tài liệu"
              >
                <Upload size={14} />
                <span>Import</span>
              </button>
              <button
                type="button"
                className="files-cmd-btn files-cmd-btn--ghost"
                onClick={() =>
                  setFolderModalMode({
                    type: "create",
                    parentId: currentFolderId,
                    parentLabel: getFolderPathLabel(currentFolderId),
                  })
                }
                title="Tạo thư mục con"
              >
                <FolderPlus size={14} />
                <span>New Folder</span>
              </button>
              <button
                type="button"
                className="files-cmd-btn files-cmd-btn--outline"
                onClick={handleNewCanvas}
                disabled={isCreatingCanvas}
              >
                <Frame size={14} />
                <span>New Canvas</span>
              </button>
              <button
                type="button"
                className="files-cmd-btn files-cmd-btn--primary"
                onClick={handleNewDoc}
              >
                <Plus size={14} />
                <span>New Doc</span>
              </button>
            </div>
          </div>

          {/* Row 2: Search + Scope Checkbox + Filters */}
          <div className="files-explorer-toolbar">
            <div className="files-explorer-search-group">
              <div className="files-explorer-search">
                <Search size={15} className="files-explorer-search__icon" />
                <input
                  type="text"
                  placeholder={
                    searchAllFolders ? "Tìm trong tất cả thư mục…" : "Tìm trong thư mục hiện tại…"
                  }
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="files-explorer-search__input"
                  aria-label="Search files"
                />
                {searchQuery && (
                  <button
                    type="button"
                    className="files-explorer-search__clear"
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

              <label
                className="files-explorer-scope-toggle"
                title="Bật để tìm toàn bộ thư mục; tắt để chỉ tìm trong thư mục hiện tại"
              >
                <input
                  type="checkbox"
                  checked={searchAllFolders}
                  onChange={(e) => setSearchAllFolders(e.target.checked)}
                />
                <span>Tìm toàn bộ</span>
              </label>
            </div>

            <div className="files-explorer-filters">
              <div className="files-explorer-segmented" role="group" aria-label="Filter by type">
                {(
                  [
                    { key: "all", label: "All" },
                    { key: "doc", label: "Docs" },
                    { key: "canvas", label: "Canvas" },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    className={`files-explorer-segmented__btn${typeFilter === item.key ? " is-active" : ""}`}
                    onClick={() => setTypeFilter(item.key)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <div className="files-explorer-segmented" role="group" aria-label="Filter by status">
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
                    className={`files-explorer-segmented__btn${statusFilter === item.key ? " is-active" : ""}`}
                    onClick={() => setStatusFilter(item.key)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <Select
                value={`${sortConfig.field}:${sortConfig.direction}`}
                onChange={(val) => {
                  const [field, direction] = val.split(":") as [FileSortField, "ASC" | "DESC"];
                  setSortConfig({ field, direction });
                }}
                className="files-explorer-sort"
                options={[
                  { value: "updatedAt:DESC", label: "Modified (Newest)" },
                  { value: "updatedAt:ASC", label: "Modified (Oldest)" },
                  { value: "title:ASC", label: "Name (A → Z)" },
                  { value: "title:DESC", label: "Name (Z → A)" },
                  { value: "type:ASC", label: "Type" },
                  { value: "status:DESC", label: "Status (Published first)" },
                ]}
              />

              {hasActiveFilters && (
                <button
                  type="button"
                  className="files-explorer-reset-btn"
                  onClick={handleResetFilters}
                  title="Đặt lại bộ lọc"
                >
                  <RotateCcw size={13} />
                  <span>Reset</span>
                </button>
              )}
            </div>
          </div>

          {/* Row 3: Selection & Bulk Command Strip */}
          <div className="files-explorer-selection">
            <div className="files-explorer-selection__left">
              <label className="files-bulk-select-all">
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={handleToggleSelectAll}
                  disabled={displayItems.length === 0}
                />
                <span>
                  {selectedKeys.size > 0
                    ? `Đã chọn ${selectedKeys.size}/${displayItems.length}`
                    : `Chọn tất cả (${displayItems.length})`}
                </span>
              </label>
              {selectedKeys.size > 0 && (
                <button
                  type="button"
                  className="files-explorer-selection__clear"
                  onClick={() => setSelectedKeys(new Set())}
                >
                  Bỏ chọn
                </button>
              )}
            </div>

            <div className="files-bulk-actions">
              {selectedKeys.size > 0 && (
                <button
                  type="button"
                  className="files-bulk-btn files-bulk-btn--neutral"
                  onClick={handleMoveSelected}
                >
                  <FolderInput size={14} />
                  <span>Di chuyển ({selectedKeys.size})</span>
                </button>
              )}
              <button
                type="button"
                className="files-bulk-btn files-bulk-btn--restore"
                onClick={handleRestoreServerBulk}
                disabled={isRestoringBulk}
              >
                <CloudDownload size={14} />
                <span>
                  {isRestoringBulk
                    ? "Đang khôi phục…"
                    : selectedKeys.size > 0
                      ? `Khôi phục (${selectedKeys.size})`
                      : "Khôi phục từ Server"}
                </span>
              </button>
              {selectedKeys.size > 0 && (
                <button
                  type="button"
                  className="files-bulk-btn files-bulk-btn--danger"
                  onClick={() => {
                    const itemsToTrash = Array.from(selectedKeys)
                      .map((k) => itemByKey.get(k))
                      .filter((i): i is UnifiedFileItem => Boolean(i));
                    if (itemsToTrash.length > 0) {
                      void moveItemsToTrash(itemsToTrash).then(() => setSelectedKeys(new Set()));
                    }
                  }}
                >
                  <Trash2 size={14} />
                  <span>Chuyển vào thùng rác ({selectedKeys.size})</span>
                </button>
              )}
            </div>
          </div>
        </header>

        <FileList
          items={displayItems}
          isLoading={isLoadingDisplay}
          selectedKeys={selectedKeys}
          focusedKey={focusedKey}
          cutKeySet={cutKeySet}
          draggingKeySet={draggingKeySet}
          dropTargetFolderId={typeof dropTargetFolderId === "string" ? dropTargetFolderId : null}
          renamingKey={renamingKey}
          onToggleSelect={handleToggleSelect}
          onRowClick={(item, e) => {
            if (justFinishedDragRef.current) return;
            handleRowClick(item, e);
          }}
          onRowDoubleClick={handleOpenItem}
          onRowPointerDown={handleRowPointerDown}
          onRowContextMenu={(item, e) => {
            if (!selectedKeys.has(item.key)) {
              setSelectedKeys(new Set([item.key]));
            }
            setContextMenu({ x: e.clientX, y: e.clientY, targetItem: item });
          }}
          onEmptyContextMenu={(e) => {
            setContextMenu({ x: e.clientX, y: e.clientY, targetItem: null });
          }}
          onCommitRename={(item, newTitle) => void handleCommitRename(item, newTitle)}
          onCancelRename={() => setRenamingKey(null)}
          containerRef={fileListContainerRef}
          marqueeRect={marqueeRect}
          onMarqueePointerDown={handleMarqueePointerDown}
          sortConfig={sortConfig}
          onSortChange={handleSortChange}
          showFolderPath={Boolean(searchAllFolders && debouncedQuery)}
          getFolderPathLabel={getFolderPathLabel}
          onOpenFolder={(folderId) => setCurrentFolderId(folderId)}
          onRenameFolder={(item) =>
            setFolderModalMode({ type: "rename", folder: item.folder })
          }
          onMoveItem={handleOpenMoveModalForItem}
          onTrashItem={(item) => void moveItemsToTrash([item])}
          onRestoreServer={handleRestoreServerOne}
          restoringKey={restoringKey}
        />

        {dragState && (
          <div
            className="file-drag-floating-badge"
            style={{ left: dragState.x + 14, top: dragState.y + 14 }}
          >
            {dragState.label}
          </div>
        )}

        <FileContextMenu
          menu={contextMenu}
          selectedCount={selectedKeys.size}
          hasClipboard={Boolean(clipboard && clipboard.keys.length > 0)}
          onClose={() => setContextMenu(null)}
          onOpenItem={handleOpenItem}
          onOpenDocPopup={(docId) => {
            const d = docs.find((x) => x.id === docId);
            openDocPopup(docId, d?.title || "Untitled");
          }}
          onRenameItem={(item) => setRenamingKey(item.key)}
          onCut={() => copyToClipboard("cut")}
          onCopy={() => copyToClipboard("copy")}
          onPaste={() => {
            if (clipboard) {
              void handlePasteItems(clipboard).then(() => {
                if (clipboard.mode === "cut") clearClipboard();
              });
            }
          }}
          onMove={handleMoveSelected}
          onTrash={() => {
            const itemsToTrash = Array.from(selectedKeys)
              .map((k) => itemByKey.get(k))
              .filter((i): i is UnifiedFileItem => Boolean(i));
            if (itemsToTrash.length > 0) {
              void moveItemsToTrash(itemsToTrash).then(() => setSelectedKeys(new Set()));
            }
          }}
          onNewDoc={() => void handleNewDoc()}
          onNewCanvas={() => void handleNewCanvas()}
          onNewFolder={() =>
            setFolderModalMode({
              type: "create",
              parentId: currentFolderId,
              parentLabel: getFolderPathLabel(currentFolderId),
            })
          }
          onSelectAll={handleSelectAll}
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
      <FolderModal
        mode={folderModalMode}
        activeFolders={activeFolders}
        onClose={() => setFolderModalMode(null)}
        onCreateFolder={async (name, parentId) => {
          await createFolder(name, parentId);
          message.success(`Đã tạo thư mục "${name}"`);
        }}
        onRenameFolder={async (id, name) => {
          await renameFolder(id, name);
          message.success("Đã đổi tên thư mục");
        }}
      />
    </>
  );

  if (panelMode) {
    return (
      <>
        {content}
        {modals}
      </>
    );
  }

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
