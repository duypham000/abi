import type { FetchBaseQueryError } from "@reduxjs/toolkit/query";
import { baseApi } from "./baseApi";
import {
  getCachedResource,
  RESOURCE_CACHE_KEYS,
  RESOURCE_CACHE_TTLS,
  setCachedResource,
} from "@/infrastructure/tauri/resourceCacheService";
import type { AgentUsageResponse } from "@/infrastructure/agent/api/agentBackendApi";
import { useAgentStore } from "@/presentation/features/agent/store/agentStore";

export interface AgyAccount {
  id: string;
  label?: string;
  email?: string;
  status: "ready" | "missing_auth" | "error" | string;
  authSource: "bash-script" | string;
  profileDir?: string;
  hasOAuthCreds: boolean;
  tokenExpiry?: string;
  lastError?: string;
  createdAt: string;
  updatedAt: string;
  lastUsedAt?: string;
  active: boolean;
}

export interface AgyAccountsListResponse {
  accounts: AgyAccount[];
  activeAccountId: string;
  activeSessionRunning: boolean;
}

export interface AgyQuotaBucket {
  id?: string;
  name?: string;
  window?: string;
  remaining_fraction?: number;
  reset_time?: string;
  description?: string;
}

export interface AgyQuotaGroup {
  name?: string;
  buckets?: AgyQuotaBucket[];
}

export interface AgyUsageResponse {
  timestamp: string;
  binary?: string;
  version?: string;
  currentModel?: { id?: string; label?: string; effort?: string };
  currentEffort?: { current?: string; available?: string[] };
  quota?: {
    groups?: AgyQuotaGroup[];
  };
  credits?: {
    remaining_credits?: number;
    upgrade_uri?: string;
  };
  warnings?: string[];
}

export interface AgyReloadResponse {
  reloaded: boolean;
  accounts: AgyAccount[];
  activeAccountId: string;
}

export interface AgyActivateResponse {
  activeAccount: AgyAccount;
  previousAccountId?: string;
  processRestarted: boolean;
}

const AGENT_REVALIDATE_COOLDOWN_MS = 10_000;
const agentLastRevalidateAt = new Map<string, number>();
const agentInFlight = new Map<string, Promise<void>>();

