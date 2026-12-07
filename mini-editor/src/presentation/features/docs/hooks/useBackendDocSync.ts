import { useCallback, useEffect, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import {
  docsApi,
  useLazyFetchRemoteDocQuery,
  useUpdateDocMutation,
} from "@/infrastructure/api/docsApi";
import {
  clearBackendUuid,
  getDocSyncSnapshot,
  saveDocLocally,
} from "@/infrastructure/tauri/docCacheService";
import { clearQueueForEntity } from "@/infrastructure/tauri/outboxService";
import { isTauri } from "@/infrastructure/tauri/sqliteDb";
import { selectIsOnline } from "@/presentation/store/appSlice";
import { clearDocSyncConflict, setDocSyncConflict } from "@/presentation/store/docsSlice";
import type { AppDispatch } from "@/presentation/store";
import type {
  DocBackendSyncStatus,
  DocBaseSnapshot,
  DocDto,
  DocRemoteDiff,
} from "@/core/interfaces/docs";
import { computeDocRemoteHashSync, normalizeDocStatusValue } from "@/core/utils/contentHash";
import {
  analyzeBackendDocSync,
  type BackendDocSyncAnalysis,
} from "../utils/docSyncMergeEngine";
import type { DocEditableSnapshot } from "./useDocEditor";
import { extractBlocksPlainText } from "../utils/plainTextExtractor";
import { parseDocContentBlocks } from "../utils/docSyncMergeEngine";

export interface UseBackendDocSyncOptions {
  docId: number;
  doc: DocDto | null;
  editorRemoteHash: string | null;
  getLatestSnapshot: () => DocEditableSnapshot | null;
  applyExternalSyncedDoc: (syncedDoc: DocDto) => void;
}

export interface PreparedBackendSyncAction {
  status: DocBackendSyncStatus;
  analysis: BackendDocSyncAnalysis | null;
  serverDoc: DocDto | null;
  baseSnapshot: DocBaseSnapshot | null;
  notFound?: boolean;
  error?: string;
}

function toBaseSnapshot(d: {
  title?: string | null;
  content?: string | null;
  status?: number | string | null;
}): DocBaseSnapshot {
  return {
    title: d.title || "Untitled",
    content: d.content ?? null,
    status: normalizeDocStatusValue(d.status),
  };
}

/**
 * Git-inspired backend sync hook for a single open document:
 * - Checks backend ONCE when entering `docId` (read-only; never mutates SQLite or editor).
 * - While editing, NEVER fetches backend on keystrokes; only re-evaluates status in memory
 *   against the cached server doc & base snapshot so the status badge stays accurate.
 * - Mutates local content ONLY when the user explicitly confirms pulling or auto-merging.
 * - Opens Merge UI ONLY when true line/block conflicts exist (conflictCount > 0).
 */
export function useBackendDocSync({
  docId,
  doc,
  editorRemoteHash,
  getLatestSnapshot,
  applyExternalSyncedDoc,
}: UseBackendDocSyncOptions) {
  const dispatch = useDispatch<AppDispatch>();
  const isOnline = useSelector(selectIsOnline);
  const [fetchRemoteDoc] = useLazyFetchRemoteDocQuery();
  const [updateDoc] = useUpdateDocMutation();

  const [backendSyncStatus, setBackendSyncStatus] = useState<DocBackendSyncStatus>("idle");
  const [isCheckingBackendSync, setIsCheckingBackendSync] = useState(false);
  const [isApplyingBackendSync, setIsApplyingBackendSync] = useState(false);
  const [syncAnalysis, setSyncAnalysis] = useState<BackendDocSyncAnalysis | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState<string | null>(null);

  // Refs to avoid re-triggering effects on every keystroke
  const docRef = useRef(doc);
  docRef.current = doc;
  const getLatestSnapshotRef = useRef(getLatestSnapshot);
  getLatestSnapshotRef.current = getLatestSnapshot;
  const applyExternalSyncedDocRef = useRef(applyExternalSyncedDoc);
  applyExternalSyncedDocRef.current = applyExternalSyncedDoc;
  const activeDocIdRef = useRef(docId);
  activeDocIdRef.current = docId;

  const checkedDocIdRef = useRef<number | null>(null);
  const lastServerDocRef = useRef<DocDto | null>(null);
  const baseSnapshotRef = useRef<DocBaseSnapshot | null>(null);
  const syncedHashRef = useRef<string | null>(null);
  const checkInFlightRef = useRef<Promise<PreparedBackendSyncAction> | null>(null);

  // Reset state when switching docId
  useEffect(() => {
    checkedDocIdRef.current = null;
    lastServerDocRef.current = null;
    baseSnapshotRef.current = null;
    syncedHashRef.current = null;
    checkInFlightRef.current = null;
    setBackendSyncStatus("idle");
    setIsCheckingBackendSync(false);
    setIsApplyingBackendSync(false);
    setSyncAnalysis(null);
    setLastCheckedAt(null);
  }, [docId]);

  const computeCurrentLocalSnapshot = useCallback((): DocBaseSnapshot | null => {
    const live = getLatestSnapshotRef.current();
    if (live) return toBaseSnapshot(live);
    if (docRef.current) return toBaseSnapshot(docRef.current);
    return null;
  }, []);

  /**
   * Read-only remote status check. Fetches server doc once and runs 3-way line/block analysis.
   * NEVER writes to SQLite and NEVER modifies editor blocks.
   */
  const checkBackendSyncStatus = useCallback(async (): Promise<PreparedBackendSyncAction> => {
    const targetId = activeDocIdRef.current;
    if (!Number.isFinite(targetId) || targetId <= 0) {
      return { status: "idle", analysis: null, serverDoc: null, baseSnapshot: null };
    }

    if (checkInFlightRef.current) {
      return checkInFlightRef.current;
    }

    const run = async (): Promise<PreparedBackendSyncAction> => {
      setIsCheckingBackendSync(true);
      setBackendSyncStatus((prev) => (prev === "idle" ? "checking" : prev));
      try {
        const localSnap = isTauri() ? await getDocSyncSnapshot(targetId) : null;
        if (activeDocIdRef.current !== targetId) {
          return { status: "idle", analysis: null, serverDoc: null, baseSnapshot: null };
        }

        const remoteId =
          localSnap?.backendUuid ||
          docRef.current?.backendUuid ||
          localSnap?.doc.slug ||
          docRef.current?.slug ||
          null;

        if (!remoteId) {
          setBackendSyncStatus("local-only");
          setSyncAnalysis(null);
          return { status: "local-only", analysis: null, serverDoc: null, baseSnapshot: null };
        }

        const res = await fetchRemoteDoc({ remoteId }, false).unwrap();
        if (activeDocIdRef.current !== targetId) {
          return { status: "idle", analysis: null, serverDoc: null, baseSnapshot: null };
        }

        if (res.notFound) {
          if (isTauri() && localSnap?.backendUuid) {
            await clearBackendUuid(targetId);
          }
          lastServerDocRef.current = null;
          baseSnapshotRef.current = null;
          syncedHashRef.current = null;
          setBackendSyncStatus("local-only");
          setSyncAnalysis(null);
          setLastCheckedAt(new Date().toISOString());
          return {
            status: "local-only",
            analysis: null,
            serverDoc: null,
            baseSnapshot: null,
            notFound: true,
          };
        }

        if (!res.doc) {
          setBackendSyncStatus("local-only");
          setSyncAnalysis(null);
          return { status: "local-only", analysis: null, serverDoc: null, baseSnapshot: null };
        }

        const serverDoc = res.doc;
        lastServerDocRef.current = serverDoc;

        const baseSnap = localSnap?.syncedSnapshot ?? null;
        const syncedHash = localSnap?.syncedHash ?? null;
        baseSnapshotRef.current = baseSnap;
        syncedHashRef.current = syncedHash;

        const liveLocal =
          computeCurrentLocalSnapshot() ??
          (localSnap ? toBaseSnapshot(localSnap.doc) : toBaseSnapshot(serverDoc));
        const serverSnap = toBaseSnapshot(serverDoc);

        const analysis = analyzeBackendDocSync({
          base: baseSnap,
          local: liveLocal,
          server: serverSnap,
          syncedHash,
        });

        setSyncAnalysis(analysis);
        setBackendSyncStatus(analysis.status);
        setLastCheckedAt(new Date().toISOString());

        if (analysis.status === "synced" || analysis.status === "ahead") {
          dispatch(clearDocSyncConflict(targetId));
        }

        return {
          status: analysis.status,
          analysis,
          serverDoc,
          baseSnapshot: baseSnap,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (activeDocIdRef.current === targetId) {
          setBackendSyncStatus((prev) => (prev === "checking" ? "idle" : prev));
        }
        return {
          status: "idle",
          analysis: null,
          serverDoc: null,
          baseSnapshot: null,
          error: msg,
        };
      } finally {
        if (activeDocIdRef.current === targetId) {
          setIsCheckingBackendSync(false);
        }
      }
    };

    const p = run().finally(() => {
      checkInFlightRef.current = null;
    });
    checkInFlightRef.current = p;
    return p;
  }, [fetchRemoteDoc, computeCurrentLocalSnapshot, dispatch]);

  // Run ONCE when entering a doc (when online & doc has backend identity)
  const docBackendUuid = doc?.backendUuid ?? null;
  useEffect(() => {
    if (!Number.isFinite(docId) || docId <= 0) return;
    if (!doc) return;
    if (checkedDocIdRef.current === docId) return;

    if (!docBackendUuid) {
      checkedDocIdRef.current = docId;
      setBackendSyncStatus("local-only");
      return;
    }
    if (!isOnline) {
      return;
    }

    checkedDocIdRef.current = docId;
    void checkBackendSyncStatus();
  }, [docId, Boolean(doc), docBackendUuid, isOnline, checkBackendSyncStatus]);

  // Passive in-memory status re-evaluation when user edits locally (ZERO network requests!)
  useEffect(() => {
    if (!editorRemoteHash) return;
    const serverDoc = lastServerDocRef.current;
    if (!serverDoc) return;
    const liveLocal = computeCurrentLocalSnapshot();
    if (!liveLocal) return;

    const analysis = analyzeBackendDocSync({
      base: baseSnapshotRef.current,
      local: liveLocal,
      server: toBaseSnapshot(serverDoc),
      syncedHash: syncedHashRef.current,
    });
    setSyncAnalysis(analysis);
    setBackendSyncStatus(analysis.status);
  }, [editorRemoteHash, computeCurrentLocalSnapshot]);

  /**
   * Called after user explicitly confirms fast-forward pull ("behind" -> overwrite local with server).
   */
  const confirmPullFromServer = useCallback(
    async (explicitServerDoc?: DocDto | null): Promise<boolean> => {
      const targetId = activeDocIdRef.current;
      const serverDoc = explicitServerDoc ?? lastServerDocRef.current;
      if (!serverDoc || !Number.isFinite(targetId) || targetId <= 0) return false;

      setIsApplyingBackendSync(true);
      try {
        const serverSnap = toBaseSnapshot(serverDoc);
        const serverRemoteHash = computeDocRemoteHashSync(serverSnap);
        const plainText =
          serverDoc.plainText ??
          extractBlocksPlainText(parseDocContentBlocks(serverDoc.content));

        if (isTauri()) {
          await saveDocLocally(
            targetId,
            {
              title: serverSnap.title,
              content: serverSnap.content,
              plainText,
              status: serverSnap.status,
              backendUuid: serverDoc.backendUuid ?? docRef.current?.backendUuid ?? null,
              slug: serverDoc.slug ?? docRef.current?.slug ?? null,
            },
            {
              markRemoteSynced: true,
              isDirty: false,
              confirmedRemoteHash: serverRemoteHash,
              confirmedSyncedSnapshot: serverSnap,
              updatedAt: serverDoc.updatedAt ?? serverDoc.lastSync ?? undefined,
              lastSynced: serverDoc.lastSync ?? new Date().toISOString(),
            }
          );
          await clearQueueForEntity("doc", `doc-${targetId}`);
        }

        const freshSnap = isTauri() ? await getDocSyncSnapshot(targetId) : null;
        const appliedDoc: DocDto = {
          ...(freshSnap?.doc ?? serverDoc),
          id: targetId,
          remoteStatus: "online",
          remoteDiff: null,
        };

        dispatch(docsApi.util.upsertQueryData("getDocById", targetId, appliedDoc));
        dispatch(clearDocSyncConflict(targetId));

        lastServerDocRef.current = appliedDoc;
        baseSnapshotRef.current = serverSnap;
        syncedHashRef.current = serverRemoteHash;

        applyExternalSyncedDocRef.current(appliedDoc);
        setSyncAnalysis(null);
        setBackendSyncStatus("synced");
        return true;
      } finally {
        if (activeDocIdRef.current === targetId) {
          setIsApplyingBackendSync(false);
        }
      }
    },
    [dispatch]
  );

  /**
   * Called after user explicitly confirms clean 3-way auto-merge ("mergeable", 0 line conflicts).
   */
  const confirmAutoMergeFromServer = useCallback(
    async (
      explicitMerged?: DocBaseSnapshot | null,
      explicitServerDoc?: DocDto | null
    ): Promise<boolean> => {
      const targetId = activeDocIdRef.current;
      const merged = explicitMerged ?? syncAnalysis?.autoMergedSnapshot ?? null;
      const serverDoc = explicitServerDoc ?? lastServerDocRef.current;
      if (!merged || !serverDoc || !Number.isFinite(targetId) || targetId <= 0) return false;

      setIsApplyingBackendSync(true);
      try {
        const plainText = extractBlocksPlainText(parseDocContentBlocks(merged.content));
        const liveSnap = getLatestSnapshotRef.current();
        const reqBody = {
          title: merged.title,
          content: merged.content,
          plainText,
          metadata: liveSnap?.metadata ?? docRef.current?.metadata ?? serverDoc.metadata ?? null,
          lastSync: new Date().toISOString(),
          status: merged.status,
          yjsState: null,
          backendUuid: serverDoc.backendUuid ?? docRef.current?.backendUuid ?? null,
          slug: serverDoc.slug ?? docRef.current?.slug ?? null,
        };

        if (isTauri()) {
          await saveDocLocally(targetId, reqBody, { isDirty: true, preserveSyncedHash: true });
        }

        const updated = await updateDoc({ id: targetId, body: reqBody }).unwrap();
        const freshSnap = isTauri() ? await getDocSyncSnapshot(targetId) : null;
        const finalDoc: DocDto = {
          ...(freshSnap?.doc ?? updated),
          id: targetId,
          remoteStatus: updated.remoteStatus ?? "online",
          remoteDiff: null,
        };

        dispatch(docsApi.util.upsertQueryData("getDocById", targetId, finalDoc));
        dispatch(clearDocSyncConflict(targetId));

        const mergedRemoteHash = computeDocRemoteHashSync(merged);
        lastServerDocRef.current = finalDoc;
        baseSnapshotRef.current = merged;
        syncedHashRef.current = mergedRemoteHash;

        applyExternalSyncedDocRef.current(finalDoc);
        setSyncAnalysis(null);
        setBackendSyncStatus(updated.remoteStatus === "online" ? "synced" : "ahead");
        return true;
      } finally {
        if (activeDocIdRef.current === targetId) {
          setIsApplyingBackendSync(false);
        }
      }
    },
    [syncAnalysis, updateDoc, dispatch]
  );

  /**
   * Populate Redux `syncConflicts[docId]` with full 3-way (base, local, server) payload
   * right before opening DocSyncMergePage.
   */
  const publishConflictForMergePage = useCallback(
    (prepared?: PreparedBackendSyncAction): DocRemoteDiff | null => {
      const targetId = activeDocIdRef.current;
      const serverDoc = prepared?.serverDoc ?? lastServerDocRef.current;
      const analysis = prepared?.analysis ?? syncAnalysis;
      const baseSnap = prepared?.baseSnapshot ?? baseSnapshotRef.current;
      const currentDoc = docRef.current;
      const liveLocal = computeCurrentLocalSnapshot();
      if (!serverDoc || !currentDoc || !liveLocal || !analysis) return null;

      const localDocWithEdits: DocDto = {
        ...currentDoc,
        title: liveLocal.title,
        content: liveLocal.content,
        status: liveLocal.status,
      };

      const diff: DocRemoteDiff = {
        docId: targetId,
        baseSnapshot: baseSnap,
        localDoc: localDocWithEdits,
        serverDoc,
        localRemoteHash: analysis.localRemoteHash,
        serverRemoteHash: analysis.serverRemoteHash,
        syncStatus: analysis.status,
        conflictCount: analysis.conflictCount,
        autoMergedCount: analysis.autoMergedCount,
        insertions: analysis.insertions,
        deletions: analysis.deletions,
        detectedAt: new Date().toISOString(),
      };
      dispatch(setDocSyncConflict(diff));
      return diff;
    },
    [syncAnalysis, computeCurrentLocalSnapshot, dispatch]
  );

  /**
   * Notify this hook when `useDocEditor` successfully pushes local edits to server.
   */
  const notifyLocalPushed = useCallback(
    (pushed: DocBaseSnapshot) => {
      const hash = computeDocRemoteHashSync(pushed);
      baseSnapshotRef.current = pushed;
      syncedHashRef.current = hash;
      if (docRef.current) {
        lastServerDocRef.current = {
          ...docRef.current,
          title: pushed.title,
          content: pushed.content,
          status: pushed.status,
        };
      }
      setSyncAnalysis(null);
      setBackendSyncStatus("synced");
      if (Number.isFinite(activeDocIdRef.current) && activeDocIdRef.current > 0) {
        dispatch(clearDocSyncConflict(activeDocIdRef.current));
      }
    },
    [dispatch]
  );

  const shouldPauseAutoPush =
    backendSyncStatus === "behind" ||
    backendSyncStatus === "mergeable" ||
    backendSyncStatus === "conflict";

  const isOutdated = shouldPauseAutoPush;

  return {
    backendSyncStatus,
    isCheckingBackendSync,
    isApplyingBackendSync,
    syncAnalysis,
    lastCheckedAt,
    isOutdated,
    shouldPauseAutoPush,
    checkBackendSyncStatus,
    confirmPullFromServer,
    confirmAutoMergeFromServer,
    publishConflictForMergePage,
    notifyLocalPushed,
  };
}
