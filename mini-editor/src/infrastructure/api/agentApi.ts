import { baseApi } from "./baseApi";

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

export const agentApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    listAgyAccounts: builder.query<AgyAccountsListResponse, void>({
      query: () => "/agent/agy/accounts",
      providesTags: ["AgyAccount"],
    }),
    getAgyUsage: builder.query<AgyUsageResponse, void>({
      query: () => "/agent/agy/usage",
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
