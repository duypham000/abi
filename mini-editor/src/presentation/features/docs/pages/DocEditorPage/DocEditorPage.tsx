import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useSelector, useDispatch } from "react-redux";
import { useLayoutManager } from "@/presentation/layout/golden/useLayoutManager";
import { PANEL_TYPES } from "@/presentation/layout/golden/panelRegistry";
import { Modal, message } from "antd";
import Sidebar from "@/presentation/features/dashboard/components/Sidebar";
import { AppBar } from "@/presentation/components/AppBar";
import { type RootState, type AppDispatch } from "@/presentation/store";
import { setCurrentDocId } from "@/presentation/store/docsSlice";
import { useDeleteDocMutation, useCreateDocMutation, useRestoreDocsFromServerMutation, docsApi, type DeleteScope } from "@/infrastructure/api/docsApi";
import { cacheDoc } from "@/infrastructure/tauri/docCacheService";
import { isTauri } from "@/infrastructure/tauri/sqliteDb";
import { parseDocMetadata, type DocBaseSnapshot } from "@/core/interfaces/docs";
import { useDocEditor } from "../../hooks/useDocEditor";
import { useBackendDocSync } from "../../hooks/useBackendDocSync";
import { usePersistedState } from "@/presentation/hooks/usePersistedState";
import { parseOrHashId } from "@/core/utils/idUtils";
import { useDocPopup } from "@/presentation/hooks/useDocPopup";
import { DocEditorToolbar } from "./components/DocEditorToolbar";
import { DocRightPanel } from "./components/DocRightPanel";
import { ImportModal, type ImportFormat, type ImportTextFormat } from "./components/ImportModal/ImportModal";
import { ExportModal } from "./components/ExportModal/ExportModal";
import { DocEditorBody } from "./components/DocEditorBody";
import { Loading } from "@/presentation/components/ui/Loading/Loading";
import { useYjsCollaboration } from "../../hooks/useYjsCollaboration";
import { useGitDocSync } from "../../hooks/useGitDocSync";
import type { BlockNoteChangeMeta } from "@/presentation/components/BlockNote/useBlockNoteEditor";
import { useAgentStore } from "@/presentation/features/agent/store/agentStore";
import { DocSttWidget } from "@/presentation/features/stt/components/DocSttWidget";
import { useSttStore } from "@/presentation/features/stt/store/sttStore";
import { DocRevisionPanel } from "./components/DocRevisionPanel/DocRevisionPanel";
import { FindReplaceBar } from "./components/FindReplaceBar/FindReplaceBar";
import { useFindAndReplace } from "./hooks/useFindAndReplace";
import { DocGitHistoryDrawer } from "@/presentation/features/git/components/DocGitHistoryDrawer";
import { GitConflictModal, type GitConflictResolvedResult } from "@/presentation/features/git/components/GitConflictModal";
import type { GitConflictItem } from "@/core/interfaces/github";
import {
  useGetGithubUserQuery,
  useSaveGitFileMutation,
  useGetWorkspaceManifestQuery,
  useGetFileHistoryQuery,
  useCheckFileStatusMutation,
  usePullRepoMutation,
  githubApi,
} from "@/infrastructure/api/githubApi";
import {
  AGENT_BACKEND_SYNCED_EVENT,
  type AgentBackendSyncedDetail,
} from "@/infrastructure/agent/workspace/miniEditorWorkspaceBridge";
import {
  AGENT_DEEPLINK_NAVIGATE_EVENT,
  consumePendingDeeplink,
  type AgentDeeplinkTarget,
} from "@/infrastructure/agent/workspace/agentDeeplink";
import "./DocEditorPage.scss";

export interface EditorSettings {
  width: "narrow" | "medium" | "wide" | "full";
  pageSize: "A4" | "Letter";
  autoSave: boolean;
  showCanvas: boolean;
  showEditor: boolean;
}

const DEFAULT_SETTINGS: EditorSettings = {
  width: "medium",
  pageSize: "A4",
  autoSave: true,
  showCanvas: false,
  showEditor: true,
};

