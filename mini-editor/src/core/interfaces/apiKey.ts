export interface ApiKeyDto {
  id: string;
  name: string;
  key_prefix: string;
  user_id: string;
  role: string;
  scopes: string;
  revoked: boolean;
  expires_at?: string;
  last_used_at?: string;
  created_by: string;
  created_at: string;
  api_key?: string;
  key?: string;
}

export interface CreateApiKeyRequest {
  name: string;
  user_id?: string;
  role?: "ADMIN" | "EDITOR" | "USER" | string;
  scopes?: string;
  expires_in_days?: number;
}

export interface UpdateApiKeyRequest {
  id: string;
  name?: string;
  role?: "ADMIN" | "EDITOR" | "USER" | string;
  scopes?: string;
  expires_in_days?: number;
  clear_expiry?: boolean;
  revoked?: boolean;
}

export interface VerifyApiKeyResponse {
  valid: boolean;
  key_id: string;
  name: string;
  key_prefix: string;
  user_id: string;
  email: string;
  role: string;
  scopes: string[];
  expires_at?: string;
}

export interface ApiKeyScopeOption {
  key: string;
  label: string;
  description: string;
}

export interface ApiKeyEnvVarInfo {
  name: string;
  service: string;
  default_value: string;
  description: string;
}

export interface GoApiKeyEndpointsInfo {
  go_api_base: string;
  go_mcp_url: string;
  node_api_base: string;
  node_mcp_url: string;
  node_ws_url: string;
  verify_url: string;
}

export interface GoApiKeyConfig {
  prefix: string;
  accepted_headers: string[];
  accepted_query_params: string[];
  available_scopes: ApiKeyScopeOption[];
  default_scopes: string;
  available_roles: string[];
  default_ttl_days: number;
  max_keys: number;
  enforce_scopes: boolean;
  bootstrap_key_configured: boolean;
  endpoints: GoApiKeyEndpointsInfo;
  env_vars: ApiKeyEnvVarInfo[];
}

export interface NodeApiKeyConfig {
  service: string;
  role: string;
  prefix: string;
  acceptedHeaders: string[];
  acceptedQueryParams: string[];
  mcpEndpoints: string[];
  mcpVerifyEnabled: boolean;
  translateRequireApiKey: boolean;
  cacheTtlMs: number;
  verifyTimeoutMs: number;
  hasDefaultApiKey: boolean;
  goApiBase: string;
  wsUrl: string;
}
