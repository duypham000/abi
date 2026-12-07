import { baseApi } from "./baseApi";

export interface AgyAccount {
  id: string;
  label?: string;
  email?: string;
  status: "ready" | "pending_login" | "error" | string;
  authSource: "oauth" | "import" | "capture" | string;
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

export interface AgyLoginStatus {
  loginId: string;
  accountId: string;
  status: "starting" | "awaiting_code" | "completing" | "completed" | "failed" | "cancelled" | string;
  authUrl?: string;
  output?: string;
  error?: string;
  account?: AgyAccount;
  createdAt: string;
  updatedAt: string;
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
    captureAgyAccount: builder.mutation<
      { account: AgyAccount },
      { id?: string; label?: string; activate?: boolean }
    >({
      query: (body) => ({
        url: "/agent/agy/accounts/capture",
        method: "POST",
        body,
      }),
      invalidatesTags: ["AgyAccount", "AgyUsage"],
    }),
    importAgyAccount: builder.mutation<
      { account: AgyAccount },
      {
        id?: string;
        label?: string;
        email?: string;
        oauthCreds: Record<string, unknown>;
        googleAccounts?: Record<string, unknown>;
        activate?: boolean;
      }
    >({
      query: (body) => ({
        url: "/agent/agy/accounts/import",
        method: "POST",
        body,
      }),
      invalidatesTags: ["AgyAccount", "AgyUsage"],
    }),
    startAgyLogin: builder.mutation<
      AgyLoginStatus,
      { id?: string; label?: string }
    >({
      query: (body) => ({
        url: "/agent/agy/accounts/login/start",
        method: "POST",
        body,
      }),
      invalidatesTags: ["AgyAccount"],
    }),
    getAgyLoginStatus: builder.query<AgyLoginStatus, string>({
      query: (loginId) => `/agent/agy/accounts/login/${encodeURIComponent(loginId)}`,
    }),
    completeAgyLogin: builder.mutation<
      AgyLoginStatus,
      { loginId: string; code: string; activate?: boolean }
    >({
      query: (body) => ({
        url: "/agent/agy/accounts/login/complete",
        method: "POST",
        body,
      }),
      invalidatesTags: ["AgyAccount", "AgyUsage"],
    }),
    cancelAgyLogin: builder.mutation<
      { cancelled: boolean; loginId: string },
      string
    >({
      query: (loginId) => ({
        url: `/agent/agy/accounts/login/${encodeURIComponent(loginId)}`,
        method: "DELETE",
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
  useCaptureAgyAccountMutation,
  useImportAgyAccountMutation,
  useStartAgyLoginMutation,
  useLazyGetAgyLoginStatusQuery,
  useCompleteAgyLoginMutation,
  useCancelAgyLoginMutation,
  useActivateAgyAccountMutation,
  useDeleteAgyAccountMutation,
} = agentApi;
