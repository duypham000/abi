import { baseApi, PageResult, ScrollResult } from "./baseApi";
import type { DocDto, DocRemoteDiff, DocRequest, DocRevisionDto, DocRevisionSummaryDto, BinAnalysisDto } from "@/core/interfaces/docs";
import type { EsIndexInfo } from "@/core/interfaces/search";
import { parseOrHashId } from "@/core/utils/idUtils";
import { isTauri } from "@/infrastructure/tauri/sqliteDb";
import { getAccessToken } from "@/infrastructure/tauri/authBridge";
import { enqueue, clearQueueForEntity } from "@/infrastructure/tauri/outboxService";
import { clearTombstones, clearAllTombstones } from "@/infrastructure/tauri/tombstoneService";
import { setDocSyncConflict, clearDocSyncConflict } from "@/presentation/store/docsSlice";

export type DeleteScope = "local" | "server";
export type DeleteDocArg = number | { id: number; scope?: DeleteScope };
import { computeDocRemoteHashSync } from "@/core/utils/contentHash";
import {
  listDocsFromSqlite,
  getDocFromSqlite,
  getDocSyncSnapshot,
  createDocInSqlite,
  updateDocInSqlite,
  deleteDocFromSqlite,
  searchDocsInSqlite,
  cacheDoc,
  clearBackendUuid,
  linkRemoteDocToLocal,
  normalizeDocStatus,
  deduplicateLocalDocs,
  saveDocLocally,
  getDocEpoch,
  bumpDocEpoch,
} from "@/infrastructure/tauri/docCacheService";

function extractRemoteSyncError(err: unknown): { message: string; isNetwork: boolean } {
  if (!err || typeof err !== "object") {
    return { message: String(err || "Không thể đồng bộ lên server"), isNetwork: false };
  }
  const obj = err as { status?: number | string; error?: string; data?: { message?: string; error?: string } };
  const isNetwork = obj.status === "FETCH_ERROR" || obj.status === "TIMEOUT_ERROR";
  const msg =
    obj.data?.message ||
    obj.data?.error ||
    obj.error ||
    (typeof obj.status === "number" ? `Lỗi server (${obj.status})` : "Không thể kết nối server");
  return { message: msg, isNetwork };
}

function toGoDocPayload(body: DocRequest, localId?: number) {
  const slug = body.slug || (localId && localId > 0 ? `doc-${localId}` : undefined);
  return {
    title: body.title || "Untitled",
    ...(slug ? { slug } : {}),
    content: body.content ?? "",
    status: normalizeDocStatus(body.status) === 1 ? "PUBLISHED" : "DRAFT",
  };
}

export function normalizeRemoteDoc(raw: unknown): DocDto {
  const obj = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const rawId = obj.id;
  const uuid =
    typeof rawId === "string" && rawId.length > 10
      ? rawId
      : (obj.backendUuid as string | null) ?? null;
  const slug = (obj.slug as string | null) ?? null;
  const slugMatch = slug ? slug.match(/^doc-(\d+)$/) : null;
  const numId =
    typeof rawId === "number"
      ? rawId
      : slugMatch
        ? Number(slugMatch[1])
        : parseOrHashId(String(rawId ?? uuid ?? Date.now()), "doc-");
  const lastSync = (obj.lastSync as string | null) ?? (obj.updated_at as string | null) ?? null;
  const updatedAt = (obj.updatedAt as string | null) ?? (obj.updated_at as string | null) ?? lastSync;
  return {
    id: numId,
    title: typeof obj.title === "string" ? obj.title : "Untitled",
    content: (obj.content as string | null) ?? null,
    plainText: (obj.plainText as string | null) ?? null,
    metadata: (obj.metadata as string | null) ?? null,
    status: normalizeDocStatus(obj.status),
    lastSync,
    updatedAt,
    createdBy: (obj.createdBy as DocDto["createdBy"]) ?? null,
    yjsState: (obj.yjsState as string | null) ?? null,
    backendUuid: uuid,
    slug,
    remoteStatus: "online",
  };
}

