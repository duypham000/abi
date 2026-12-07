import {
  createApi,
  fetchBaseQuery,
  BaseQueryFn,
  FetchArgs,
  FetchBaseQueryError,
} from "@reduxjs/toolkit/query/react";
import { setOnline, connectionLost } from "@/presentation/store/appSlice";
import { setUser } from "@/presentation/store/authSlice";
import { getAccessToken } from "@/infrastructure/tauri/authBridge";
import { getGoApiBaseUrl, getGoRootUrl } from "./apiConfig";
import { pingServer } from "./sessionBootstrap";

export { getGoApiBaseUrl as resolveGoApiBaseUrl, getGoRootUrl as resolveGoRootUrl };

export interface PageResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ScrollResult<T> {
  items: T[];
  hasMore: boolean;
  nextCursor: number | null;
}

// The Rust auth core (via authBridge) is the single source of truth for tokens
// and performs refresh transparently + single-flight. Each request just asks it
// for a currently-valid access token.
const rawBaseQuery = fetchBaseQuery({
  baseUrl: "",
  prepareHeaders: async (headers) => {
    const token = await getAccessToken();
    if (token) headers.set("Authorization", `Bearer ${token}`);
    return headers;
  },
});

const dynamicBaseQuery: BaseQueryFn<
  string | FetchArgs,
  unknown,
  FetchBaseQueryError
> = async (args, api, extraOptions) => {
  const baseUrl = getGoApiBaseUrl();
  const adjustedArgs =
    typeof args === "string"
      ? /^https?:\/\//i.test(args)
        ? args
        : `${baseUrl}${args.startsWith("/") ? args : `/${args}`}`
      : /^https?:\/\//i.test(args.url)
        ? args
        : { ...args, url: `${baseUrl}${args.url.startsWith("/") ? args.url : `/${args.url}`}` };
  return rawBaseQuery(adjustedArgs, api, extraOptions);
};

const baseQueryWithReauth: BaseQueryFn<
  string | FetchArgs,
  unknown,
  FetchBaseQueryError
> = async (args, api, extraOptions) => {
  let result = await dynamicBaseQuery(args, api, extraOptions);

  // A 401 should be rare (Rust refreshes proactively). If it happens, force a
  // token refresh once and retry; if still unauthorized, the session is gone.
  if (result.error?.status === 401) {
    try {
      const token = await getAccessToken();
      if (token) {
        result = await dynamicBaseQuery(args, api, extraOptions);
      }
      if (result.error?.status === 401) {
        api.dispatch(setUser(null));
      }
    } catch {
      // Network/server error during refresh — keep the session and let the
      // caller handle it as a network error.
    }
  }

  return result;
};

const baseQueryWithTransform: BaseQueryFn<
  string | FetchArgs,
  unknown,
  FetchBaseQueryError
> = async (args, api, extraOptions) => {
  const result = await baseQueryWithReauth(args, api, extraOptions);

  const status = result.error?.status;
  const isNetworkFailure = status === "FETCH_ERROR" || status === "TIMEOUT_ERROR";
  const isGatewayFailure = typeof status === "number" && status >= 502 && status <= 504;

  if (isNetworkFailure) {
    api.dispatch(connectionLost());
  } else if (isGatewayFailure) {
    const alive = await pingServer(2500);
    if (!alive) {
      api.dispatch(connectionLost());
    }
  } else if (!result.error) {
    api.dispatch(setOnline(true));
  }

  if (result.data && typeof result.data === "object") {
    const raw = result.data as Record<string, unknown>;
    const isEnvelope = ("status" in raw || "success" in raw) && "data" in raw;
    if (isEnvelope) {
      const payload = raw.data;
      if (
        payload &&
        typeof payload === "object" &&
        !Array.isArray(payload) &&
        "items" in (payload as Record<string, unknown>) &&
        ("total_items" in (payload as Record<string, unknown>) ||
          "total_pages" in (payload as Record<string, unknown>))
      ) {
        const p = payload as Record<string, unknown>;
        const items = Array.isArray(p.items) ? (p.items as unknown[]) : [];
        const total = Number(p.total ?? p.total_items ?? p.totalItems ?? items.length);
        const page = Number(p.page ?? 0);
        const pageSize = Number(p.pageSize ?? p.page_size ?? 20);
        return {
          ...result,
          data: { items, total, page, pageSize },
        };
      }

      if ("total" in raw || "total_items" in raw) {
        const total = Number(raw.total ?? raw.total_items ?? 0);
        const page = Number(raw.page ?? 0);
        const pageSize = Number(raw.pageSize ?? raw.page_size ?? 20);
        return {
          ...result,
          data: { items: raw.data, total, page, pageSize },
        };
      } else if ("hasMore" in raw) {
        return {
          ...result,
          data: { items: raw.data, hasMore: raw.hasMore, nextCursor: raw.nextCursor },
        };
      } else {
        return { ...result, data: raw.data };
      }
    }
  }

  return result;
};

export const baseApi = createApi({
  reducerPath: "api",
  baseQuery: baseQueryWithTransform,
  tagTypes: ["Doc", "Canvas", "Note", "SearchIndex", "User", "Series", "GithubAccount", "GitStatus", "GitHistory", "AgyAccount", "AgyUsage", "ApiKey"] as const,
  endpoints: () => ({}),
});
