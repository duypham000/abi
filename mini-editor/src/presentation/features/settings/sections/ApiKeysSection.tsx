import { useCallback, useEffect, useMemo, useState } from "react";
import { useSelector } from "react-redux";
import { Button, Input, InputNumber, Modal, Select, Switch, Tabs, Tag, Tooltip, message } from "antd";
import {
  CheckCircle2,
  Copy,
  KeyRound,
  Pencil,
  Plus,
  RefreshCw,
  RotateCw,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Trash2,
  XCircle,
} from "lucide-react";
import type { RootState } from "@/presentation/store";
import { getGoAbsoluteApiBaseUrl } from "@/infrastructure/api/apiConfig";
import {
  fetchNodeApiKeyConfig,
  resolveNodeApiBaseUrl,
  useCreateApiKeyMutation,
  useDeleteApiKeyMutation,
  useGetApiKeyConfigQuery,
  useListApiKeysQuery,
  useRevokeApiKeyMutation,
  useRotateApiKeyMutation,
  useUpdateApiKeyMutation,
  useVerifyApiKeyMutation,
} from "@/infrastructure/api/apiKeysApi";
import type {
  ApiKeyDto,
  ApiKeyScopeOption,
  NodeApiKeyConfig,
  VerifyApiKeyResponse,
} from "@/core/interfaces/apiKey";
import { useAgentStore } from "@/presentation/features/agent/store/agentStore";
import "./ApiKeysSection.scss";

type FilterStatus = "all" | "active" | "revoked" | "expired";
type ExpiryPreset = "never" | "30" | "90" | "365" | "custom";

const FALLBACK_SCOPES: ApiKeyScopeOption[] = [
  { key: "mcp", label: "MCP", description: "Access MCP Streamable HTTP & Stdio tools" },
  { key: "api", label: "Full API", description: "Broad access across Go REST endpoints" },
  { key: "docs:read", label: "Docs Read", description: "Read documents, tree, and revisions" },
  { key: "docs:write", label: "Docs Write", description: "Create and update documents" },
  { key: "canvas:read", label: "Canvas Read", description: "Read whiteboards and scenes" },
  { key: "canvas:write", label: "Canvas Write", description: "Create and update whiteboards" },
  { key: "agent", label: "Agent", description: "Invoke GemOps agent endpoints" },
  { key: "translate", label: "Translate", description: "Access Node translation API when guarded" },
  { key: "yjs", label: "Yjs Sync", description: "Connect to Yjs collaboration WebSocket" },
];

function isExpired(key: ApiKeyDto): boolean {
  if (!key.expires_at) return false;
  const ts = new Date(key.expires_at).getTime();
  return !Number.isNaN(ts) && ts <= Date.now();
}

function getKeyStatus(key: ApiKeyDto): "active" | "revoked" | "expired" {
  if (key.revoked) return "revoked";
  if (isExpired(key)) return "expired";
  return "active";
}