export const docsApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    listDocs: builder.query<
      PageResult<DocDto>,
      { page?: number; size?: number; sortBy?: string; sortDirection?: string } | void
    >({
      queryFn: async (args, api, _extraOptions, fetchWithBaseQuery) => {
        if (isTauri()) {
          try {
            const data = await listDocsFromSqlite({ ...(args || {}), includeContent: false });
            const listStartEpochs = new Map<number, number>(
              data.items.map((d) => [d.id, getDocEpoch(d.id)])
            );
            const syncRemote = async () => {
              try {
                const token = await getAccessToken();
                if (token && token !== "local-standalone-token") {
                  const { page = 0, size = 20, sortBy = "updatedAt", sortDirection = "DESC" } = args || {};
                  const res = await fetchWithBaseQuery({
                    url: "/docs/list",
                    params: { page: page + 1, page_size: size, size, sortBy, sortDirection },
                  });
                  if (res.data && typeof res.data === "object" && "items" in (res.data as Record<string, unknown>)) {
                    const items = (res.data as PageResult<DocDto>).items;
                    if (Array.isArray(items) && items.length > 0) {
                      let anyChanged = false;
                      for (const item of items) {
                        const normalized = normalizeRemoteDoc(item);
                        const startEp = listStartEpochs.get(normalized.id);
                        if (startEp !== undefined && getDocEpoch(normalized.id) !== startEp) {
                          continue;
                        }
                        const changed = await cacheDoc(normalized);
                        if (changed) anyChanged = true;
                      }
                      if (anyChanged) {
                        const fresh = await listDocsFromSqlite({ ...(args || {}), includeContent: false });
                        api.dispatch(docsApi.util.upsertQueryData("listDocs", args, fresh));
                      }
                    }
                  }
                }
              } catch {
                // offline
              }
            };
            setTimeout(() => {
              void syncRemote();
            }, 0);
            return { data };
          } catch (err: unknown) {
            return { error: { status: 500, statusText: String(err), data: String(err) } };
          }
        }
        const { page = 0, size = 20, sortBy = "updatedAt", sortDirection = "DESC" } = args || {};
        const result = await fetchWithBaseQuery({
          url: "/docs/list",
          params: { page: page + 1, page_size: size, size, sortBy, sortDirection },
        });
        return result.data
          ? { data: result.data as PageResult<DocDto> }
          : { error: result.error as any };
      },
      providesTags: ["Doc"],
    }),

    lazyDocs: builder.query<
      ScrollResult<DocDto>,
      { lastId?: number; size?: number } | void
    >({
      queryFn: async (args, _api, _extraOptions, fetchWithBaseQuery) => {
        if (isTauri()) {
          try {
            const list = await listDocsFromSqlite();
            return { data: { items: list.items, hasMore: false, nextCursor: null } };
          } catch (err: unknown) {
            return { error: { status: 500, statusText: String(err), data: String(err) } };
          }
        }
        const { lastId, size = 20 } = args || {};
        const result = await fetchWithBaseQuery({
          url: "/docs/lazy",
          params: { lastId, size },
        });
        return result.data
          ? { data: result.data as ScrollResult<DocDto> }
          : { error: result.error as any };
      },
      providesTags: ["Doc"],
    }),

    getDocById: builder.query<DocDto, number>({
      queryFn: async (id, api, _extraOptions, fetchWithBaseQuery) => {
        if (isTauri()) {
          try {
            const local = await getDocFromSqlite(id);
            if (local) {
              const connectivity = (api.getState() as { app?: { connectivity?: string } })?.app?.connectivity;
              if (!local.backendUuid || connectivity === "offline") {
                return { data: { ...local, remoteStatus: "local-only" } };
              }

              const token = await getAccessToken();
              if (!token || token === "local-standalone-token") {
                return { data: { ...local, remoteStatus: "local-only" } };
              }

              const remoteUuid = local.backendUuid;
              const startEpoch = getDocEpoch(id);
              const syncSingle = async () => {
                try {
                  const res = await fetchWithBaseQuery(`/docs/${remoteUuid}`);
                  if (getDocEpoch(id) !== startEpoch) {
                    return;
                  }
                  if (res.data) {
                    const preSnap = await getDocSyncSnapshot(id);
                    if (getDocEpoch(id) !== startEpoch) {
                      return;
                    }
                    const serverDoc = normalizeRemoteDoc(res.data);
                    const serverRemoteHash = computeDocRemoteHashSync({
                      title: serverDoc.title,
                      content: serverDoc.content,
                      status: serverDoc.status,
                    });

                    if (preSnap && serverRemoteHash !== preSnap.remoteHash) {
                      const remoteDiff: DocRemoteDiff = {
                        docId: id,
                        localDoc: preSnap.doc,
                        serverDoc,
                        localRemoteHash: preSnap.remoteHash,
                        serverRemoteHash,
                        detectedAt: new Date().toISOString(),
                      };
                      api.dispatch(setDocSyncConflict(remoteDiff));
                      api.dispatch(
                        docsApi.util.upsertQueryData("getDocById", id, {
                          ...preSnap.doc,
                          remoteStatus: "online",
                          remoteDiff,
                        })
                      );
                      return;
                    }

                    api.dispatch(clearDocSyncConflict(id));
                    const linked = await linkRemoteDocToLocal(id, res.data as Record<string, unknown>, {
                      force: true,
                    });
                    if (getDocEpoch(id) !== startEpoch) {
                      return;
                    }
                    const snap = await getDocSyncSnapshot(id);
                    const nextDoc = snap?.doc ?? linked ?? local;
                    api.dispatch(
                      docsApi.util.upsertQueryData("getDocById", id, {
                        ...nextDoc,
                        remoteStatus: snap?.hasUnsyncedRemoteChanges ? "local-only" : "online",
                        remoteDiff: null,
                      })
                    );
                  } else if (res.error && (res.error as { status?: number }).status === 404) {
                    if (getDocEpoch(id) !== startEpoch) {
                      return;
                    }
                    await clearBackendUuid(id);
                    api.dispatch(
                      docsApi.util.upsertQueryData("getDocById", id, {
                        ...local,
                        backendUuid: null,
                        syncedHash: null,
                        remoteStatus: "local-only",
                      })
                    );
                  } else {
                    if (getDocEpoch(id) !== startEpoch) {
                      return;
                    }
                    api.dispatch(
                      docsApi.util.upsertQueryData("getDocById", id, {
                        ...local,
                        remoteStatus: "local-only",
                      })
                    );
                  }
                } catch {
                  if (getDocEpoch(id) !== startEpoch) {
                    return;
                  }
                  api.dispatch(
                    docsApi.util.upsertQueryData("getDocById", id, {
                      ...local,
                      remoteStatus: "local-only",
                    })
                  );
                }
              };
              setTimeout(() => {
                void syncSingle();
              }, 0);
              return { data: { ...local, remoteStatus: "pending" } };
            }
          } catch {
            // fallback sang backend fetch
          }
        }
        const result = await fetchWithBaseQuery(`/docs/${id}`);
        if (result.data) {
          const normalized = normalizeRemoteDoc(result.data);
          if (isTauri()) {
            await cacheDoc(normalized);
          }
          return { data: normalized };
        }
        return { error: result.error as any };
      },
      providesTags: (_res, _err, id) => [{ type: "Doc" as const, id }],
    }),

    createDoc: builder.mutation<DocDto, DocRequest>({
      queryFn: async (body, api, _extraOptions, fetchWithBaseQuery) => {
        let localDoc: DocDto | null = null;
        if (isTauri()) {
          try {
            localDoc = await createDocInSqlite(body);
          } catch (err) {
            console.warn("SQLite createDoc error:", err);
          }
        }

        const fallbackNumericId = localDoc?.id ?? Date.now();
        const stableSlug = body.slug || `doc-${fallbackNumericId}`;
        const goPayload = toGoDocPayload({ ...body, slug: stableSlug }, fallbackNumericId);
        try {
          const token = await getAccessToken();
          if (token && token !== "local-standalone-token") {
            const result = await fetchWithBaseQuery({ url: "/docs", method: "POST", body: goPayload });
            if (result.data) {
              if (isTauri() && localDoc) {
                const linked = await linkRemoteDocToLocal(localDoc.id, result.data as Record<string, unknown>, { force: true });
                const finalDoc: DocDto = { ...(linked ?? normalizeRemoteDoc(result.data)), slug: linked?.slug ?? stableSlug, remoteStatus: "online" };
                api.dispatch(docsApi.util.upsertQueryData("getDocById", finalDoc.id, finalDoc));
                return { data: finalDoc };
              }
              const normalized = normalizeRemoteDoc(result.data);
              const finalDoc: DocDto = {
                ...normalized,
                metadata: body.metadata ?? normalized.metadata ?? null,
                remoteStatus: "online",
              };
              if (isTauri()) {
                await cacheDoc(finalDoc, { force: true });
              }
              api.dispatch(docsApi.util.upsertQueryData("getDocById", finalDoc.id, finalDoc));
              return { data: finalDoc };
            }
          }
        } catch {
          // offline mode
        }

        if (localDoc) {
          if (isTauri()) {
            await enqueue({
              entityType: "doc",
              op: "create",
              localId: `doc-${localDoc.id}`,
              backendId: localDoc.id,
              payload: { ...body, slug: stableSlug },
            });
          }
          const localOnlyDoc: DocDto = { ...localDoc, slug: stableSlug, remoteStatus: "local-only" };
          api.dispatch(docsApi.util.upsertQueryData("getDocById", localDoc.id, localOnlyDoc));
          return { data: localOnlyDoc };
        }

        const result = await fetchWithBaseQuery({ url: "/docs", method: "POST", body: goPayload });
        if (result.data) {
          const finalDoc = normalizeRemoteDoc(result.data);
          api.dispatch(docsApi.util.upsertQueryData("getDocById", finalDoc.id, finalDoc));
          return { data: finalDoc };
        }
        return { error: result.error as any };
      },
      invalidatesTags: ["Doc"],
    }),

    updateDoc: builder.mutation<DocDto, { id: number; body: DocRequest }>({
      queryFn: async ({ id, body }, api, _extraOptions, fetchWithBaseQuery) => {
        bumpDocEpoch(id);
        let localDoc: DocDto | null = null;
        if (isTauri()) {
          try {
            localDoc = await updateDocInSqlite(id, body);
          } catch (err) {
            console.warn("SQLite updateDoc error:", err);
          }
        }

        const sentRemoteHash = computeDocRemoteHashSync({
          title: body.title,
          content: body.content,
          status: body.status,
        });
        const resolvedSlug = localDoc?.slug || body.slug || `doc-${id}`;
        const goPayload = toGoDocPayload({ ...body, slug: resolvedSlug }, localDoc?.id ?? id);
        let remoteSyncError: string | null = null;
        let remoteSyncNetworkError = false;

        try {
          const token = await getAccessToken();
          if (token && token !== "local-standalone-token") {
            let shouldCreateRemote = !localDoc?.backendUuid;

            if (localDoc?.backendUuid) {
              const result = await fetchWithBaseQuery({
                url: `/docs/${localDoc.backendUuid}`,
                method: "PUT",
                body: goPayload,
              });
              if (result.data) {
                const linked = isTauri()
                  ? await linkRemoteDocToLocal(id, result.data as Record<string, unknown>, {
                    force: true,
                    confirmedRemoteHash: sentRemoteHash,
                  })
                  : null;
                const finalDoc: DocDto = {
                  ...(linked ?? normalizeRemoteDoc(result.data)),
                  remoteStatus: "online",
                  remoteSyncError: null,
                  remoteSyncNetworkError: false,
                };
                api.dispatch(docsApi.util.upsertQueryData("getDocById", id, finalDoc));
                return { data: finalDoc };
              }
              const errStatus = (result.error as { status?: number } | undefined)?.status;
              if (errStatus === 404) {
                shouldCreateRemote = true;
              } else {
                const extracted = extractRemoteSyncError(result.error);
                remoteSyncError = extracted.message;
                remoteSyncNetworkError = extracted.isNetwork;
              }
            }

            if (shouldCreateRemote) {
              // No backendUuid yet, or remote PUT returned 404/500 (missing in active DB) -> register via POST (idempotent by slug)
              const createRes = await fetchWithBaseQuery({
                url: "/docs",
                method: "POST",
                body: goPayload,
              });
              if (createRes.data) {
                const linked = isTauri()
                  ? await linkRemoteDocToLocal(id, createRes.data as Record<string, unknown>, {
                    force: true,
                    confirmedRemoteHash: sentRemoteHash,
                  })
                  : null;
                const finalDoc: DocDto = {
                  ...(linked ?? normalizeRemoteDoc(createRes.data)),
                  remoteStatus: "online",
                  remoteSyncError: null,
                  remoteSyncNetworkError: false,
                };
                api.dispatch(docsApi.util.upsertQueryData("getDocById", id, finalDoc));
                return { data: finalDoc };
              }
              if (createRes.error) {
                const extracted = extractRemoteSyncError(createRes.error);
                remoteSyncError = extracted.message;
                remoteSyncNetworkError = extracted.isNetwork;
              }
            }
          }
        } catch (err) {
          const extracted = extractRemoteSyncError(err);
          remoteSyncError = extracted.message;
          remoteSyncNetworkError = extracted.isNetwork;
        }

        if (localDoc) {
          if (isTauri()) {
            await enqueue({
              entityType: "doc",
              op: "update",
              localId: `doc-${id}`,
              backendId: id,
              payload: { ...body, slug: resolvedSlug },
            });
          }
          const offlineDoc: DocDto = {
            ...localDoc,
            remoteStatus: "local-only",
            remoteSyncError,
            remoteSyncNetworkError,
          };
          api.dispatch(docsApi.util.upsertQueryData("getDocById", id, offlineDoc));
          return { data: offlineDoc };
        }

        const remoteLookupId = body.backendUuid || resolvedSlug;
        let result = await fetchWithBaseQuery({ url: `/docs/${remoteLookupId}`, method: "PUT", body: goPayload });
        if (result.error && (result.error as { status?: number }).status === 404) {
          result = await fetchWithBaseQuery({ url: "/docs", method: "POST", body: goPayload });
        }
        if (result.data) {
          const normalized = normalizeRemoteDoc(result.data);
          api.dispatch(docsApi.util.upsertQueryData("getDocById", id, normalized));
          return { data: normalized };
        }
        return { error: result.error as any };
      },
      invalidatesTags: (_res, _err, { id }) => [{ type: "Doc" as const, id }, "Doc"],
    }),

    deleteDoc: builder.mutation<void, DeleteDocArg>({
      queryFn: async (arg, _api, _extraOptions, fetchWithBaseQuery) => {
        const id = typeof arg === "number" ? arg : arg.id;
        const scope: DeleteScope = typeof arg === "number" ? "server" : (arg.scope ?? "server");
        let remoteId: number | string = `doc-${id}`;
        let gitSlug = `doc-${id}`;
        let existingBackendUuid: string | null = null;
        let existingSlug: string | null = null;

        if (isTauri()) {
          try {
            const existing = await getDocFromSqlite(id);
            existingBackendUuid = existing?.backendUuid ?? null;
            existingSlug = existing?.slug ?? null;
            if (existing?.backendUuid) remoteId = existing.backendUuid;
            else if (existing?.slug) remoteId = existing.slug;
            if (existing?.slug) gitSlug = existing.slug;
            await deleteDocFromSqlite(id);
          } catch (err) {
            console.warn("SQLite deleteDoc error:", err);
          }
        }

        if (scope === "local") {
          if (isTauri()) {
            await clearQueueForEntity("doc", `doc-${id}`);
          }
          return { data: undefined };
        }

        try {
          const token = await getAccessToken();
          if (token && token !== "local-standalone-token") {
            const delRes = await fetchWithBaseQuery({ url: `/docs/${remoteId}`, method: "DELETE" });
            try {
              await fetchWithBaseQuery({
                url: `/github/files/delete?path=${encodeURIComponent(`docs/${gitSlug}.json`)}`,
                method: "DELETE",
              });
            } catch {
              // non-fatal if file is not on git
            }
            if (!delRes.error || (delRes.error as { status?: number })?.status === 404) {
              if (isTauri()) {
                await clearTombstones("doc", [
                  id,
                  `doc-${id}`,
                  remoteId,
                  existingBackendUuid,
                  existingSlug,
                ]);
              }
              return { data: undefined };
            }
          }
        } catch {
          // offline mode
        }

        if (isTauri()) {
          await enqueue({
            entityType: "doc",
            op: "delete",
            localId: `doc-${id}`,
            backendId: id,
            payload: {
              remoteId,
              backendUuid: existingBackendUuid,
              slug: existingSlug,
            },
          });
        }

        return { data: undefined };
      },
      invalidatesTags: ["Doc", "GitStatus"],
    }),

    searchDocs: builder.query<DocDto[], string>({
      queryFn: async (q, _api, _extraOptions, fetchWithBaseQuery) => {
        if (isTauri()) {
          try {
            const data = await searchDocsInSqlite(q);
            return { data };
          } catch (err: unknown) {
            return { error: { status: 500, statusText: String(err), data: String(err) } };
          }
        }
        const result = await fetchWithBaseQuery({ url: "/docs/search", params: { q } });
        return result.data
          ? { data: result.data as DocDto[] }
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          : { error: result.error as any };
      },
      providesTags: ["Doc"],
    }),
    // Revision history
    listDocRevisions: builder.query<
      PageResult<DocRevisionSummaryDto>,
      { docId: number; page?: number; size?: number }
    >({
      query: ({ docId, page = 0, size = 20 }) => ({
        url: `/docs/${docId}/revisions`,
        params: { page, size },
      }),
      providesTags: (_res, _err, { docId }) => [{ type: "Doc" as const, id: `revisions-${docId}` }],
    }),
    getDocRevision: builder.query<DocRevisionDto, { docId: number; revisionId: number }>({
      query: ({ docId, revisionId }) => `/docs/${docId}/revisions/${revisionId}`,
    }),
    restoreDocRevision: builder.mutation<DocDto, { docId: number; revisionId: number }>({
      query: ({ docId, revisionId }) => ({
        url: `/docs/${docId}/revisions/${revisionId}/restore`,
        method: "POST",
      }),
      invalidatesTags: (_res, _err, { docId }) => [
        { type: "Doc" as const, id: docId },
        { type: "Doc" as const, id: `revisions-${docId}` },
        "Doc",
      ],
    }),
    analyzeBinRevision: builder.mutation<BinAnalysisDto, { docId: number; file: File }>({
      query: ({ docId, file }) => {
        const formData = new FormData();
        formData.append("file", file);
        return {
          url: `/docs/${docId}/bin-revisions/analyze`,
          method: "POST",
          body: formData,
        };
      },
    }),
    restoreBinRevision: builder.mutation<DocDto, { docId: number; file: File }>({
      query: ({ docId, file }) => {
        const formData = new FormData();
        formData.append("file", file);
        return {
          url: `/docs/${docId}/bin-revisions/restore`,
          method: "POST",
          body: formData,
        };
      },
      invalidatesTags: (_res, _err, { docId }) => [
        { type: "Doc" as const, id: docId },
        { type: "Doc" as const, id: `revisions-${docId}` },
        "Doc",
      ],
    }),
    reindexAll: builder.mutation<number, void>({
      query: () => ({ url: "/admin/search/reindex", method: "POST" }),
      invalidatesTags: ["SearchIndex"],
    }),
    reindexByType: builder.mutation<number, string>({
      query: (type) => ({ url: `/admin/search/reindex/${type}`, method: "POST" }),
      invalidatesTags: ["SearchIndex"],
    }),
    reconcile: builder.mutation<void, void>({
      query: () => ({ url: "/admin/search/reconcile", method: "POST" }),
      invalidatesTags: ["SearchIndex"],
    }),
    reconcileCount: builder.mutation<void, void>({
      query: () => ({ url: "/admin/search/reconcile/count", method: "POST" }),
      invalidatesTags: ["SearchIndex"],
    }),
    getIndicesInfo: builder.query<EsIndexInfo[], void>({
      query: () => ({ url: "/admin/search/indices" }),
      providesTags: ["SearchIndex"],
    }),
    syncDocFromGit: builder.mutation<DocDto, { title: string; content: string; gitSlug: string; status?: string }>({
      query: (body) => ({
        url: "/docs/sync-from-git",
        method: "POST",
        body: {
          title: body.title,
          content: body.content,
          git_slug: body.gitSlug,
          status: "PUBLISHED",
        },
      }),
      async onQueryStarted(arg, { queryFulfilled }) {
        try {
          const { data } = await queryFulfilled;
          if (isTauri() && data) {
            const slugMatch = arg.gitSlug.match(/^doc-(\d+)$/);
            const numId = slugMatch ? Number(slugMatch[1]) : parseOrHashId(arg.gitSlug, "doc-");
            await linkRemoteDocToLocal(numId, data as unknown as Record<string, unknown>);
          }
        } catch {
          // non-fatal
        }
      },
      invalidatesTags: ["Doc"],
    }),
    syncPushLocal: builder.mutation<
      { created: number; updated: number; skipped: number; conflicts: any[]; mapping: { local_id: string; backend_id: string }[] },
      { items: any[] }
    >({
      query: (body) => ({
        url: "/docs/sync/push",
        method: "POST",
        body,
      }),
      invalidatesTags: ["Doc"],
    }),
    syncPullRemote: builder.query<{ items: DocDto[]; total: number }, { since?: string } | void>({
      query: (args) => ({
        url: "/docs/sync/pull",
        params: args?.since ? { since: args.since } : undefined,
      }),
      transformResponse: (res: { items?: unknown[]; total?: number }) => {
        const items = Array.isArray(res?.items) ? res.items.map(normalizeRemoteDoc) : [];
        return { items, total: res?.total ?? items.length };
      },
      providesTags: ["Doc"],
    }),
    restoreDocsFromServer: builder.mutation<{ restored: DocDto[]; count: number }, { ids?: number[] } | void>({
      queryFn: async (arg, api, _extraOptions, fetchWithBaseQuery) => {
        const token = await getAccessToken();
        if (!token || token === "local-standalone-token") {
          return {
            error: {
              status: 401,
              statusText: "Unauthorized",
              data: { message: "Vui lòng đăng nhập để khôi phục dữ liệu từ Server" },
            },
          };
        }

        const ids = arg && Array.isArray(arg.ids) && arg.ids.length > 0 ? arg.ids : null;
        const restored: DocDto[] = [];

        if (ids) {
          for (const id of ids) {
            const existing = isTauri() ? await getDocFromSqlite(id) : null;
            const remoteId = existing?.backendUuid || existing?.slug || `doc-${id}`;
            const gitSlug = existing?.slug || `doc-${id}`;

            const res = await fetchWithBaseQuery(`/docs/${remoteId}`);
            if (res.data) {
              if (isTauri()) {
                await clearTombstones("doc", [
                  id,
                  `doc-${id}`,
                  remoteId,
                  existing?.backendUuid,
                  existing?.slug,
                ]);
              }
              const linked = isTauri()
                ? await linkRemoteDocToLocal(id, res.data as Record<string, unknown>, { force: true })
                : null;
              if (isTauri()) {
                await clearQueueForEntity("doc", `doc-${id}`);
              }
              const docDto: DocDto = {
                ...(linked ?? normalizeRemoteDoc(res.data)),
                remoteStatus: "online",
                remoteSyncError: null,
                remoteSyncNetworkError: false,
              };
              restored.push(docDto);
              api.dispatch(docsApi.util.upsertQueryData("getDocById", id, docDto));
              continue;
            }

            const gitRes = await fetchWithBaseQuery(
              `/github/files/get?path=${encodeURIComponent(`docs/${gitSlug}.json`)}`
            );
            const rawContent = (gitRes.data as { content?: string } | undefined)?.content;
            if (rawContent) {
              try {
                const parsed = JSON.parse(rawContent) as Record<string, unknown>;
                const nextTitle = typeof parsed.title === "string" ? parsed.title : existing?.title || "Untitled";
                const nextContent =
                  typeof parsed.content === "string"
                    ? parsed.content
                    : parsed.content != null
                      ? JSON.stringify(parsed.content)
                      : null;
                const nextMetadata =
                  typeof parsed.metadata === "string"
                    ? parsed.metadata
                    : parsed.metadata != null
                      ? JSON.stringify(parsed.metadata)
                      : null;
                const nextStatus = (parsed.status as number | string | undefined) ?? existing?.status ?? 1;
                const nextSlug = typeof parsed.slug === "string" && parsed.slug ? parsed.slug : gitSlug;
                const nextUuid =
                  typeof parsed.backend_uuid === "string" && parsed.backend_uuid
                    ? parsed.backend_uuid
                    : (existing?.backendUuid ?? null);

                if (isTauri()) {
                  await clearTombstones("doc", [
                    id,
                    `doc-${id}`,
                    nextSlug,
                    nextUuid,
                    existing?.backendUuid,
                    existing?.slug,
                  ]);
                  await saveDocLocally(
                    id,
                    {
                      title: nextTitle,
                      content: nextContent,
                      metadata: nextMetadata,
                      status: nextStatus,
                      slug: nextSlug,
                      backendUuid: nextUuid,
                    },
                    { markRemoteSynced: true, isDirty: false }
                  );
                  await clearQueueForEntity("doc", `doc-${id}`);
                }
                const fresh = isTauri() ? await getDocFromSqlite(id) : null;
                if (fresh) {
                  const docDto: DocDto = {
                    ...fresh,
                    remoteStatus: "online",
                    remoteSyncError: null,
                    remoteSyncNetworkError: false,
                  };
                  restored.push(docDto);
                  api.dispatch(docsApi.util.upsertQueryData("getDocById", id, docDto));
                }
              } catch {
                // ignore malformed git json
              }
            }
          }
        } else {
          const pullRes = await fetchWithBaseQuery("/docs/sync/pull");
          if (pullRes.error) {
            return { error: pullRes.error as any };
          }
          const pullData = pullRes.data as { items?: unknown[] } | unknown[] | undefined;
          const rawItems = Array.isArray(pullData)
            ? pullData
            : Array.isArray(pullData?.items)
              ? pullData.items
              : [];

          if (isTauri()) {
            await clearAllTombstones("doc");
          }
          for (const raw of rawItems) {
            const docDto = normalizeRemoteDoc(raw);
            if (isTauri()) {
              await cacheDoc(docDto, { force: true, ignoreTombstone: true });
            }
            restored.push(docDto);
          }
          if (isTauri()) {
            await deduplicateLocalDocs();
          }
        }

        return { data: { restored, count: restored.length } };
      },
      invalidatesTags: ["Doc"],
    }),
    getYjsToken: builder.query<{ token: string; url: string; expiresIn: number }, number | string>({
      query: (docId) => ({
        url: "/yjs/auth/token",
        method: "POST",
        body: { doc_id: String(docId), access_mode: "write" },
      }),
      transformResponse: (res: any) => res.data ?? res,
    }),
    batchMoveDocs: builder.mutation<
      { affected: number },
      { items: { id: number; body: DocRequest }[]; targetFolderId: string | null }
    >({
      queryFn: async ({ items, targetFolderId }, _api, _extraOptions, fetchWithBaseQuery) => {
        if (items.length === 0) return { data: { affected: 0 } };
        const backendUuids: string[] = [];
        if (isTauri()) {
          const updated = await Promise.all(
            items.map(async ({ id, body }) => {
              bumpDocEpoch(id);
              try {
                return await updateDocInSqlite(id, body);
              } catch {
                return null;
              }
            })
          );
          for (const d of updated) {
            if (d?.backendUuid) backendUuids.push(d.backendUuid);
          }
        } else {
          for (const it of items) {
            if (it.body.backendUuid) backendUuids.push(it.body.backendUuid);
            else backendUuids.push(String(it.id));
          }
        }

        if (backendUuids.length > 0) {
          try {
            const token = await getAccessToken();
            if (token && token !== "local-standalone-token") {
              await fetchWithBaseQuery({
                url: "/docs/batch/move",
                method: "POST",
                body: { ids: backendUuids, parent_id: targetFolderId },
              });
            }
          } catch {
            // Local SQLite already updated; outbox/sync will reconcile
          }
        }
        return { data: { affected: items.length } };
      },
      invalidatesTags: ["Doc"],
    }),
    batchDeleteDocs: builder.mutation<
      { affected: number },
      { ids: number[]; backendUuids?: string[]; scope?: DeleteScope }
    >({
      queryFn: async ({ ids, backendUuids = [], scope = "both" }, _api, _extraOptions, fetchWithBaseQuery) => {
        if (ids.length === 0) return { data: { affected: 0 } };
        if (isTauri() && (scope === "local" || scope === "both")) {
          await Promise.all(
            ids.map(async (id) => {
              bumpDocEpoch(id);
              try {
                await deleteDocFromSqlite(id);
              } catch {
                // ignore individual missing rows
              }
            })
          );
        }
        if (scope === "server" || scope === "both") {
          const remoteIds = backendUuids.length > 0 ? backendUuids : ids.map(String);
          try {
            const token = await getAccessToken();
            if (token && token !== "local-standalone-token" && remoteIds.length > 0) {
              await fetchWithBaseQuery({
                url: "/docs/batch/delete",
                method: "POST",
                body: { ids: remoteIds },
              });
            }
          } catch {
            // ignore offline error
          }
        }
        return { data: { affected: ids.length } };
      },
      invalidatesTags: ["Doc"],
    }),
  }),
  overrideExisting: false,
});

export const {
  useListDocsQuery,
  useLazyDocsQuery,
  useGetDocByIdQuery,
  useLazyGetDocByIdQuery,
  useCreateDocMutation,
  useUpdateDocMutation,
  useDeleteDocMutation,
  useSearchDocsQuery,
  useListDocRevisionsQuery,
  useGetDocRevisionQuery,
  useRestoreDocRevisionMutation,
  useAnalyzeBinRevisionMutation,
  useRestoreBinRevisionMutation,
  useReindexAllMutation,
  useReindexByTypeMutation,
  useReconcileMutation,
  useReconcileCountMutation,
  useGetIndicesInfoQuery,
  useSyncDocFromGitMutation,
  useSyncPushLocalMutation,
  useSyncPullRemoteQuery,
  useLazySyncPullRemoteQuery,
  useRestoreDocsFromServerMutation,
  useGetYjsTokenQuery,
  useBatchMoveDocsMutation,
  useBatchDeleteDocsMutation,
} = docsApi;