function parseInitialBlocks(content: string | null | undefined): unknown[] {
  if (!content) return [];
  try {
    const parsed = JSON.parse(content);
    if (Array.isArray(parsed)) return parsed;
    if (parsed && typeof parsed === "object" && Array.isArray(parsed.content)) return parsed.content;
    return [];
  } catch {
    return [{ type: "paragraph", content: [{ type: "text", text: content, styles: {} }] }];
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function extractBlockPlainText(block: any): string {
  if (!block) return "";
  if (typeof block.text === "string") return block.text;
  const content = block.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .map((c: any) => (typeof c === "string" ? c : typeof c?.text === "string" ? c.text : ""))
      .join("");
  }
  return "";
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function findBlockRecursive(blocks: any[], predicate: (b: any) => boolean): any | null {
  if (!Array.isArray(blocks)) return null;
  for (const b of blocks) {
    if (predicate(b)) return b;
    if (Array.isArray(b.children) && b.children.length > 0) {
      const childMatch = findBlockRecursive(b.children, predicate);
      if (childMatch) return childMatch;
    }
  }
  return null;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function findLineTargetInDocument(blocks: any[], targetLine: number): { block: any; codeLineOffset?: number } | null {
  if (!Array.isArray(blocks) || blocks.length === 0) return null;
  let lineCursor = 1;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let lastBlock: any = null;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const walk = (list: any[]): { block: any; codeLineOffset?: number } | null => {
    for (const b of list) {
      lastBlock = b;
      if (b.type === "codeBlock") {
        const text = extractBlockPlainText(b);
        const lineCount = Math.max(1, text.split(/\r?\n/).length);
        const blockStart = lineCursor;
        const blockEnd = lineCursor + lineCount - 1;
        if (targetLine >= blockStart && targetLine <= blockEnd) {
          return { block: b, codeLineOffset: targetLine - blockStart };
        }
        lineCursor += lineCount;
      } else {
        if (lineCursor === targetLine) {
          return { block: b };
        }
        lineCursor += 1;
      }
      if (Array.isArray(b.children) && b.children.length > 0) {
        const childRes = walk(b.children);
        if (childRes) return childRes;
      }
    }
    return null;
  };

  return walk(blocks) ?? (lastBlock ? { block: lastBlock } : null);
}

interface DocEditorPageProps {
  panelMode?: boolean;
  docIdProp?: number;
}

export default function DocEditorPage({ panelMode, docIdProp }: DocEditorPageProps) {
  const params = useParams<{ id?: string }>();
  const navigate = useNavigate();
  const { openPanel, closePanel, updatePanelTitle } = useLayoutManager();

  const docId = docIdProp ?? Number(params.id);
  const dispatch = useDispatch<AppDispatch>();
  const theme = useSelector((state: RootState) => state.app.theme);
  const authUser = useSelector((state: RootState) => state.auth.user);

  const [editorSettings, setEditorSettings] = usePersistedState<EditorSettings>("editor-settings-v2", DEFAULT_SETTINGS);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [editor, setEditor] = useState<any | null>(null);
  const findReplace = useFindAndReplace({ editor });
  const findReplaceRef = useRef(findReplace);
  findReplaceRef.current = findReplace;
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [isSttOpen, setIsSttOpen] = useState(false);
  const isSttRecording = useSttStore((s) => s.recordingState === "recording");
  const editorAreaRef = useRef<HTMLDivElement | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const editorRef = useRef<any>(null);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const handleEditorReady = useCallback((e: any) => {
    setEditor(e);
    editorRef.current = e;
  }, []);

  const pauseAutoPushRef = useRef(false);
  const notifyLocalPushedRef = useRef<(pushed: DocBaseSnapshot) => void>(() => {});
  const handleRemotePushSuccess = useCallback((pushed: DocBaseSnapshot) => {
    notifyLocalPushedRef.current(pushed);
  }, []);

  const {
    doc,
    isSavedOnline,
    isCheckingRemote,
    isSyncedToServer,
    isLoading,
    isFetching,
    saveStatus,
    persistenceState,
    isDirty,
    justSaved,
    lastError,
    lastSavedLocalAt,
    lastSyncedRemoteAt,
    isDraft,
    handleBlocksChange: baseHandleBlocksChange,
    handleTitleChange: baseHandleTitleChange,
    handleMetadataChange,
    triggerSave,
    runWithSaveStatus,
    getLatestSnapshot,
    applyExternalSyncedDoc,
    setCollabActive,
  } = useDocEditor(docId, {
    editorRef,
    autoSave: editorSettings.autoSave,
    pauseAutoRemotePushRef: pauseAutoPushRef,
    onRemotePushSuccess: handleRemotePushSuccess,
  });

  const {
    backendSyncStatus,
    isCheckingBackendSync,
    isApplyingBackendSync,
    syncAnalysis,
    checkBackendSyncStatus,
    confirmPullFromServer,
    confirmAutoMergeFromServer,
    publishConflictForMergePage,
    notifyLocalPushed,
  } = useBackendDocSync({
    docId,
    doc,
    getLatestSnapshot,
    applyExternalSyncedDoc,
    pauseAutoPushRef,
  });

  notifyLocalPushedRef.current = notifyLocalPushed;

  const initialFetchDoneRef = useRef<{ docId: number; done: boolean }>({ docId, done: false });
  if (initialFetchDoneRef.current.docId !== docId) {
    initialFetchDoneRef.current = { docId, done: false };
  }
  if (doc && !isFetching) {
    initialFetchDoneRef.current.done = true;
  }
  const effectivelyLoading = !initialFetchDoneRef.current.done && (isLoading || isFetching);

  const { openDocPopup } = useDocPopup();
  const [deleteDoc] = useDeleteDocMutation();
  const [createDoc] = useCreateDocMutation();
  const [isRightPanelOpen, setIsRightPanelOpen] = useState(false);
  const [rightPanelTab, setRightPanelTab] = useState<"toc" | "properties">("toc");
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [isRevisionPanelOpen, setIsRevisionPanelOpen] = useState(false);
  const [isGitHistoryOpen, setIsGitHistoryOpen] = useState(false);
  const [showConflictModal, setShowConflictModal] = useState(false);
  const [saveGitFile, { isLoading: isSavingGit }] = useSaveGitFileMutation();
  const [checkFileStatus, { isLoading: isCheckingGit }] = useCheckFileStatusMutation();
  const [pullRepo, { isLoading: isPullingGit }] = usePullRepoMutation();

  const [gitFileStatus, setGitFileStatus] = useState<"clean" | "modified" | "untracked" | "conflict" | "behind">("clean");
  const [hasGitChanges, setHasGitChanges] = useState(false);
  const [hasConflict, setHasConflict] = useState(false);
  const [remoteUpdated, setRemoteUpdated] = useState(false);
  const [conflictSnapshot, setConflictSnapshot] = useState<GitConflictItem | null>(null);

  const { data: githubUser } = useGetGithubUserQuery();
  const hasGit = Boolean(
    githubUser?.connected && (githubUser?.activeRepoName || githubUser?.active_repo_name)
  );

  const { data: manifest } = useGetWorkspaceManifestQuery(undefined, { skip: !hasGit });

  const gitFilePath = useMemo(() => {
    const slugKey = doc?.slug || null;
    const uuidKey = doc?.backendUuid || null;
    const matched = manifest?.items?.find((item) => {
      const candidates = [slugKey, uuidKey, String(docId)].filter(Boolean) as string[];
      for (const c of candidates) {
        const prefixed = c.startsWith("doc-") ? c : `doc-${c}`;
        if (
          item.id === c ||
          item.id === prefixed ||
          item.slug === c ||
          item.slug === prefixed ||
          item.path === `nodes/${c}.json` ||
          item.path === `docs/${prefixed}.json`
        ) {
          return true;
        }
      }
      return (
        ((item.kind ?? item.type) === "doc" || item.path.startsWith("docs/doc-")) &&
        parseOrHashId(item.id.startsWith("doc-") ? item.id : `doc-${item.id}`, "doc-") === docId
      );
    });
    if (matched?.path) return matched.path;
    return `docs/doc-${docId}.json`;
  }, [manifest, doc?.slug, doc?.backendUuid, docId]);

  const { data: fileHistory } = useGetFileHistoryQuery(gitFilePath, {
    skip: !hasGit || !docId || isLoading,
  });

  const isDocOnGit = useMemo(() => {
    if (!docId) return false;
    const candidates = [doc?.slug, doc?.backendUuid, String(docId)].filter(Boolean) as string[];
    const inManifest = manifest?.items?.some((item) => {
      if (item.path === gitFilePath) return true;
      return candidates.some((c) => {
        const prefixed = c.startsWith("doc-") ? c : `doc-${c}`;
        return item.id === c || item.id === prefixed || item.slug === c || item.slug === prefixed;
      });
    });
    const hasHistory = Array.isArray(fileHistory) && fileHistory.length > 0;
    return Boolean(inManifest || hasHistory);
  }, [manifest, fileHistory, docId, doc?.slug, doc?.backendUuid, gitFilePath]);

  // Yjs real-time collaboration is only activated when document exists online on backend or git
  const needsGitSync = Boolean(
    !isLoading &&
    !isCheckingRemote &&
    docId > 0 &&
    isDocOnGit &&
    !isSavedOnline &&
    !doc?.backendUuid &&
    !isDirty
  );
  const { backendDocId: syncedBackendId, status: gitSyncStatus } = useGitDocSync(
    docId,
    gitFilePath,
    needsGitSync
  );

  // Kích hoạt Yjs ngầm ngay khi doc có danh tính server (backendUuid), không đợi syncSingle() hoàn tất
  const isOnlineDoc = Boolean(
    docId > 0 && (doc?.backendUuid || isSavedOnline || gitSyncStatus === "synced")
  );

  // Stabilize room target ID and editor mode per docId to prevent mid-edit solo <-> collab remounting
  const collabTargetRef = useRef<{ docId: number; targetId: number | string } | null>(null);
  if (collabTargetRef.current?.docId !== docId) {
    collabTargetRef.current = null;
  }
  if (isOnlineDoc && !collabTargetRef.current) {
    collabTargetRef.current = {
      docId,
      targetId: syncedBackendId || doc?.backendUuid || docId,
    };
  }
  const stableCollabTargetId = isOnlineDoc
    ? (collabTargetRef.current?.targetId ?? syncedBackendId ?? doc?.backendUuid ?? docId)
    : -1;

  const { collaboration: rawCollaboration } = useYjsCollaboration(
    stableCollabTargetId,
    authUser,
    isOnlineDoc
  );

  // Lock editor mode permanently for this docId session once mounted so DocEditorBody
  // NEVER unmounts/remounts mid-session (which would reset scroll, cursor, and view).
  const mountedModeRef = useRef<{ docId: number; mode: "solo" | "collab" } | null>(null);
  if (mountedModeRef.current?.docId !== docId) {
    mountedModeRef.current = null;
  }
  const readyToMountEditor = !effectivelyLoading;

  if (readyToMountEditor && !mountedModeRef.current) {
    mountedModeRef.current = {
      docId,
      mode: rawCollaboration ? "collab" : "solo",
    };
  }
  const effectiveCollab =
    mountedModeRef.current?.mode === "solo" ? null : rawCollaboration;

  useEffect(() => {
    setCollabActive(Boolean(effectiveCollab));
  }, [effectiveCollab, setCollabActive]);

  const collaboration = effectiveCollab;
  const pageLoading = effectivelyLoading;

  const handleOpenSyncMerge = useCallback(() => {
    if (panelMode) {
      openPanel(
        PANEL_TYPES.DOC_SYNC_MERGE,
        { id: docId },
        { title: `Đồng bộ: ${doc?.title || `Doc #${docId}`}`, singleton: true }
      );
    } else {
      navigate(`/docs/${docId}/sync`);
    }
  }, [panelMode, openPanel, docId, doc?.title, navigate]);

  const handleCheckBackendSyncStatus = useCallback(async () => {
    const res = await checkBackendSyncStatus();
    if (res.error) {
      message.error("Không thể kiểm tra trạng thái Server: " + res.error);
      return;
    }
    if (res.status === "local-only") {
      message.info("Tài liệu này chưa có trên Server (chỉ lưu trên máy).");
    } else if (res.status === "synced") {
      message.success("Tài liệu đã đồng bộ hoàn toàn với Server!");
    } else if (res.status === "ahead") {
      message.info("Bản trên máy đang mới hơn Server — Nhấn Ctrl+S để lưu lên Server.");
    } else if (res.status === "behind") {
      const ins = res.analysis?.insertions ?? 0;
      const del = res.analysis?.deletions ?? 0;
      message.info(`Server có bản cập nhật mới (+${ins}/-${del} dòng) — Nhấn nút Sync để kéo về.`);
    } else if (res.status === "mergeable") {
      message.info("Server có thay đổi ở các dòng khác (không xung đột) — Nhấn nút Sync để kéo & tự động gộp.");
    } else if (res.status === "conflict") {
      message.warning(`Phát hiện xung đột ${res.analysis?.conflictCount ?? 1} đoạn với Server — Nhấn nút Sync để mở Merge.`);
    }
  }, [checkBackendSyncStatus]);

  const handleBackendSyncClick = useCallback(async () => {
    const prepared = await checkBackendSyncStatus();
    if (prepared.error) {
      message.error("Không thể kiểm tra trạng thái Server: " + prepared.error);
      return;
    }
    if (prepared.status === "local-only") {
      message.info("Tài liệu này chưa có bản lưu trên Server.");
      return;
    }
    if (prepared.status === "synced") {
      message.success("Tài liệu đã đồng bộ với Server (không có thay đổi mới).");
      return;
    }
    if (prepared.status === "ahead") {
      message.info("Bản trên máy đang mới hơn Server — Nhấn Lưu (Ctrl+S) để đẩy lên Server.");
      return;
    }
    if (prepared.status === "behind") {
      const ins = prepared.analysis?.insertions ?? 0;
      const del = prepared.analysis?.deletions ?? 0;
      Modal.confirm({
        title: "Kéo bản cập nhật mới từ Server?",
        content: `Server có thay đổi mới (+${ins} / -${del} dòng) và máy bạn chưa có chỉnh sửa cục bộ. Xác nhận cập nhật tài liệu theo Server?`,
        okText: "Kéo từ Server",
        cancelText: "Để sau",
        onOk: async () => {
          const ok = await confirmPullFromServer(prepared.serverDoc);
          if (ok) {
            message.success("Đã kéo nội dung mới nhất từ Server!");
          }
        },
      });
      return;
    }
    if (prepared.status === "mergeable") {
      const ins = prepared.analysis?.insertions ?? 0;
      const del = prepared.analysis?.deletions ?? 0;
      Modal.confirm({
        title: "Tự động gộp thay đổi từ Server?",
        content: `Cả máy và Server đều có thay đổi ở các dòng/block khác nhau (+${ins} / -${del} dòng, 0 xung đột). Bạn có muốn tự động gộp ngay vào tài liệu hiện tại không?`,
        okText: "Tự động gộp",
        cancelText: "Để sau",
        onOk: async () => {
          const ok = await confirmAutoMergeFromServer(
            prepared.analysis?.autoMergedSnapshot,
            prepared.serverDoc
          );
          if (ok) {
            message.success("Đã gộp sạch thay đổi từ Server (0 xung đột)!");
          }
        },
      });
      return;
    }
    if (prepared.status === "conflict") {
      publishConflictForMergePage(prepared);
      handleOpenSyncMerge();
    }
  }, [
    checkBackendSyncStatus,
    confirmPullFromServer,
    confirmAutoMergeFromServer,
    publishConflictForMergePage,
    handleOpenSyncMerge,
  ]);

  // Apply merged result immediately if DocSyncMergePage resolves this doc in another tab
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onMerged = (event: Event) => {
      const detail = (event as CustomEvent<{ docId: number; doc: typeof doc }>).detail;
      if (!detail || detail.docId !== docId || !detail.doc) return;
      applyExternalSyncedDoc(detail.doc);
      notifyLocalPushed({
        title: detail.doc.title || "Untitled",
        content: detail.doc.content ?? null,
        status: detail.doc.status,
      });
    };
    window.addEventListener("tomo:doc-sync-merged", onMerged);
    return () => window.removeEventListener("tomo:doc-sync-merged", onMerged);
  }, [docId, applyExternalSyncedDoc, notifyLocalPushed]);

  const docForGitRef = useRef(doc);
  docForGitRef.current = doc;

  const checkCurrentFileStatus = useCallback(
    async (
      currentContent?: unknown,
      currentTitle?: string,
      options?: { fetchRemote?: boolean }
    ) => {
      if (!docId || !hasGit) return null;
      try {
        const curDoc = docForGitRef.current;
        const snap = getLatestSnapshot();
        let contentData = currentContent;
        if (contentData === undefined) {
          const rawContent = snap?.content ?? curDoc?.content ?? "[]";
          try {
            contentData = JSON.parse(rawContent || "[]");
          } catch {
            contentData = rawContent;
          }
        }
        const payload = {
          id: curDoc?.id ?? docId,
          title: currentTitle ?? snap?.title ?? curDoc?.title,
          slug: `doc-${docId}`,
          status: snap?.status ?? curDoc?.status,
          metadata: snap?.metadata ?? curDoc?.metadata,
          content: contentData,
        };
        const payloadStr = JSON.stringify(payload);
        const res = await checkFileStatus({
          file_path: gitFilePath,
          content: payloadStr,
          fetch_remote: Boolean(options?.fetchRemote),
        }).unwrap();

        setGitFileStatus(res.status);
        setHasGitChanges(Boolean(res.has_changes));
        setHasConflict(Boolean(res.has_conflict));
        setRemoteUpdated(Boolean(res.remote_updated));

        if (res.has_conflict || res.status === "conflict") {
          setConflictSnapshot({
            path: gitFilePath,
            isConflicted: true,
            baseContent: res.base_content,
            oursContent: res.ours_content || payloadStr,
            theirsContent: res.theirs_content,
          });
        } else {
          setConflictSnapshot(null);
        }
        return res;
      } catch (err) {
        console.warn("[DocEditor] checkFileStatus error:", err);
        return null;
      }
    },
    [docId, hasGit, gitFilePath, checkFileStatus, getLatestSnapshot]
  );

  const handleManualCheckGitStatus = useCallback(async () => {
    const res = await checkCurrentFileStatus(undefined, undefined, { fetchRemote: true });
    if (!res) {
      message.error("Không thể kiểm tra trạng thái Git");
      return;
    }
    if (res.has_conflict || res.status === "conflict") {
      message.warning("Phát hiện xung đột giữa bản trên máy và Git remote!");
      setShowConflictModal(true);
    } else if (res.remote_updated || res.status === "behind") {
      message.info("Có bản cập nhật mới trên Git remote — Nhấn nút Pull để tải về.");
    } else if (res.has_changes || res.status === "modified") {
      message.info("Tài liệu có thay đổi local chưa commit lên Git.");
    } else if (res.status === "untracked") {
      message.info("Tài liệu chưa được đẩy lên GitHub.");
    } else {
      message.success("Tài liệu đã đồng bộ hoàn toàn với Git!");
    }
  }, [checkCurrentFileStatus]);

  const handleBlocksChange = useCallback(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (blocks: any[], meta?: BlockNoteChangeMeta) => {
      baseHandleBlocksChange(blocks, meta);
    },
    [baseHandleBlocksChange]
  );

  const handleTitleChange = useCallback(
    (newTitle: string) => {
      baseHandleTitleChange(newTitle);
      if (panelMode && docId > 0) {
        updatePanelTitle(PANEL_TYPES.DOC_EDITOR, { id: docId }, newTitle || "Untitled");
      }
    },
    [baseHandleTitleChange, panelMode, docId, updatePanelTitle]
  );

  useEffect(() => {
    if (panelMode && docId > 0 && doc?.title !== undefined) {
      updatePanelTitle(PANEL_TYPES.DOC_EDITOR, { id: docId }, doc.title || "Untitled");
    }
  }, [panelMode, docId, doc?.title, updatePanelTitle]);

  // Check Git file status ONCE when entering docId (never on keystrokes or window focus)
  const gitCheckedDocIdRef = useRef<number | null>(null);
  useEffect(() => {
    if (!doc?.id || !hasGit) return;
    if (gitCheckedDocIdRef.current === doc.id) return;
    gitCheckedDocIdRef.current = doc.id;
    void checkCurrentFileStatus(undefined, undefined, { fetchRemote: true });
  }, [doc?.id, hasGit, checkCurrentFileStatus]);

  const applyGitContentToEditor = useCallback(
    async (rawContent: string | unknown, actionLabel: string) => {
      try {
        let parsed: any = rawContent;
        if (typeof rawContent === "string") {
          try {
            parsed = JSON.parse(rawContent);
          } catch {
            parsed = rawContent;
          }
        }

        let blocksToApply: any[] = [];
        let titleToApply = "";

        if (Array.isArray(parsed)) {
          blocksToApply = parsed;
        } else if (parsed && typeof parsed === "object") {
          if (parsed.title && typeof parsed.title === "string") {
            titleToApply = parsed.title;
          }
          if (Array.isArray(parsed.content)) {
            blocksToApply = parsed.content;
          } else if (typeof parsed.content === "string") {
            blocksToApply = parseInitialBlocks(parsed.content) as any[];
          }
        } else if (typeof rawContent === "string") {
          blocksToApply = parseInitialBlocks(rawContent) as any[];
        }

        if (blocksToApply.length > 0 && editorRef.current) {
          try {
            editorRef.current.replaceBlocks(editorRef.current.document, blocksToApply);
          } catch (e) {
            console.warn("[DocEditor] replaceBlocks failed:", e);
          }
          handleBlocksChange(blocksToApply);
        }

        if (titleToApply && titleToApply !== doc?.title) {
          handleTitleChange(titleToApply);
        }

        if (blocksToApply.length > 0 || titleToApply) {
          await triggerSave();
          message.success(`Đã ${actionLabel} từ Git`);
        } else {
          message.warning("Nội dung Git không chứa khối văn bản hợp lệ");
        }
      } catch (err) {
        console.error(`[DocEditor] Failed to apply ${actionLabel}:`, err);
        message.error(`Không thể xử lý nội dung để ${actionLabel}`);
      }
    },
    [doc?.title, handleBlocksChange, handleTitleChange, triggerSave]
  );

  const handlePullGit = async () => {
    try {
      const res = await pullRepo({}).unwrap();
      if (res.hasConflicts || res.has_conflict) {
        message.warning("Đã kéo từ Git nhưng có xung đột!");
        setShowConflictModal(true);
      } else {
        // Sync all pulled docs from backend DB into local SQLite
        if (isTauri()) {
          try {
            const pullRes = await dispatch(
              docsApi.endpoints.syncPullRemote.initiate(undefined, { forceRefetch: true })
            ).unwrap();
            if (pullRes?.items && Array.isArray(pullRes.items)) {
              for (const item of pullRes.items) {
                await cacheDoc(item, { force: true });
              }
            }
          } catch (e) {
            console.warn("[DocEditor] syncPullRemote after git pull failed:", e);
          }
        }
        message.success("Đã đồng bộ nội dung mới nhất từ Git!");
        try {
          const fileRes = await dispatch(
            githubApi.endpoints.getGitFile.initiate(gitFilePath, { forceRefetch: true })
          ).unwrap();
          if (fileRes?.content) {
            await applyGitContentToEditor(fileRes.content, "cập nhật nội dung mới nhất");
          }
        } catch (e) {
          console.warn("[DocEditor] Failed to reload editor blocks after pull:", e);
        }
        checkCurrentFileStatus();
      }
    } catch (err: unknown) {
      const errMsg = (err as { data?: { message?: string } })?.data?.message;
      message.error(errMsg ? `Pull từ Git thất bại: ${errMsg}` : "Pull từ Git thất bại");
    }
  };

  const handleSaveToGit = async () => {
    if (!doc) return;
    try {
      // Ensure latest editor blocks are flushed into useDocEditor snapshot before saving
      if (editorRef.current?.document) {
        baseHandleBlocksChange(editorRef.current.document);
      }
      await triggerSave();
      const snap = getLatestSnapshot();
      const latestTitle = snap?.title ?? doc.title;
      const latestStatus = snap?.status ?? doc.status;
      const latestMeta = snap?.metadata ?? doc.metadata;
      let contentData: unknown = editorRef.current?.document ?? snap?.content ?? doc.content;
      if (typeof contentData === "string") {
        try {
          contentData = JSON.parse(contentData || "[]");
        } catch {
          // keep as string
        }
      }
      const payload = {
        id: doc.id,
        backend_uuid: doc.backendUuid ?? undefined,
        title: latestTitle,
        slug: `doc-${doc.id}`,
        status: latestStatus,
        metadata: latestMeta,
        content: contentData,
        saved_at: new Date().toISOString(),
      };
      const commitMsg = isDocOnGit
        ? `Update ${latestTitle || `doc-${doc.id}`}`
        : `Add ${latestTitle || `doc-${doc.id}`} to Git workspace`;

      await saveGitFile({
        path: gitFilePath,
        content: payload,
        auto_commit: true,
        auto_push: true,
        message: commitMsg,
      }).unwrap();

      message.success(
        isDocOnGit
          ? `Đã lưu và commit lên GitHub: ${gitFilePath}`
          : `Đã lưu và đẩy lên GitHub: ${gitFilePath}`
      );
      checkCurrentFileStatus(contentData, latestTitle);
    } catch (err) {
      const errMsg = (err as { data?: { message?: string } })?.data?.message;
      message.error(errMsg ? `Failed to push to GitHub: ${errMsg}` : "Failed to push to GitHub");
    }
  };

  const handleSaveAndCommitShortcut = useCallback(async () => {
    if (hasConflict || gitFileStatus === "conflict") {
      message.warning("Phát hiện xung đột Git trên file này — Mở hộp thoại giải quyết.");
      setShowConflictModal(true);
      return;
    }
    // Prioritize saving local editor changes instead of overwriting them with a pull
    if (isDirty || hasGitChanges) {
      await handleSaveToGit();
      return;
    }
    if (remoteUpdated || gitFileStatus === "behind") {
      message.info("Nội dung trên Git đã được cập nhật — Đang kéo (pull) về...");
      await handlePullGit();
      return;
    }
    if (gitFileStatus === "clean") {
      message.info("Tài liệu đã được lưu và đồng bộ với Git (không có thay đổi mới).");
      return;
    }
    await handleSaveToGit();
  }, [hasConflict, gitFileStatus, remoteUpdated, hasGitChanges, isDirty, handleSaveToGit, handlePullGit]);

  const handleRestoreGitSnapshot = async (snapshotContent: string) => {
    await applyGitContentToEditor(snapshotContent, "khôi phục phiên bản");
  };

  const docMeta = useMemo(() => parseDocMetadata(doc?.metadata ?? null), [doc?.metadata]);
  // Freeze initialBlocks once per docId so typing/livePatch never changes the prop passed to memo(DocEditorBody)
  const initialBlocksRef = useRef<{ docId: number; blocks: unknown[]; ready: boolean }>({
    docId: -1,
    blocks: [],
    ready: false,
  });
  if (initialBlocksRef.current.docId !== docId) {
    initialBlocksRef.current = { docId, blocks: [], ready: false };
  }
  if (!initialBlocksRef.current.ready && doc?.content !== undefined) {
    initialBlocksRef.current = {
      docId,
      blocks: parseInitialBlocks(doc.content),
      ready: true,
    };
  }
  const initialBlocks = initialBlocksRef.current.blocks;

  const handleAskAI = useCallback(
    ({ blockId, language, code }: { blockId: string; language: string; code: string }) => {
      const curTitle = docForGitRef.current?.title || `Doc #${docId}`;
      useAgentStore.getState().requestAskAI({
        id: `askai-${blockId}`,
        prompt: `Review and explain or improve this ${language || "code"} block from "${curTitle}":\n\n\`\`\`${language || "text"}\n${code}\n\`\`\``,
        scenarioHint: "fullstack",
        sourceView: "doc",
        autoSubmit: false,
        contextItems: [
          {
            id: `doc-block-${docId}-${blockId}`,
            kind: "doc",
            title: `${curTitle} (${language || "code"})`,
            excerpt: code.slice(0, 280),
            language,
            sourceId: docId,
          },
        ],
      });
    },
    [docId]
  );

  function handleSettingsChange(next: EditorSettings) {
    setEditorSettings(next);
  }

  useEffect(() => {
    dispatch(setCurrentDocId(docId));
    return () => { dispatch(setCurrentDocId(null)); };
  }, [docId, dispatch]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === "s" || e.key === "S")) {
        e.preventDefault();
        handleSaveAndCommitShortcut();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && (e.key === "s" || e.key === "S")) {
        e.preventDefault();
        triggerSave();
        return;
      }
      const editorArea = editorAreaRef.current;
      const isEditorFocused = !editorArea || editorArea.contains(document.activeElement);
      if (!isEditorFocused) return;
      if ((e.ctrlKey || e.metaKey) && e.key === "f") {
        e.preventDefault();
        findReplaceRef.current.open("find");
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "h") {
        e.preventDefault();
        findReplaceRef.current.open("replace");
        return;
      }
      if (e.key === "Escape" && findReplaceRef.current.isOpen) {
        findReplaceRef.current.close();
        editor?.focus?.();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [triggerSave, handleSaveAndCommitShortcut, editor]);

  function handleBack() {
    if (panelMode) {
      openPanel(PANEL_TYPES.DOCS_LIST, {}, { title: "Docs", singleton: true });
    } else {
      navigate("/docs");
    }
  }

  function handleUndo() {
    if (!editor) return;
    editor.undo();
    editor.focus?.();
  }

  function handleRedo() {
    if (!editor) return;
    editor.redo();
    editor.focus?.();
  }

  useEffect(() => {
    if (!editor) {
      setCanUndo(false);
      setCanRedo(false);
      return;
    }
    const tt = editor._tiptapEditor;
    if (!tt) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const readHistory = (state: any) => {
      for (const plugin of state.plugins) {
        const ps = plugin.getState?.(state);
        if (ps && typeof ps === "object" && "done" in ps && "undone" in ps) return ps;
      }
      return null;
    };
    const update = () => {
      const hs = readHistory(tt.state);
      setCanUndo(!!hs && hs.done?.eventCount > 0);
      setCanRedo(!!hs && hs.undone?.eventCount > 0);
    };
    update();
    tt.on("transaction", update);
    return () => { tt.off("transaction", update); };
  }, [editor]);

  async function handleDelete(scope: DeleteScope = "server") {
    await deleteDoc({ id: docId, scope });
    if (panelMode) {
      closePanel(PANEL_TYPES.DOC_EDITOR, { id: docId });
    } else {
      navigate("/docs");
    }
  }

  const [restoreDocsFromServer, { isLoading: isRestoringFromServer }] = useRestoreDocsFromServerMutation();

  async function handleRestoreFromServer() {
    try {
      const res = await restoreDocsFromServer({ ids: [docId] }).unwrap();
      if (res.restored.length > 0) {
        applyExternalSyncedDoc(res.restored[0]);
        message.success("Đã khôi phục tài liệu từ Server!");
      } else {
        message.warning("Không tìm thấy bản lưu của tài liệu này trên Server.");
      }
    } catch (err: any) {
      message.error(err?.data?.message || "Khôi phục từ Server thất bại");
    }
  }

  const highlightTimerRef = useRef<number | null>(null);

  const navigateToDocDeeplinkTarget = useCallback(
    (target: AgentDeeplinkTarget) => {
      const ed = editorRef.current;
      if (!ed) return;
      const blocks = ed.document ?? [];
      if (!Array.isArray(blocks) || blocks.length === 0) return;

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let matchedBlock: any = null;
      let codeLineOffset: number | undefined;

      if (target.blockId) {
        const bid = target.blockId.trim();
        matchedBlock =
          findBlockRecursive(blocks, (b) => b.id === bid) ??
          findBlockRecursive(blocks, (b) => typeof b.id === "string" && b.id.startsWith(bid));
        if (matchedBlock && matchedBlock.type === "codeBlock" && target.startLine != null) {
          codeLineOffset = Math.max(0, target.startLine - 1);
        }
      }

      if (!matchedBlock && target.heading) {
        const needle = target.heading.trim().toLowerCase();
        if (needle) {
          matchedBlock =
            findBlockRecursive(
              blocks,
              (b) => b.type === "heading" && extractBlockPlainText(b).toLowerCase().includes(needle)
            ) ??
            findBlockRecursive(blocks, (b) => extractBlockPlainText(b).toLowerCase().includes(needle));
        }
      }

      if (!matchedBlock && target.startLine != null) {
        const lineHit = findLineTargetInDocument(blocks, target.startLine);
        if (lineHit) {
          matchedBlock = lineHit.block;
          codeLineOffset = lineHit.codeLineOffset;
        }
      }

      if (!matchedBlock && target.searchText) {
        const needle = target.searchText.trim().toLowerCase();
        if (needle) {
          matchedBlock = findBlockRecursive(blocks, (b) =>
            extractBlockPlainText(b).toLowerCase().includes(needle)
          );
        }
      }

      if (!matchedBlock) return;

      try {
        ed.setTextCursorPosition(matchedBlock, "start");
        ed.focus();
      } catch {
        // ignore cursor placement errors
      }

      // If jumping to a specific line inside a code block or searchText, position ProseMirror selection
      const tt = ed._tiptapEditor;
      if (tt && (codeLineOffset !== undefined || target.searchText)) {
        try {
          const textToFind =
            codeLineOffset !== undefined && matchedBlock.type === "codeBlock"
              ? extractBlockPlainText(matchedBlock).split(/\r?\n/)[codeLineOffset]?.trim()
              : target.searchText?.trim();
          if (textToFind) {
            let foundPos: { from: number; to: number } | null = null;
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            tt.state.doc.descendants((node: any, pos: number) => {
              if (foundPos || !node.isText || !node.text) return;
              const idx = (node.text as string).toLowerCase().indexOf(textToFind.toLowerCase());
              if (idx !== -1) {
                foundPos = { from: pos + idx, to: pos + idx + textToFind.length };
              }
            });
            if (foundPos) {
              tt.chain().setTextSelection(foundPos).run();
            }
          }
        } catch {
          // ignore selection errors
        }
      }

      requestAnimationFrame(() => {
        const scope = editorAreaRef.current ?? document;
        const el = scope.querySelector(`[data-id="${matchedBlock.id}"]`) as HTMLElement | null;
        if (!el) return;
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        el.classList.remove("doc-deeplink-highlight");
        // Force reflow so animation restarts on repeated clicks
        void el.offsetWidth;
        el.classList.add("doc-deeplink-highlight");
        if (highlightTimerRef.current !== null) {
          window.clearTimeout(highlightTimerRef.current);
        }
        highlightTimerRef.current = window.setTimeout(() => {
          el.classList.remove("doc-deeplink-highlight");
          highlightTimerRef.current = null;
        }, 2300);
      });
    },
    []
  );

  useEffect(() => {
    if (effectivelyLoading || !editor || !docId) return;

    const pending = consumePendingDeeplink("doc", docId, [doc?.backendUuid, doc?.slug]);
    if (pending) {
      const t = window.setTimeout(() => navigateToDocDeeplinkTarget(pending), 120);
      return () => window.clearTimeout(t);
    }
  }, [effectivelyLoading, editor, docId, doc?.backendUuid, doc?.slug, navigateToDocDeeplinkTarget]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onDeeplink = (event: Event) => {
      const target = (event as CustomEvent<AgentDeeplinkTarget>).detail;
      if (!target || target.kind !== "doc") return;
      const matchesDoc =
        target.resolvedId === docId ||
        target.rawRef === String(docId) ||
        target.rawRef === `doc-${docId}` ||
        (doc?.backendUuid && target.rawRef === doc.backendUuid) ||
        (doc?.slug && target.rawRef === doc.slug);
      if (!matchesDoc) return;

      consumePendingDeeplink("doc", docId, [doc?.backendUuid, doc?.slug]);
      window.setTimeout(() => navigateToDocDeeplinkTarget(target), 60);
    };
    window.addEventListener(AGENT_DEEPLINK_NAVIGATE_EVENT, onDeeplink);
    return () => {
      window.removeEventListener(AGENT_DEEPLINK_NAVIGATE_EVENT, onDeeplink);
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, [docId, doc?.backendUuid, doc?.slug, navigateToDocDeeplinkTarget]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onBackendSynced = (event: Event) => {
      const detail = (event as CustomEvent<AgentBackendSyncedDetail>).detail;
      if (!detail || !Array.isArray(detail.restoredDocs) || detail.restoredDocs.length === 0) {
        return;
      }
      const matched = detail.restoredDocs.find(
        (r) =>
          r.id === docId ||
          (doc?.backendUuid && r.backendUuid === doc.backendUuid) ||
          (doc?.slug && r.slug === doc.slug)
      );
      if (!matched) return;

      if ((detail.reloadOpenEditor || !collaboration) && matched.content) {
        applyExternalSyncedDoc(matched);
      }
    };

    window.addEventListener(AGENT_BACKEND_SYNCED_EVENT, onBackendSynced);
    return () => {
      window.removeEventListener(AGENT_BACKEND_SYNCED_EVENT, onBackendSynced);
    };
  }, [docId, doc?.backendUuid, doc?.slug, collaboration, applyExternalSyncedDoc]);

  function handleCopyLink() {
    navigator.clipboard.writeText(window.location.href);
  }

  function handleOpenInNewTab() {
    window.open(window.location.href, "_blank");
  }

  function handleViewInfo() {
    setIsRightPanelOpen(true);
    setRightPanelTab("properties");
  }

  function handleViewTableOfContents() {
    setIsRightPanelOpen(true);
    setRightPanelTab("toc");
  }

  function handleViewHistoryVersion() {
    setIsRevisionPanelOpen(true);
  }

  function handleOpenInPopup() {
    openDocPopup(docId, doc?.title ?? undefined);
  }

  function handleOpenInSplitView() {
    message.info("Split view coming soon");
  }

  async function handleDuplicate() {
    if (!doc) return;
    const result = await createDoc({
      title: doc.title ? `${doc.title} (copy)` : "Untitled (copy)",
      content: doc.content,
      metadata: doc.metadata,
      lastSync: null,
      status: 0,
    });
    if ("data" in result && result.data?.id) {
      if (panelMode) {
        openPanel(PANEL_TYPES.DOC_EDITOR, { id: result.data.id }, { title: result.data.title || "Untitled", singleton: true });
      } else {
        navigate(`/docs/${result.data.id}`);
      }
    }
  }

  const applyImportToCurrentDoc = useCallback(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    async (blocks: any[], newTitle?: string, newMeta?: any) => {
      if (!editor) throw new Error("Editor not ready");
      editor.replaceBlocks(editor.document, blocks.length > 0 ? blocks : [{ type: "paragraph" }]);
      if (newTitle) {
        handleTitleChange(newTitle);
      }
      if (newMeta !== undefined && newMeta !== null) {
        handleMetadataChange(newMeta);
      }
      await triggerSave();
    },
    [editor, handleTitleChange, handleMetadataChange, triggerSave]
  );

  const handleImport = useCallback(
    async (format: ImportFormat, file: File) => {
      try {
        if (format === "markdown") {
          const text = await file.text();
          const { blocknoteMarkdownToBlocks } = await import("./importHelpers");
          const blocks = await blocknoteMarkdownToBlocks(text, editor);
          const newTitle = file.name.replace(/\.md$/, "");
          await runWithSaveStatus(async () => {
            await applyImportToCurrentDoc(blocks, newTitle);
          });
          message.success("Imported Markdown into current document");
          return;
        }

        if (format === "html") {
          const text = await file.text();
          const { blocknoteHTMLToBlocks } = await import("./importHelpers");
          const blocks = await blocknoteHTMLToBlocks(text, editor);
          const newTitle = file.name.replace(/\.html?$/, "");
          await runWithSaveStatus(async () => {
            await applyImportToCurrentDoc(blocks, newTitle);
          });
          message.success("Imported HTML into current document");
          return;
        }

        if (format === "markdown-zip") {
          const { importMarkdownZip } = await import("@/presentation/features/docs/importers/markdownZipImporter");
          const docs = await importMarkdownZip(file);
          if (docs.length === 0) {
            message.warning("No documents found in zip");
            return;
          }
          await runWithSaveStatus(async () => {
            await applyImportToCurrentDoc(docs[0].blocks, docs[0].title);
            for (let i = 1; i < docs.length; i++) {
              await createDoc({
                title: docs[i].title,
                content: JSON.stringify(docs[i].blocks),
                metadata: null,
                lastSync: null,
                status: 1,
              });
            }
          });
          if (docs.length > 1) {
            message.success(`Overwrote current document and created ${docs.length - 1} extra document(s)`);
          } else {
            message.success("Imported zip into current document");
          }
          return;
        }

        if (format === "notion") {
          const { importNotionZip } = await import("@/presentation/features/docs/importers/notionZipImporter");
          const docs = await importNotionZip(file);
          if (docs.length === 0) {
            message.warning("No Notion pages found in zip");
            return;
          }
          await runWithSaveStatus(async () => {
            await applyImportToCurrentDoc(docs[0].blocks, docs[0].title);
            for (let i = 1; i < docs.length; i++) {
              await createDoc({
                title: docs[i].title,
                content: JSON.stringify(docs[i].blocks),
                metadata: null,
                lastSync: null,
                status: 1,
              });
            }
          });
          if (docs.length > 1) {
            message.success(`Overwrote current document and created ${docs.length - 1} extra Notion page(s)`);
          } else {
            message.success("Imported Notion page into current document");
          }
          return;
        }

        if (format === "snapshot") {
          const text = await file.text();
          const parsed = JSON.parse(text);
          const newTitle = parsed.title || file.name.replace(/\.json$/, "");
          const blocks = typeof parsed.content === "string" ? JSON.parse(parsed.content) : (parsed.content ?? []);
          const meta = typeof parsed.metadata === "string" ? JSON.parse(parsed.metadata) : parsed.metadata;
          await runWithSaveStatus(async () => {
            await applyImportToCurrentDoc(blocks, newTitle, meta);
          });
          message.success("Imported snapshot into current document");
          return;
        }
      } catch (err) {
        console.error("[Import] failed:", format, err);
        message.error(`Import failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [editor, applyImportToCurrentDoc, runWithSaveStatus, createDoc]
  );

  const handleImportText = useCallback(
    async (format: ImportTextFormat, text: string) => {
      try {
        if (format === "markdown") {
          const { blocknoteMarkdownToBlocks } = await import("./importHelpers");
          const blocks = await blocknoteMarkdownToBlocks(text, editor);
          await runWithSaveStatus(async () => {
            await applyImportToCurrentDoc(blocks);
          });
          message.success("Imported Markdown into current document");
          return;
        }

        if (format === "html") {
          const { blocknoteHTMLToBlocks } = await import("./importHelpers");
          const blocks = await blocknoteHTMLToBlocks(text, editor);
          await runWithSaveStatus(async () => {
            await applyImportToCurrentDoc(blocks);
          });
          message.success("Imported HTML into current document");
          return;
        }

        if (format === "snapshot") {
          const parsed = JSON.parse(text);
          const newTitle = parsed.title;
          const blocks = typeof parsed.content === "string" ? JSON.parse(parsed.content) : (parsed.content ?? []);
          const meta = typeof parsed.metadata === "string" ? JSON.parse(parsed.metadata) : parsed.metadata;
          await runWithSaveStatus(async () => {
            await applyImportToCurrentDoc(blocks, newTitle, meta);
          });
          message.success("Imported snapshot into current document");
          return;
        }
      } catch (err) {
        console.error("[Import text] failed:", format, err);
        message.error(`Import failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [editor, applyImportToCurrentDoc, runWithSaveStatus]
  );

  const editorContent = (
    <div className="doc-editor-wrapper" style={panelMode ? { height: "100%", display: "flex", flexDirection: "column" } : undefined}>
      {doc && (
        <DocEditorToolbar
          title={doc.title}
          starred={docMeta.starred}
          isRightPanelOpen={isRightPanelOpen}
          settings={editorSettings}
          saveStatus={saveStatus}
          persistenceState={persistenceState}
          justSaved={justSaved}
          saveError={lastError}
          lastSavedLocalAt={lastSavedLocalAt}
          lastSyncedRemoteAt={lastSyncedRemoteAt}
          isDraft={isDraft}
          isDirty={isDirty}
          isSyncedToServer={isSyncedToServer}
          collaborators={collaboration?.collaborators}
          isCollabConnected={collaboration?.isConnected}
          onBack={handleBack}
          onUndo={handleUndo}
          onRedo={handleRedo}
          canUndo={canUndo}
          canRedo={canRedo}
          undoTooltip="Undo (Ctrl+Z)"
          redoTooltip="Redo (Ctrl+Shift+Z)"
          onManualSave={triggerSave}
          onRetry={triggerSave}
          onTitleChange={handleTitleChange}
          onStarToggle={() => handleMetadataChange({ ...docMeta, starred: !docMeta.starred })}
          onInfoToggle={() => setIsRightPanelOpen((p) => !p)}
          onDelete={handleDelete}
          onCopyLink={handleCopyLink}
          onSettingsChange={handleSettingsChange}
          onOpenInNewTab={handleOpenInNewTab}
          onOpenInPopup={handleOpenInPopup}
          onOpenInSplitView={handleOpenInSplitView}
          onViewInfo={handleViewInfo}
          onViewTableOfContents={handleViewTableOfContents}
          onViewHistoryVersion={handleViewHistoryVersion}
          onViewGitHistory={() => setIsGitHistoryOpen(true)}
          onSaveToGit={handleSaveToGit}
          isOnGit={isDocOnGit}
          isSavingGit={isSavingGit || isCheckingGit || isPullingGit}
          gitFileStatus={gitFileStatus}
          hasGitChanges={hasGitChanges}
          hasConflict={hasConflict}
          remoteUpdated={remoteUpdated}
          onPull={handlePullGit}
          onResolveConflict={() => setShowConflictModal(true)}
          onCheckGitStatus={hasGit ? handleManualCheckGitStatus : undefined}
          isCheckingGit={isCheckingGit}
          onDuplicate={handleDuplicate}
          onImport={() => setImportModalOpen(true)}
          onExport={() => setExportModalOpen(true)}
          onRestoreFromServer={handleRestoreFromServer}
          isRestoringFromServer={isRestoringFromServer}
          backendSyncStatus={backendSyncStatus}
          backendConflictCount={syncAnalysis?.conflictCount ?? 0}
          backendDiffInsertions={syncAnalysis?.insertions ?? 0}
          backendDiffDeletions={syncAnalysis?.deletions ?? 0}
          isCheckingBackendSync={isCheckingBackendSync}
          isApplyingBackendSync={isApplyingBackendSync}
          onBackendSyncClick={handleBackendSyncClick}
          onCheckBackendSyncStatus={handleCheckBackendSyncStatus}
          isSttOpen={isSttOpen}
          isSttRecording={isSttRecording}
          onToggleStt={() => setIsSttOpen((v) => !v)}
        />
      )}

      <div className="doc-editor-content">
        {pageLoading ? (
          <Loading label="Đang tải tài liệu…" />
        ) : (
          <>
            <div className="doc-editor-editor-area" ref={editorAreaRef} style={{ position: "relative" }}>
              <DocSttWidget
                docId={docId}
                editor={editor}
                open={isSttOpen}
                onClose={() => setIsSttOpen(false)}
              />
              {findReplace.isOpen && (
                <FindReplaceBar
                  mode={findReplace.mode}
                  onModeChange={(m) => findReplace.open(m)}
                  searchText={findReplace.searchText}
                  replaceText={findReplace.replaceText}
                  isCaseSensitive={findReplace.isCaseSensitive}
                  isRegex={findReplace.isRegex}
                  regexError={findReplace.regexError}
                  matchCount={findReplace.matches.length}
                  currentIndex={findReplace.currentIndex}
                  onSearchChange={findReplace.setSearchText}
                  onReplaceChange={findReplace.setReplaceText}
                  onCaseSensitiveToggle={() => findReplace.setIsCaseSensitive(!findReplace.isCaseSensitive)}
                  onRegexToggle={() => findReplace.setIsRegex(!findReplace.isRegex)}
                  onPrev={findReplace.goToPrev}
                  onNext={findReplace.goToNext}
                  onReplaceCurrent={findReplace.replaceCurrent}
                  onReplaceAll={findReplace.replaceAll}
                  onClose={findReplace.close}
                />
              )}
              <DocEditorBody
                key={`${docId}-${collaboration ? "collab" : "solo"}`}
                docId={docId}
                initialBlocks={initialBlocks as any}
                onBlocksChange={handleBlocksChange}
                onEditorReady={handleEditorReady}
                onAskAI={handleAskAI}
                collaboration={collaboration}
              />
            </div>

            {isRightPanelOpen && doc && (
              <DocRightPanel
                doc={doc}
                editor={editor}
                onMetadataChange={handleMetadataChange}
                activeTab={rightPanelTab}
                settings={editorSettings}
                onSettingsChange={handleSettingsChange}
              />
            )}
          </>
        )}
      </div>
    </div>
  );

  const modals = (
    <>
      <DocRevisionPanel
        docId={docId}
        open={isRevisionPanelOpen}
        onClose={() => setIsRevisionPanelOpen(false)}
        onRestored={triggerSave}
      />
      <ImportModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        onImport={handleImport}
        onImportText={handleImportText}
      />
      <ExportModal
        open={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        doc={doc ?? null}
        editor={editor}
        getCaptureElement={() => editorAreaRef.current}
      />
      <DocGitHistoryDrawer
        filePath={gitFilePath}
        open={isGitHistoryOpen}
        onClose={() => setIsGitHistoryOpen(false)}
        onRestoreSnapshot={handleRestoreGitSnapshot}
      />
      {showConflictModal && (
        <GitConflictModal
          initialConflict={conflictSnapshot}
          onResolved={async (result: GitConflictResolvedResult) => {
            if (result.filePath !== gitFilePath) return;
            if (result.resolvedContent) {
              await applyGitContentToEditor(result.resolvedContent, "áp dụng bản gộp xung đột");
            } else if (result.strategy === "theirs") {
              try {
                const fileRes = await dispatch(
                  githubApi.endpoints.getGitFile.initiate(gitFilePath, { forceRefetch: true })
                ).unwrap();
                if (fileRes?.content) {
                  await applyGitContentToEditor(fileRes.content, "lấy bản Remote từ Git");
                }
              } catch (e) {
                console.warn("[DocEditor] Failed to load theirs after conflict resolution:", e);
              }
            }
            setConflictSnapshot(null);
            await checkCurrentFileStatus(undefined, undefined, { fetchRemote: false });
          }}
          onClose={() => {
            setShowConflictModal(false);
            void checkCurrentFileStatus(undefined, undefined, { fetchRemote: false });
          }}
        />
      )}
    </>
  );

  if (panelMode) {
    return (
      <>
        {editorContent}
        {modals}
      </>
    );
  }

  return (
    <div className={`dashboard-layout theme-${theme}`}>
      <AppBar variant="dashboard" />
      <div className="dashboard-body">
        <Sidebar />
        {editorContent}
      </div>
      {modals}
    </div>
  );
}
