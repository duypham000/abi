import { baseApi } from "./baseApi";
import { getGoRootUrl } from "./apiConfig";
import type {
  ApiKeyDto,
  CreateApiKeyRequest,
  GoApiKeyConfig,
  NodeApiKeyConfig,
  UpdateApiKeyRequest,
  VerifyApiKeyResponse,
} from "@/core/interfaces/apiKey";

export const apiKeysApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    listApiKeys: builder.query<ApiKeyDto[], void>({
      query: () => "/auth/api-keys",
      providesTags: ["ApiKey"],
    }),
    getApiKeyConfig: builder.query<GoApiKeyConfig, void>({
      query: () => "/auth/api-keys/config",
    }),
    createApiKey: builder.mutation<ApiKeyDto, CreateApiKeyRequest>({
      query: (body) => ({
        url: "/auth/api-keys",
        method: "POST",
        body,
      }),
      invalidatesTags: ["ApiKey"],
    }),
    updateApiKey: builder.mutation<ApiKeyDto, UpdateApiKeyRequest>({
      query: ({ id, ...body }) => ({
        url: `/auth/api-keys/${encodeURIComponent(id)}`,
        method: "PATCH",
        body,
      }),
      invalidatesTags: ["ApiKey"],
    }),
    revokeApiKey: builder.mutation<{ id: string; revoked: boolean }, string>({
      query: (id) => ({
        url: `/auth/api-keys/${encodeURIComponent(id)}/revoke`,
        method: "POST",
      }),
      invalidatesTags: ["ApiKey"],
    }),
    rotateApiKey: builder.mutation<ApiKeyDto, string>({
      query: (id) => ({
        url: `/auth/api-keys/${encodeURIComponent(id)}/rotate`,
        method: "POST",
      }),
      invalidatesTags: ["ApiKey"],
    }),
    deleteApiKey: builder.mutation<{ id: string; deleted: boolean }, string>({
      query: (id) => ({
        url: `/auth/api-keys/${encodeURIComponent(id)}`,
        method: "DELETE",
      }),
      invalidatesTags: ["ApiKey"],
    }),
    verifyApiKey: builder.mutation<VerifyApiKeyResponse, { api_key: string }>({
      query: (body) => ({
        url: "/auth/api-keys/verify",
        method: "POST",
        body,
      }),
    }),
  }),
  overrideExisting: false,
});

export function resolveNodeApiBaseUrl(): string {
  const envUrl = (import.meta.env.VITE_NODE_API_URL as string | undefined)?.trim();
  if (envUrl && /^https?:\/\//i.test(envUrl)) {
    const clean = envUrl.replace(/\/+$/, "");
    if (clean.endsWith("/api/v1") || clean.endsWith("/node/api/v1") || clean.endsWith("/node/v1")) {
      return clean;
    }
    return `${clean}/api/v1`;
  }
  const goRoot = getGoRootUrl();
  if (goRoot && /^https?:\/\//i.test(goRoot)) {
    try {
      const parsed = new URL(goRoot);
      return `${parsed.origin}/node/api/v1`;
    } catch {
      // ignore invalid URL
    }
  }
  return "http://127.0.0.1:8006/api/v1";
}

export async function fetchNodeApiKeyConfig(): Promise<NodeApiKeyConfig> {
  const base = resolveNodeApiBaseUrl().replace(/\/+$/, "");
  const res = await fetch(`${base}/api-keys/config`, {
    method: "GET",
    signal: AbortSignal.timeout(3500),
  });
  if (!res.ok) {
    throw new Error(`Node API returned HTTP ${res.status}`);
  }
  const parsed = (await res.json()) as { data?: NodeApiKeyConfig } & Partial<NodeApiKeyConfig>;
  return (parsed && typeof parsed === "object" && "data" in parsed && parsed.data
    ? parsed.data
    : parsed) as NodeApiKeyConfig;
}

export const {
  useListApiKeysQuery,
  useGetApiKeyConfigQuery,
  useCreateApiKeyMutation,
  useUpdateApiKeyMutation,
  useRevokeApiKeyMutation,
  useRotateApiKeyMutation,
  useDeleteApiKeyMutation,
  useVerifyApiKeyMutation,
} = apiKeysApi;