function formatDateTime(iso?: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function extractErrorMessage(err: unknown, fallback: string): string {
  if (err && typeof err === "object") {
    const e = err as { data?: { message?: string }; message?: string };
    if (e.data?.message) return e.data.message;
    if (e.message) return e.message;
  }
  return fallback;
}

export default function ApiKeysSection() {
  const storeUser = useSelector((state: RootState) => state.auth.user);
  const isLocalUser = !storeUser || storeUser.email === "local@device";

  const agentApiKey = useAgentStore((s) => s.config.apiKey ?? "");
  const updateAgentConfig = useAgentStore((s) => s.updateConfig);

  const {
    data: keys = [],
    isLoading: isLoadingKeys,
    isFetching: isFetchingKeys,
    error: keysError,
    refetch: refetchKeys,
  } = useListApiKeysQuery(undefined, { skip: isLocalUser });

  const {
    data: goConfig,
    isFetching: isFetchingGoConfig,
    refetch: refetchGoConfig,
  } = useGetApiKeyConfigQuery(undefined, { skip: isLocalUser });

  const [createApiKey, { isLoading: isCreating }] = useCreateApiKeyMutation();
  const [updateApiKey, { isLoading: isUpdating }] = useUpdateApiKeyMutation();
  const [revokeApiKey] = useRevokeApiKeyMutation();
  const [rotateApiKey] = useRotateApiKeyMutation();
  const [deleteApiKey] = useDeleteApiKeyMutation();
  const [verifyApiKey, { isLoading: isVerifying }] = useVerifyApiKeyMutation();

  // Node runtime config
  const [nodeConfig, setNodeConfig] = useState<NodeApiKeyConfig | null>(null);
  const [nodeConfigLoading, setNodeConfigLoading] = useState(false);
  const [nodeConfigError, setNodeConfigError] = useState<string | null>(null);

  const loadNodeConfig = useCallback(async () => {
    setNodeConfigLoading(true);
    setNodeConfigError(null);
    try {
      const cfg = await fetchNodeApiKeyConfig();
      setNodeConfig(cfg);
    } catch (err) {
      setNodeConfig(null);
      setNodeConfigError(err instanceof Error ? err.message : "Node API unreachable");
    } finally {
      setNodeConfigLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadNodeConfig();
  }, [loadNodeConfig]);

  // Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<FilterStatus>("all");

  // Create modal
  const [createOpen, setCreateOpen] = useState(false);
  const [createName, setCreateName] = useState("");
  const [createRole, setCreateRole] = useState("ADMIN");
  const [createScopes, setCreateScopes] = useState<string[]>(["mcp", "api"]);
  const [createExpiryPreset, setCreateExpiryPreset] = useState<ExpiryPreset>("never");
  const [createCustomDays, setCreateCustomDays] = useState<number>(30);

  // Edit modal
  const [editingKey, setEditingKey] = useState<ApiKeyDto | null>(null);
  const [editName, setEditName] = useState("");
  const [editRole, setEditRole] = useState("ADMIN");
  const [editScopes, setEditScopes] = useState<string[]>([]);
  const [editRevoked, setEditRevoked] = useState(false);
  const [editExpiryAction, setEditExpiryAction] = useState<"keep" | "never" | "30" | "90" | "365">("keep");

  // One-time reveal modal
  const [revealedKey, setRevealedKey] = useState<{ name: string; secret: string } | null>(null);
  const [snippetPreviewKey, setSnippetPreviewKey] = useState<string>("");

  // Test & Local tab state
  const [verifyInput, setVerifyInput] = useState("");
  const [verifyResult, setVerifyResult] = useState<VerifyApiKeyResponse | null>(null);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [localAgentKeyInput, setLocalAgentKeyInput] = useState(agentApiKey);

  useEffect(() => {
    setLocalAgentKeyInput(agentApiKey);
  }, [agentApiKey]);

  const keysErrorStatus = (keysError as { status?: number } | undefined)?.status;
  const isForbidden = keysErrorStatus === 403;

  const scopeOptions = goConfig?.available_scopes?.length ? goConfig.available_scopes : FALLBACK_SCOPES;
  const roleOptions = goConfig?.available_roles?.length ? goConfig.available_roles : ["ADMIN", "EDITOR", "USER"];

  const activeCount = useMemo(
    () => keys.filter((k) => getKeyStatus(k) === "active").length,
    [keys]
  );

  const filteredKeys = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return keys.filter((k) => {
      const st = getKeyStatus(k);
      if (statusFilter !== "all" && st !== statusFilter) return false;
      if (!q) return true;
      return `${k.name} ${k.key_prefix} ${k.scopes} ${k.role}`.toLowerCase().includes(q);
    });
  }, [keys, searchQuery, statusFilter]);

  const copyText = async (text: string, label = "Copied") => {
    try {
      await navigator.clipboard.writeText(text);
      message.success(label);
    } catch {
      message.error("Failed to copy to clipboard");
    }
  };

  const handleCreate = async () => {
    const name = createName.trim();
    if (!name) {
      message.warning("Please enter an API key name");
      return;
    }
    let expiresInDays = 0;
    if (createExpiryPreset === "30") expiresInDays = 30;
    else if (createExpiryPreset === "90") expiresInDays = 90;
    else if (createExpiryPreset === "365") expiresInDays = 365;
    else if (createExpiryPreset === "custom") expiresInDays = Math.max(1, createCustomDays || 1);

    try {
      const created = await createApiKey({
        name,
        role: createRole,
        scopes: createScopes.length ? createScopes.join(",") : "mcp,api",
        expires_in_days: expiresInDays,
      }).unwrap();

      setCreateOpen(false);
      setCreateName("");
      setCreateScopes(["mcp", "api"]);
      setCreateExpiryPreset("never");

      const rawSecret = created.api_key || created.key || "";
      if (rawSecret) {
        setRevealedKey({ name: created.name, secret: rawSecret });
      }
      message.success(`Created API key "${created.name}"`);
    } catch (err) {
      message.error(extractErrorMessage(err, "Failed to create API key"));
    }
  };

  const openEdit = (k: ApiKeyDto) => {
    setEditingKey(k);
    setEditName(k.name);
    setEditRole(k.role || "ADMIN");
    setEditScopes(
      k.scopes
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    );
    setEditRevoked(k.revoked);
    setEditExpiryAction("keep");
  };

  const handleSaveEdit = async () => {
    if (!editingKey) return;
    const name = editName.trim();
    if (!name) {
      message.warning("API key name cannot be empty");
      return;
    }
    try {
      await updateApiKey({
        id: editingKey.id,
        name,
        role: editRole,
        scopes: editScopes.length ? editScopes.join(",") : "mcp,api",
        revoked: editRevoked,
        clear_expiry: editExpiryAction === "never",
        ...(editExpiryAction !== "keep" && editExpiryAction !== "never"
          ? { expires_in_days: Number(editExpiryAction) }
          : {}),
      }).unwrap();
      message.success(`Updated "${name}"`);
      setEditingKey(null);
    } catch (err) {
      message.error(extractErrorMessage(err, "Failed to update API key"));
    }
  };

  const handleRotate = (k: ApiKeyDto) => {
    Modal.confirm({
      title: `Rotate "${k.name}"?`,
      content: "The old secret will stop working immediately and a new tomo_ak_ secret will be generated.",
      okText: "Rotate Key",
      okType: "danger",
      onOk: async () => {
        try {
          const rotated = await rotateApiKey(k.id).unwrap();
          const rawSecret = rotated.api_key || rotated.key || "";
          if (rawSecret) {
            setRevealedKey({ name: rotated.name, secret: rawSecret });
          }
          message.success(`Rotated "${k.name}"`);
        } catch (err) {
          message.error(extractErrorMessage(err, "Failed to rotate API key"));
        }
      },
    });
  };

  const handleRevokeToggle = async (k: ApiKeyDto) => {
    try {
      if (k.revoked) {
        await updateApiKey({ id: k.id, revoked: false }).unwrap();
        message.success(`Re-enabled "${k.name}"`);
      } else {
        await revokeApiKey(k.id).unwrap();
        message.success(`Revoked "${k.name}"`);
      }
    } catch (err) {
      message.error(extractErrorMessage(err, "Failed to update API key status"));
    }
  };

  const handleDelete = (k: ApiKeyDto) => {
    Modal.confirm({
      title: `Delete "${k.name}"?`,
      content: "This permanently removes the API key record from the database.",
      okText: "Delete",
      okType: "danger",
      onOk: async () => {
        try {
          await deleteApiKey(k.id).unwrap();
          message.success(`Deleted "${k.name}"`);
        } catch (err) {
          message.error(extractErrorMessage(err, "Failed to delete API key"));
        }
      },
    });
  };

  const handleVerify = async () => {
    const trimmed = verifyInput.trim();
    if (!trimmed) {
      message.warning("Paste an API key to verify");
      return;
    }
    setVerifyResult(null);
    setVerifyError(null);
    try {
      const res = await verifyApiKey({ api_key: trimmed }).unwrap();
      setVerifyResult(res);
    } catch (err) {
      setVerifyError(extractErrorMessage(err, "Invalid or expired API key"));
    }
  };

  const effectiveGoBase = goConfig?.endpoints.go_api_base || getGoAbsoluteApiBaseUrl();
  const effectiveGoMcp =
    goConfig?.endpoints.go_mcp_url ||
    `${effectiveGoBase.replace(/\/(go\/api\/v1|api\/v1|go\/v1|v1)$/, "")}/mcp`;
  const effectiveNodeBase = nodeConfig?.goApiBase
    ? resolveNodeApiBaseUrl()
    : goConfig?.endpoints.node_api_base || resolveNodeApiBaseUrl();
  const effectiveNodeMcp = `${effectiveNodeBase.replace(/\/+$/, "")}/mcp`;
  const effectiveWsUrl = nodeConfig?.wsUrl || goConfig?.endpoints.node_ws_url || "ws://127.0.0.1:1234/ws/yjs";
  const displayKey = snippetPreviewKey || agentApiKey || "<YOUR_TOMO_API_KEY>";

  const mcpHttpSnippet = useMemo(
    () =>
      JSON.stringify(
        {
          mcpServers: {
            "tomo-go": {
              type: "streamable-http",
              url: effectiveGoMcp,
              headers: {
                "X-Api-Key": displayKey,
              },
            },
            "tomo-node": {
              type: "streamable-http",
              url: effectiveNodeMcp,
              headers: {
                "X-Api-Key": displayKey,
              },
            },
          },
        },
        null,
        2
      ),
    [effectiveGoMcp, effectiveNodeMcp, displayKey]
  );

  const mcpStdioSnippet = useMemo(
    () =>
      JSON.stringify(
        {
          mcpServers: {
            "tomo-node-stdio": {
              command: "node",
              args: ["--import", "./dist/tracing.js", "dist/roles/mcp.js"],
              cwd: "e:/Projects/my-abi/node",
              env: {
                YHUB_ROLE: "mcp",
                TOMO_API_BASE: effectiveGoBase,
                TOMO_WS_URL: effectiveWsUrl,
                TOMO_API_KEY: displayKey,
              },
            },
          },
        },
        null,
        2
      ),
    [effectiveGoBase, effectiveWsUrl, displayKey]
  );

  const curlSnippet = useMemo(
    () =>
      [
        `# 1. Verify API key`,
        `curl -s -X POST "${effectiveGoBase}/auth/api-keys/verify" \\`,
        `  -H "X-Api-Key: ${displayKey}"`,
        ``,
        `# 2. List documents via Go API`,
        `curl -s "${effectiveGoBase}/docs?page=1&page_size=10" \\`,
        `  -H "Authorization: Bearer ${displayKey}"`,
        ``,
        `# 3. Initialize MCP Streamable HTTP session (Node)`,
        `curl -s -X POST "${effectiveNodeMcp}" \\`,
        `  -H "Content-Type: application/json" \\`,
        `  -H "Accept: application/json, text/event-stream" \\`,
        `  -H "X-Api-Key: ${displayKey}" \\`,
        `  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"curl","version":"1.0"}}}'`,
      ].join("\n"),
    [effectiveGoBase, effectiveNodeMcp, displayKey]
  );

  const renderKeysTab = () => {
    if (isLocalUser) {
      return (
        <div className="ak-state-box">
          <ShieldAlert size={20} />
          <span>Sign in with a server Admin account in the Account tab to manage API keys.</span>
        </div>
      );
    }

    if (isForbidden) {
      return (
        <div className="ak-state-box is-error">
          <ShieldAlert size={20} />
          <span>Admin role is required to list, create, or manage server API keys.</span>
        </div>
      );
    }

    return (
      <>
        <div className="ak-toolbar">
          <div className="ak-search">
            <Search size={14} />
            <input
              type="text"
              placeholder="Search by name, prefix, role, or scope..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <div className="ak-filter-pills">
            {(["all", "active", "revoked", "expired"] as FilterStatus[]).map((f) => (
              <button
                key={f}
                type="button"
                className={`ak-filter-pill${statusFilter === f ? " is-active" : ""}`}
                onClick={() => setStatusFilter(f)}
              >
                {f.charAt(0).toUpperCase() + f.slice(1)}
              </button>
            ))}
          </div>
        </div>

        {isLoadingKeys && <div className="ak-state-box">Loading API keys...</div>}

        {!isLoadingKeys && keysError && !isForbidden && (
          <div className="ak-state-box is-error">
            <span>Could not fetch API keys from Go backend.</span>
            <Button size="small" onClick={() => refetchKeys()}>
              Retry
            </Button>
          </div>
        )}

        {!isLoadingKeys && !keysError && filteredKeys.length === 0 && (
          <div className="ak-state-box">
            <span>
              {keys.length === 0
                ? "No API keys yet. Click Create API Key to generate one."
                : "No API keys match your filter."}
            </span>
          </div>
        )}

        {!isLoadingKeys && !keysError && filteredKeys.length > 0 && (
          <div className="ak-list">
            {filteredKeys.map((k) => {
              const st = getKeyStatus(k);
              const scopes = k.scopes
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean);

              return (
                <div key={k.id} className={`ak-card${k.revoked ? " is-revoked" : ""}`}>
                  <div className="ak-card-top">
                    <div className="ak-card-identity">
                      <div className="ak-name-row">
                        <span className="ak-name">{k.name}</span>
                        <span className="ak-prefix">{k.key_prefix}…</span>
                        <Tag style={{ margin: 0, fontSize: "0.7rem" }}>{k.role}</Tag>
                        <span className={`ak-status-pill is-${st}`}>
                          {st === "active" ? "Active" : st === "revoked" ? "Revoked" : "Expired"}
                        </span>
                      </div>
                      <div className="ak-scopes-row">
                        {scopes.map((sc) => (
                          <span key={sc} className="ak-scope-chip">
                            {sc}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="ak-card-actions">
                      <Tooltip title="Edit">
                        <Button
                          size="small"
                          type="text"
                          icon={<Pencil size={13} />}
                          onClick={() => openEdit(k)}
                        />
                      </Tooltip>
                      <Tooltip title="Rotate secret">
                        <Button
                          size="small"
                          type="text"
                          icon={<RotateCw size={13} />}
                          onClick={() => handleRotate(k)}
                        />
                      </Tooltip>
                      <Button
                        size="small"
                        type="text"
                        onClick={() => handleRevokeToggle(k)}
                      >
                        {k.revoked ? "Enable" : "Revoke"}
                      </Button>
                      <Tooltip title="Delete">
                        <Button
                          size="small"
                          type="text"
                          danger
                          icon={<Trash2 size={13} />}
                          onClick={() => handleDelete(k)}
                        />
                      </Tooltip>
                    </div>
                  </div>

                  <div className="ak-meta-row">
                    <span>Created: {formatDateTime(k.created_at)}</span>
                    <span>Last used: {formatDateTime(k.last_used_at)}</span>
                    <span>Expires: {k.expires_at ? formatDateTime(k.expires_at) : "Never"}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </>
    );
  };

  const renderConfigTab = () => (
    <div className="ak-config-grid">
      {/* Go Backend Config */}
      <div className="ak-config-card">
        <div className="ak-config-card-header">
          <h3>
            <Server size={15} />
            Go Backend Configuration
          </h3>
          {!isLocalUser && (
            <Button
              size="small"
              type="text"
              icon={<RefreshCw size={13} className={isFetchingGoConfig ? "animate-spin" : ""} />}
              onClick={() => refetchGoConfig()}
            >
              Refresh
            </Button>
          )}
        </div>
        <div className="ak-kv-list">
          <div className="ak-kv-row">
            <span className="ak-kv-label">Go API Base</span>
            <span className="ak-kv-val">
              {effectiveGoBase}
              <Button size="small" type="text" icon={<Copy size={12} />} onClick={() => copyText(effectiveGoBase)} />
            </span>
          </div>
          <div className="ak-kv-row">
            <span className="ak-kv-label">Go MCP Endpoint</span>
            <span className="ak-kv-val">
              {effectiveGoMcp}
              <Button size="small" type="text" icon={<Copy size={12} />} onClick={() => copyText(effectiveGoMcp)} />
            </span>
          </div>
          <div className="ak-kv-row">
            <span className="ak-kv-label">Key Prefix</span>
            <span className="ak-kv-val">{goConfig?.prefix || "tomo_ak_"}</span>
          </div>
          <div className="ak-kv-row">
            <span className="ak-kv-label">Accepted Headers</span>
            <span className="ak-kv-val">
              {(goConfig?.accepted_headers || ["X-Api-Key", "X-Agent-Api-Key", "Authorization: Bearer <key>"]).join(" · ")}
            </span>
          </div>
          <div className="ak-kv-row">
            <span className="ak-kv-label">Scope Enforcement</span>
            <span className="ak-kv-val">
              {goConfig ? (goConfig.enforce_scopes ? "Enabled (strict)" : "Disabled (metadata only)") : "—"}
            </span>
          </div>
          <div className="ak-kv-row">
            <span className="ak-kv-label">Bootstrap Admin Key</span>
            <span className="ak-kv-val">
              {goConfig ? (goConfig.bootstrap_key_configured ? "Configured via env" : "Not set") : "—"}
            </span>
          </div>
          <div className="ak-kv-row">
            <span className="ak-kv-label">Default TTL / Max Keys</span>
            <span className="ak-kv-val">
              {goConfig
                ? `${goConfig.default_ttl_days === 0 ? "Never" : `${goConfig.default_ttl_days}d`} / ${goConfig.max_keys === 0 ? "Unlimited" : goConfig.max_keys}`
                : "—"}
            </span>
          </div>
        </div>
      </div>

      {/* Node Service Config */}
      <div className="ak-config-card">
        <div className="ak-config-card-header">
          <h3>
            <Terminal size={15} />
            Node Service Configuration (MCP / Translate / Yjs)
          </h3>
          <Button
            size="small"
            type="text"
            loading={nodeConfigLoading}
            icon={<RefreshCw size={13} />}
            onClick={() => void loadNodeConfig()}
          >
            Refresh
          </Button>
        </div>

        {nodeConfigError ? (
          <div className="ak-state-box is-error" style={{ padding: "12px" }}>
            <span>Node API unreachable ({resolveNodeApiBaseUrl()}): {nodeConfigError}</span>
          </div>
        ) : (
          <div className="ak-kv-list">
            <div className="ak-kv-row">
              <span className="ak-kv-label">Node MCP Endpoint</span>
              <span className="ak-kv-val">
                {effectiveNodeMcp}
                <Button size="small" type="text" icon={<Copy size={12} />} onClick={() => copyText(effectiveNodeMcp)} />
              </span>
            </div>
            <div className="ak-kv-row">
              <span className="ak-kv-label">Yjs WebSocket URL</span>
              <span className="ak-kv-val">
                {effectiveWsUrl}
                <Button size="small" type="text" icon={<Copy size={12} />} onClick={() => copyText(effectiveWsUrl)} />
              </span>
            </div>
            <div className="ak-kv-row">
              <span className="ak-kv-label">MCP Upfront Verify</span>
              <span className="ak-kv-val">
                {nodeConfig ? (nodeConfig.mcpVerifyEnabled ? "Enabled" : "Disabled") : "—"}
              </span>
            </div>
            <div className="ak-kv-row">
              <span className="ak-kv-label">Translate API Key Guard</span>
              <span className="ak-kv-val">
                {nodeConfig ? (nodeConfig.translateRequireApiKey ? "Required (scope: translate)" : "Public") : "—"}
              </span>
            </div>
            <div className="ak-kv-row">
              <span className="ak-kv-label">Verify Cache TTL</span>
              <span className="ak-kv-val">
                {nodeConfig ? `${nodeConfig.cacheTtlMs} ms (SHA-256)` : "—"}
              </span>
            </div>
            <div className="ak-kv-row">
              <span className="ak-kv-label">Default Node TOMO_API_KEY</span>
              <span className="ak-kv-val">
                {nodeConfig ? (nodeConfig.hasDefaultApiKey ? "Configured" : "Not set") : "—"}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Snippets */}
      <div className="ak-config-card">
        <div className="ak-config-card-header">
          <h3>
            <KeyRound size={15} />
            Client Integration Snippets
          </h3>
          {snippetPreviewKey && (
            <Button size="small" type="link" onClick={() => setSnippetPreviewKey("")}>
              Clear preview secret
            </Button>
          )}
        </div>
        <Tabs
          size="small"
          items={[
            {
              key: "mcp-http",
              label: "MCP Streamable HTTP",
              children: (
                <div className="ak-snippet-wrap">
                  <Button
                    size="small"
                    className="ak-snippet-copy"
                    icon={<Copy size={12} />}
                    onClick={() => copyText(mcpHttpSnippet, "Copied MCP HTTP config")}
                  >
                    Copy
                  </Button>
                  <pre className="ak-code-box">{mcpHttpSnippet}</pre>
                </div>
              ),
            },
            {
              key: "mcp-stdio",
              label: "Node MCP Stdio",
              children: (
                <div className="ak-snippet-wrap">
                  <Button
                    size="small"
                    className="ak-snippet-copy"
                    icon={<Copy size={12} />}
                    onClick={() => copyText(mcpStdioSnippet, "Copied Node MCP Stdio config")}
                  >
                    Copy
                  </Button>
                  <pre className="ak-code-box">{mcpStdioSnippet}</pre>
                </div>
              ),
            },
            {
              key: "curl",
              label: "cURL",
              children: (
                <div className="ak-snippet-wrap">
                  <Button
                    size="small"
                    className="ak-snippet-copy"
                    icon={<Copy size={12} />}
                    onClick={() => copyText(curlSnippet, "Copied cURL commands")}
                  >
                    Copy
                  </Button>
                  <pre className="ak-code-box">{curlSnippet}</pre>
                </div>
              ),
            },
            {
              key: "env",
              label: "Env Reference",
              children: (
                <div style={{ overflowX: "auto" }}>
                  <table className="ak-env-table">
                    <thead>
                      <tr>
                        <th>Variable</th>
                        <th>Service</th>
                        <th>Default</th>
                        <th>Description</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(goConfig?.env_vars || [
                        { name: "TOMO_ADMIN_API_KEY", service: "go", default_value: "", description: "Bootstrap admin API key on startup" },
                        { name: "API_KEY_DEFAULT_TTL_DAYS", service: "go", default_value: "0", description: "Default expiration in days (0 = never)" },
                        { name: "API_KEY_MAX_COUNT", service: "go", default_value: "100", description: "Max API keys in DB" },
                        { name: "API_KEY_ENFORCE_SCOPES", service: "go", default_value: "false", description: "Enforce per-route scope checks" },
                        { name: "TOMO_API_KEY", service: "node", default_value: "", description: "Default API key for Node MCP stdio/HTTP" },
                        { name: "NODE_API_KEY_VERIFY", service: "node", default_value: "true", description: "Verify API keys upfront on Node /mcp" },
                        { name: "NODE_TRANSLATE_REQUIRE_API_KEY", service: "node", default_value: "false", description: "Guard /translate with API key" },
                        { name: "NODE_API_KEY_CACHE_TTL_MS", service: "node", default_value: "30000", description: "SHA-256 verification cache TTL (ms)" },
                      ]).map((env) => (
                        <tr key={env.name}>
                          <td><code>{env.name}</code></td>
                          <td><Tag style={{ margin: 0 }}>{env.service}</Tag></td>
                          <td><code>{env.default_value || "—"}</code></td>
                          <td>{env.description}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ),
            },
          ]}
        />
      </div>
    </div>
  );

  const renderTestAndLocalTab = () => (
    <div className="ak-config-grid">
      <div className="ak-config-card">
        <div className="ak-config-card-header">
          <h3>
            <ShieldCheck size={15} />
            Verify API Key
          </h3>
        </div>
        <div className="ak-test-box">
          <Input.Password
            placeholder="Paste tomo_ak_... key to verify against Go backend"
            value={verifyInput}
            onChange={(e) => setVerifyInput(e.target.value)}
            onPressEnter={() => void handleVerify()}
          />
          <Button type="primary" loading={isVerifying} onClick={() => void handleVerify()}>
            Verify
          </Button>
        </div>

        {verifyResult && (
          <div className="ak-verify-result is-valid">
            <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 600, marginBottom: 6 }}>
              <CheckCircle2 size={15} color="#059669" />
              <span>Valid API Key — {verifyResult.name} ({verifyResult.key_prefix}…)</span>
            </div>
            <div>User: {verifyResult.email} · Role: {verifyResult.role}</div>
            <div>Scopes: {(verifyResult.scopes || []).join(", ") || "—"}</div>
            <div>Expires: {verifyResult.expires_at ? formatDateTime(verifyResult.expires_at) : "Never"}</div>
          </div>
        )}

        {verifyError && (
          <div className="ak-verify-result is-invalid">
            <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 600 }}>
              <XCircle size={15} />
              <span>{verifyError}</span>
            </div>
          </div>
        )}
      </div>

      <div className="ak-config-card">
        <div className="ak-config-card-header">
          <h3>
            <KeyRound size={15} />
            Local Agent API Key (X-Agent-Api-Key)
          </h3>
        </div>
        <div style={{ fontSize: "0.78rem", opacity: 0.75 }}>
          Stored locally in the Agent runtime config and sent as <code>X-Agent-Api-Key</code> on GemOps agent requests.
        </div>
        <div className="ak-test-box">
          <Input.Password
            placeholder="Optional local agent API key..."
            value={localAgentKeyInput}
            onChange={(e) => setLocalAgentKeyInput(e.target.value)}
          />
          <Button
            type="primary"
            onClick={() => {
              updateAgentConfig({ apiKey: localAgentKeyInput.trim() });
              message.success("Saved local Agent API Key");
            }}
          >
            Save
          </Button>
          <Button
            onClick={() => {
              setLocalAgentKeyInput("");
              updateAgentConfig({ apiKey: "" });
              message.success("Cleared local Agent API Key");
            }}
          >
            Clear
          </Button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="settings-section api-keys-section">
      <div className="ak-header">
        <div className="ak-header-title">
          <h2>API Keys</h2>
          {!isLocalUser && !isForbidden && keys.length > 0 && (
            <span className="ak-count-chip">
              {activeCount}/{keys.length} active
            </span>
          )}
        </div>
        <div className="ak-header-actions">
          <Button
            size="small"
            icon={<RefreshCw size={13} className={isFetchingKeys ? "animate-spin" : ""} />}
            onClick={() => {
              if (!isLocalUser) {
                void refetchKeys();
                void refetchGoConfig();
              }
              void loadNodeConfig();
            }}
          >
            Refresh
          </Button>
          {!isLocalUser && !isForbidden && (
            <Button
              size="small"
              type="primary"
              icon={<Plus size={13} />}
              onClick={() => setCreateOpen(true)}
            >
              Create API Key
            </Button>
          )}
        </div>
      </div>

      <Tabs
        defaultActiveKey="keys"
        items={[
          { key: "keys", label: "Keys", children: renderKeysTab() },
          { key: "config", label: "Configuration & Snippets", children: renderConfigTab() },
          { key: "test", label: "Test & Local", children: renderTestAndLocalTab() },
        ]}
      />

      {/* Create API Key Modal */}
      <Modal
        title="Create API Key"
        open={createOpen}
        onCancel={() => setCreateOpen(false)}
        onOk={() => void handleCreate()}
        confirmLoading={isCreating}
        okText="Create"
        width={460}
      >
        <div className="ak-modal-fields">
          <label>
            <span>Name</span>
            <Input
              placeholder="e.g. gemops-mcp-prod"
              value={createName}
              onChange={(e) => setCreateName(e.target.value)}
            />
          </label>
          <label>
            <span>Role</span>
            <Select
              value={createRole}
              onChange={setCreateRole}
              options={roleOptions.map((r) => ({ value: r, label: r }))}
            />
          </label>
          <label>
            <span>Scopes</span>
            <Select
              mode="multiple"
              value={createScopes}
              onChange={setCreateScopes}
              placeholder="Select scopes"
              options={scopeOptions.map((s) => ({
                value: s.key,
                label: `${s.key} — ${s.label}`,
              }))}
            />
          </label>
          <label>
            <span>Expiration</span>
            <Select
              value={createExpiryPreset}
              onChange={(v) => setCreateExpiryPreset(v)}
              options={[
                { value: "never", label: "Never (or server default)" },
                { value: "30", label: "30 days" },
                { value: "90", label: "90 days" },
                { value: "365", label: "365 days" },
                { value: "custom", label: "Custom days" },
              ]}
            />
          </label>
          {createExpiryPreset === "custom" && (
            <label>
              <span>Days until expiration</span>
              <InputNumber
                min={1}
                max={3650}
                value={createCustomDays}
                onChange={(v) => setCreateCustomDays(Number(v) || 30)}
                style={{ width: "100%" }}
              />
            </label>
          )}
        </div>
      </Modal>

      {/* Edit API Key Modal */}
      <Modal
        title={editingKey ? `Edit "${editingKey.name}"` : "Edit API Key"}
        open={Boolean(editingKey)}
        onCancel={() => setEditingKey(null)}
        onOk={() => void handleSaveEdit()}
        confirmLoading={isUpdating}
        okText="Save"
        width={460}
      >
        <div className="ak-modal-fields">
          <label>
            <span>Name</span>
            <Input value={editName} onChange={(e) => setEditName(e.target.value)} />
          </label>
          <label>
            <span>Role</span>
            <Select
              value={editRole}
              onChange={setEditRole}
              options={roleOptions.map((r) => ({ value: r, label: r }))}
            />
          </label>
          <label>
            <span>Scopes</span>
            <Select
              mode="multiple"
              value={editScopes}
              onChange={setEditScopes}
              options={scopeOptions.map((s) => ({
                value: s.key,
                label: `${s.key} — ${s.label}`,
              }))}
            />
          </label>
          <label>
            <span>Expiration</span>
            <Select
              value={editExpiryAction}
              onChange={setEditExpiryAction}
              options={[
                { value: "keep", label: "Keep current expiration" },
                { value: "never", label: "Clear expiration (Never)" },
                { value: "30", label: "Reset to 30 days from now" },
                { value: "90", label: "Reset to 90 days from now" },
                { value: "365", label: "Reset to 365 days from now" },
              ]}
            />
          </label>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <span style={{ fontSize: "0.8rem", fontWeight: 500 }}>Revoked</span>
            <Switch checked={editRevoked} onChange={setEditRevoked} />
          </div>
        </div>
      </Modal>

      {/* One-Time Secret Reveal Modal */}
      <Modal
        title={`API Key Ready — ${revealedKey?.name || ""}`}
        open={Boolean(revealedKey)}
        onCancel={() => setRevealedKey(null)}
        footer={[
          <Button
            key="snippets"
            onClick={() => {
              if (revealedKey) {
                setSnippetPreviewKey(revealedKey.secret);
                message.success("Applied to Configuration & Snippets");
              }
            }}
          >
            Use in Snippets
          </Button>,
          <Button
            key="agent"
            onClick={() => {
              if (revealedKey) {
                updateAgentConfig({ apiKey: revealedKey.secret });
                setLocalAgentKeyInput(revealedKey.secret);
                message.success("Applied to Local Agent API Key");
              }
            }}
          >
            Apply to Local Agent
          </Button>,
          <Button key="done" type="primary" onClick={() => setRevealedKey(null)}>
            Done
          </Button>,
        ]}
        width={520}
      >
        <div className="ak-secret-banner">
          Copy this API key now. For security, the full secret is shown only once and cannot be retrieved later.
        </div>
        <div className="ak-secret-box">
          <span>{revealedKey?.secret}</span>
          <Button
            size="small"
            icon={<Copy size={13} />}
            onClick={() => revealedKey && void copyText(revealedKey.secret, "Copied API key")}
          >
            Copy
          </Button>
        </div>
      </Modal>
    </div>
  );
}