export const agentApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    listAgyAccounts: builder.query<AgyAccountsListResponse, void>({
      queryFn: async (_arg, api, _extraOptions, fetchWithBaseQuery) => {
        const key = RESOURCE_CACHE_KEYS.AGENT_AGY_ACCOUNTS;
        const cached = await getCachedResource<AgyAccountsListResponse>(key);

        const revalidate = async () => {
          const existing = agentInFlight.get(key);
          if (existing) return existing;
          const task = (async () => {
            try {
              agentLastRevalidateAt.set(key, Date.now());
              const res = await fetchWithBaseQuery("/agent/agy/accounts");
              if (res.data && typeof res.data === "object") {
                const fresh = res.data as AgyAccountsListResponse;
                await setCachedResource(key, fresh, RESOURCE_CACHE_TTLS.AGENT_AGY_ACCOUNTS);
                api.dispatch(agentApi.util.upsertQueryData("listAgyAccounts", undefined, fresh));
              }
            } catch {
              // keep cached accounts offline
            } finally {
              agentInFlight.delete(key);
            }
          })();
          agentInFlight.set(key, task);
          return task;
        };

        if (cached) {
          const lastAt = agentLastRevalidateAt.get(key) ?? 0;
          if (cached.isExpired && Date.now() - lastAt > AGENT_REVALIDATE_COOLDOWN_MS) {
            setTimeout(() => { void revalidate(); }, 0);
          }
          return { data: cached.data };
        }

        const res = await fetchWithBaseQuery("/agent/agy/accounts");
        if (res.error) {
          return { error: res.error as FetchBaseQueryError };
        }
        const fresh = res.data as AgyAccountsListResponse;
        await setCachedResource(key, fresh, RESOURCE_CACHE_TTLS.AGENT_AGY_ACCOUNTS);
        agentLastRevalidateAt.set(key, Date.now());
        return { data: fresh };
      },
      providesTags: ["AgyAccount"],
    }),
    getAgyUsage: builder.query<AgyUsageResponse, void>({
      queryFn: async (_arg, api, _extraOptions, fetchWithBaseQuery) => {
        const key = RESOURCE_CACHE_KEYS.AGENT_USAGE;
        const cached = await getCachedResource<AgyUsageResponse>(key);

        const syncToStore = (usage: AgyUsageResponse) => {
          const normalized = usage as unknown as AgentUsageResponse;
          useAgentStore.setState({ backendUsage: normalized });
        };

        const revalidate = async () => {
          const existing = agentInFlight.get(key);
          if (existing) return existing;
          const task = (async () => {
            try {
              agentLastRevalidateAt.set(key, Date.now());
              const res = await fetchWithBaseQuery("/agent/agy/usage");
              if (res.data && typeof res.data === "object") {
                const fresh = res.data as AgyUsageResponse;
                await setCachedResource(key, fresh, RESOURCE_CACHE_TTLS.AGENT_USAGE);
                syncToStore(fresh);
                api.dispatch(agentApi.util.upsertQueryData("getAgyUsage", undefined, fresh));
              }
            } catch {
              // keep cached usage offline
            } finally {
              agentInFlight.delete(key);
            }
          })();
          agentInFlight.set(key, task);
          return task;
        };

        if (cached) {
          syncToStore(cached.data);
          const lastAt = agentLastRevalidateAt.get(key) ?? 0;
          if (cached.isExpired && Date.now() - lastAt > AGENT_REVALIDATE_COOLDOWN_MS) {
            setTimeout(() => { void revalidate(); }, 0);
          }
          return { data: cached.data };
        }

        const res = await fetchWithBaseQuery("/agent/agy/usage");
        if (res.error) {
          return { error: res.error as FetchBaseQueryError };
        }
        const fresh = res.data as AgyUsageResponse;
        await setCachedResource(key, fresh, RESOURCE_CACHE_TTLS.AGENT_USAGE);
        syncToStore(fresh);
        agentLastRevalidateAt.set(key, Date.now());
        return { data: fresh };
      },
      providesTags: ["AgyUsage"],
    }),
    getAgyAccountUsage: builder.query<AgyUsageResponse, string>({
      query: (id) => `/agent/agy/accounts/${encodeURIComponent(id)}/usage`,
      providesTags: (_res, _err, id) => [{ type: "AgyUsage", id }],
    }),
    reloadAgyAccounts: builder.mutation<AgyReloadResponse, void>({
      query: () => ({
        url: "/agent/agy/accounts/reload",
        method: "POST",
      }),
      invalidatesTags: ["AgyAccount", "AgyUsage"],
    }),
    updateAgyAccount: builder.mutation<
      { account: AgyAccount },
      { id: string; label?: string; email?: string }
    >({
      query: ({ id, label, email }) => ({
        url: `/agent/agy/accounts/${encodeURIComponent(id)}`,
        method: "PATCH",
        body: { label, email },
      }),
      invalidatesTags: ["AgyAccount"],
    }),
    activateAgyAccount: builder.mutation<
      AgyActivateResponse,
      { id: string; force?: boolean }
    >({
      query: ({ id, force = false }) => ({
        url: `/agent/agy/accounts/${encodeURIComponent(id)}/activate`,
        method: "POST",
        body: { force },
      }),
      invalidatesTags: ["AgyAccount", "AgyUsage"],
    }),
    deleteAgyAccount: builder.mutation<
      { deleted: boolean; id: string },
      { id: string; force?: boolean }
    >({
      query: ({ id, force = false }) => ({
        url: `/agent/agy/accounts/${encodeURIComponent(id)}${force ? "?force=1" : ""}`,
        method: "DELETE",
      }),
      invalidatesTags: ["AgyAccount"],
    }),
  }),
});

export const {
  useListAgyAccountsQuery,
  useGetAgyUsageQuery,
  useLazyGetAgyAccountUsageQuery,
  useReloadAgyAccountsMutation,
  useUpdateAgyAccountMutation,
  useActivateAgyAccountMutation,
  useDeleteAgyAccountMutation,
} = agentApi;
