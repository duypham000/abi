import { baseApi } from "./baseApi";
import type { CreateNodeRequest, NodeDto, NodeKind, UpdateNodeRequest } from "@/core/interfaces/node";
import {
  batchDeleteNodesInLocal,
  batchMoveNodesInLocal,
  createNodeInLocal,
  getNodeFromLocal,
  listNodesFromLocal,
  syncNodesWithServer,
  updateNodeInLocal,
} from "@/infrastructure/tauri/nodeCacheService";
import { isTauri } from "@/infrastructure/tauri/sqliteDb";

export const nodesApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    listNodes: builder.query<
      NodeDto[],
      { kind?: NodeKind; parentId?: string | null; includeDeleted?: boolean } | void
    >({
      queryFn: async (args) => {
        const items = await listNodesFromLocal(args || undefined);
        void syncNodesWithServer().catch(() => {});
        return { data: items };
      },
      providesTags: ["Doc"],
    }),

    getNodeById: builder.query<NodeDto, string>({
      queryFn: async (id, _api, _extraOptions, fetchWithBaseQuery) => {
        const local = await getNodeFromLocal(id);
        if (local) return { data: local };
        if (!isTauri()) {
          const res = await fetchWithBaseQuery(`/nodes/${encodeURIComponent(id)}`);
          if (res.data) return { data: res.data as NodeDto };
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          return { error: res.error as any };
        }
        return { error: { status: 404, statusText: "Node not found", data: "Node not found" } };
      },
    }),

    createNode: builder.mutation<NodeDto, CreateNodeRequest>({
      queryFn: async (body) => {
        const created = await createNodeInLocal(body);
        return { data: created };
      },
      invalidatesTags: ["Doc"],
    }),

    updateNode: builder.mutation<NodeDto, { id: string; body: UpdateNodeRequest }>({
      queryFn: async ({ id, body }) => {
        const updated = await updateNodeInLocal(id, body);
        if (!updated) {
          return { error: { status: 404, statusText: "Node not found", data: "Node not found" } };
        }
        return { data: updated };
      },
      invalidatesTags: ["Doc"],
    }),

    batchMoveNodes: builder.mutation<{ affected: number }, { ids: string[]; parentId: string | null }>({
      queryFn: async ({ ids, parentId }) => {
        await batchMoveNodesInLocal(ids, parentId);
        return { data: { affected: ids.length } };
      },
      invalidatesTags: ["Doc"],
    }),

    batchDeleteNodes: builder.mutation<{ affected: number }, { ids: string[]; forever?: boolean }>({
      queryFn: async ({ ids, forever = false }) => {
        await batchDeleteNodesInLocal(ids, forever);
        return { data: { affected: ids.length } };
      },
      invalidatesTags: ["Doc"],
    }),

    syncNodes: builder.mutation<NodeDto[], void>({
      queryFn: async () => {
        const merged = await syncNodesWithServer();
        return { data: merged };
      },
      invalidatesTags: ["Doc"],
    }),
  }),
});

export const {
  useListNodesQuery,
  useGetNodeByIdQuery,
  useCreateNodeMutation,
  useUpdateNodeMutation,
  useBatchMoveNodesMutation,
  useBatchDeleteNodesMutation,
  useSyncNodesMutation,
} = nodesApi;
