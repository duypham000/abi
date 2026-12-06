import { useEffect, useMemo, useState } from "react";
import { Button, Input, Modal, Popconfirm, Select, Tabs, message } from "antd";
import {
  ArrowLeftRight,
  Copy,
  Download,
  ExternalLink,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
} from "lucide-react";
import {
  AgyAccount,
  AgyUsageResponse,
  useActivateAgyAccountMutation,
  useCaptureAgyAccountMutation,
  useCompleteAgyLoginMutation,
  useDeleteAgyAccountMutation,
  useGetAgyUsageQuery,
  useImportAgyAccountMutation,
  useLazyGetAgyAccountUsageQuery,
  useListAgyAccountsQuery,
  useStartAgyLoginMutation,
} from "@/infrastructure/api/agentApi";
import "./AgyAccountsSection.scss";

type TierFilter = "all" | "pro" | "free" | "abnormal";
type ModelGroupFilter = "all" | "gemini" | "claude";

interface FlattenedBucket {
  key: string;
  label: string;
  pct: number;
  resetText: string;
  groupKind: "gemini" | "claude" | "other";
}

function inferTier(acc: AgyAccount, usage?: AgyUsageResponse): "pro" | "free" {
  const credits = usage?.credits?.remaining_credits;
  if (typeof credits === "number" && credits > 0) return "pro";
  const groups = usage?.quota?.groups || [];
  for (const g of groups) {
    if (/claude|gpt|pro/i.test(g.name || "")) return "pro";
    for (const b of g.buckets || []) {
      if (/claude|gpt/i.test(b.name || b.id || "")) return "pro";
    }
  }
  if (/pro/i.test(acc.label || "")) return "pro";
  return "free";
}

function formatResetTime(raw?: string): string {
  if (!raw) return "";
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) return raw;
  const diffMs = dt.getTime() - Date.now();
  if (diffMs <= 0) return "now";
  const totalMins = Math.floor(diffMs / 60000);
  const days = Math.floor(totalMins / (60 * 24));
  const hours = Math.floor((totalMins % (60 * 24)) / 60);
  const mins = totalMins % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

function flattenBuckets(usage?: AgyUsageResponse): FlattenedBucket[] {
  const groups = usage?.quota?.groups;
  if (!Array.isArray(groups)) return [];
  const out: FlattenedBucket[] = [];
  for (const g of groups) {
    for (const b of g.buckets || []) {
      const name = b.name || b.id || g.name || "Model";
      const win = b.window ? ` ${b.window}` : "";
      const label = `${name}${win}`.trim();
      const frac = typeof b.remaining_fraction === "number" ? b.remaining_fraction : 0;
      const pct = Math.max(0, Math.min(100, Math.round(frac * 100)));
      const kind: FlattenedBucket["groupKind"] = /claude|gpt/i.test(label)
        ? "claude"
        : /gemini/i.test(label)
          ? "gemini"
          : "other";
      out.push({
        key: `${g.name || "g"}-${b.id || b.name || out.length}`,
        label,
        pct,
        resetText: formatResetTime(b.reset_time),
        groupKind: kind,
      });
    }
  }
  return out;
}

function formatLastUsed(raw?: string): string {
  if (!raw) return "—";
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleString(undefined, {
    month: "numeric",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export default function AgyAccountsSection() {
  const { data, isLoading, isError, refetch } = useListAgyAccountsQuery(undefined, {
    refetchOnMountOrArgChange: 30,
  });
  const { data: activeUsage, refetch: refetchActiveUsage } = useGetAgyUsageQuery(undefined, {
    skip: !data?.activeAccountId,
  });
  const [fetchAccountUsage] = useLazyGetAgyAccountUsageQuery();
  const [activateAccount, { isLoading: isSwitching }] = useActivateAgyAccountMutation();
  const [deleteAccount] = useDeleteAgyAccountMutation();
  const [captureAccount, { isLoading: isCapturing }] = useCaptureAgyAccountMutation();
  const [importAccount, { isLoading: isImporting }] = useImportAgyAccountMutation();
  const [startLogin, { isLoading: isStartingLogin }] = useStartAgyLoginMutation();
  const [completeLogin, { isLoading: isCompletingLogin }] = useCompleteAgyLoginMutation();

  const [usageByAccount, setUsageByAccount] = useState<Record<string, AgyUsageResponse>>({});
  const [refreshingIds, setRefreshingIds] = useState<Record<string, boolean>>({});
  const [isRefreshingAll, setIsRefreshingAll] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [tierFilter, setTierFilter] = useState<TierFilter>("all");
  const [modelFilter, setModelFilter] = useState<ModelGroupFilter>("all");

  // Add account modal state
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [addTab, setAddTab] = useState("oauth");
  const [formId, setFormId] = useState("");
  const [formLabel, setFormLabel] = useState("");
  const [oauthLoginId, setOauthLoginId] = useState("");
  const [oauthUrl, setOauthUrl] = useState("");
  const [oauthCode, setOauthCode] = useState("");
  const [importJsonText, setImportJsonText] = useState("");

  useEffect(() => {
    if (data?.activeAccountId && activeUsage) {
      setUsageByAccount((prev) => ({
        ...prev,
        [data.activeAccountId]: activeUsage,
      }));
    }
  }, [data?.activeAccountId, activeUsage]);

  const accounts = useMemo(() => data?.accounts || [], [data?.accounts]);

  const counts = useMemo(() => {
    let pro = 0;
    let free = 0;
    let abnormal = 0;
    for (const acc of accounts) {
      const u = usageByAccount[acc.id];
      const tier = inferTier(acc, u);
      if (tier === "pro") pro++;
      else free++;
      if (acc.status === "error" || !acc.hasOAuthCreds || (u?.warnings && u.warnings.length > 0)) {
        abnormal++;
      }
    }
    return { all: accounts.length, pro, free, abnormal };
  }, [accounts, usageByAccount]);

  const filteredAccounts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return accounts.filter((acc) => {
      if (q) {
        const hay = `${acc.email || ""} ${acc.label || ""} ${acc.id}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      const u = usageByAccount[acc.id];
      const tier = inferTier(acc, u);
      const isAbnormal = acc.status === "error" || !acc.hasOAuthCreds || Boolean(u?.warnings?.length);
      if (tierFilter === "pro" && tier !== "pro") return false;
      if (tierFilter === "free" && tier !== "free") return false;
      if (tierFilter === "abnormal" && !isAbnormal) return false;
      return true;
    });
  }, [accounts, searchQuery, tierFilter, usageByAccount]);

  const handleRefreshOne = async (id: string) => {
    setRefreshingIds((prev) => ({ ...prev, [id]: true }));
    try {
      const res = await fetchAccountUsage(id, false).unwrap();
      setUsageByAccount((prev) => ({ ...prev, [id]: res }));
      message.success(`Updated quota for ${id}`);
    } catch (err: unknown) {
      const msg = (err as { data?: { message?: string } })?.data?.message || "Failed to check quota";
      message.error(`${id}: ${msg}`);
    } finally {
      setRefreshingIds((prev) => ({ ...prev, [id]: false }));
    }
  };

  const handleRefreshAll = async () => {
    if (!accounts.length) return;
    setIsRefreshingAll(true);
    try {
      for (const acc of accounts) {
        if (!acc.hasOAuthCreds) continue;
        setRefreshingIds((prev) => ({ ...prev, [acc.id]: true }));
        try {
          const res = await fetchAccountUsage(acc.id, false).unwrap();
          setUsageByAccount((prev) => ({ ...prev, [acc.id]: res }));
        } catch {
          // Continue refreshing remaining accounts
        } finally {
          setRefreshingIds((prev) => ({ ...prev, [acc.id]: false }));
        }
      }
      message.success("Refreshed quota for all accounts");
    } finally {
      setIsRefreshingAll(false);
    }
  };

  const handleSwitch = async (acc: AgyAccount, force = false) => {
    try {
      const res = await activateAccount({ id: acc.id, force }).unwrap();
      message.success(
        `Switched to ${res.activeAccount.email || res.activeAccount.id}${res.processRestarted ? " (restarted ACP)" : ""}`
      );
      void refetchActiveUsage();
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      if (status === 409 && !force) {
        Modal.confirm({
          title: "Active AI turn in progress",
          content: "Đang có prompt chạy trên tài khoản cũ. Bạn có muốn hủy turn hiện tại và đổi tài khoản ngay không?",
          okText: "Force Switch",
          okType: "danger",
          onOk: () => handleSwitch(acc, true),
        });
        return;
      }
      const msg = (err as { data?: { message?: string } })?.data?.message || "Failed to switch account";
      message.error(msg);
    }
  };

  const handleDelete = async (acc: AgyAccount) => {
    try {
      await deleteAccount({ id: acc.id, force: acc.active }).unwrap();
      message.success(`Deleted account ${acc.id}`);
    } catch (err: unknown) {
      const msg = (err as { data?: { message?: string } })?.data?.message || "Delete failed";
      message.error(msg);
    }
  };

  const handleStartOAuth = async () => {
    try {
      const res = await startLogin({ id: formId.trim(), label: formLabel.trim() }).unwrap();
      setOauthLoginId(res.loginId);
      setOauthUrl(res.authUrl || "");
      message.info("Open the Google URL, sign in, and paste the authorization code.");
    } catch (err: unknown) {
      const msg = (err as { data?: { message?: string } })?.data?.message || "Failed to start Google login";
      message.error(msg);
    }
  };

  const handleCompleteOAuth = async () => {
    if (!oauthLoginId || !oauthCode.trim()) return;
    try {
      const res = await completeLogin({
        loginId: oauthLoginId,
        code: oauthCode.trim(),
        activate: true,
      }).unwrap();
      message.success(`Logged in as ${res.account?.email || res.accountId}`);
      setAddModalOpen(false);
      setOauthLoginId("");
      setOauthUrl("");
      setOauthCode("");
      setFormId("");
      setFormLabel("");
    } catch (err: unknown) {
      const msg = (err as { data?: { message?: string } })?.data?.message || "Failed to complete login";
      message.error(msg);
    }
  };

  const handleImportJson = async () => {
    try {
      const parsed = JSON.parse(importJsonText || "{}");
      await importAccount({
        id: formId.trim() || undefined,
        label: formLabel.trim() || undefined,
        oauthCreds: parsed,
        activate: accounts.length === 0,
      }).unwrap();
      message.success("Imported OAuth account");
      setAddModalOpen(false);
      setImportJsonText("");
      setFormId("");
      setFormLabel("");
    } catch (err: unknown) {
      const msg = (err as { message?: string; data?: { message?: string } })?.data?.message ||
        (err as { message?: string })?.message ||
        "Invalid OAuth JSON";
      message.error(msg);
    }
  };

  const handleCaptureHost = async () => {
    try {
      const res = await captureAccount({
        id: formId.trim() || undefined,
        label: formLabel.trim() || undefined,
        activate: true,
      }).unwrap();
      message.success(`Captured host account ${res.account.email || res.account.id}`);
      setAddModalOpen(false);
      setFormId("");
      setFormLabel("");
    } catch (err: unknown) {
      const msg = (err as { data?: { message?: string } })?.data?.message || "Failed to capture host auth";
      message.error(msg);
    }
  };

  const handleExportMetadata = () => {
    const blob = new Blob([JSON.stringify(accounts, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "agy-accounts-export.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="settings-section agy-accounts-section">
      <div className="settings-section-header">
        <div>
          <h2>AGY Google Accounts &amp; Quota</h2>
          <p className="settings-section-desc">
            Quản lý nhiều tài khoản Google OAuth cho <code>agy</code>, kiểm tra quota còn lại và chuyển đổi nhanh qua API.
          </p>
        </div>
      </div>

      {/* Top Toolbar (matching reference screenshot) */}
      <div className="agy-toolbar">
        <div className="agy-search-box">
          <Search size={14} />
          <input
            type="text"
            placeholder="Search email, name, id..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>

        <div className="agy-filter-pills">
          <button
            type="button"
            className={`agy-pill${tierFilter === "all" ? " active" : ""}`}
            onClick={() => setTierFilter("all")}
          >
            All <span className="pill-count">{counts.all}</span>
          </button>
          <button
            type="button"
            className={`agy-pill${tierFilter === "pro" ? " active" : ""}`}
            onClick={() => setTierFilter("pro")}
          >
            PRO <span className="pill-count">{counts.pro}</span>
          </button>
          <button
            type="button"
            className={`agy-pill${tierFilter === "free" ? " active" : ""}`}
            onClick={() => setTierFilter("free")}
          >
            FREE <span className="pill-count">{counts.free}</span>
          </button>
          <button
            type="button"
            className={`agy-pill pill-danger${tierFilter === "abnormal" ? " active" : ""}`}
            onClick={() => setTierFilter("abnormal")}
          >
            Abnormal <span className="pill-count">{counts.abnormal}</span>
          </button>
        </div>

        <div className="agy-toolbar-actions">
          <Button
            icon={<Plus size={14} />}
            onClick={() => {
              setAddTab("oauth");
              setAddModalOpen(true);
            }}
            title="Add Account"
          >
            Add
          </Button>
          <Button
            type="primary"
            icon={<RefreshCw size={14} className={isRefreshingAll ? "animate-spin" : ""} />}
            loading={isRefreshingAll}
            onClick={handleRefreshAll}
          >
            Refresh All
          </Button>
          <Button
            icon={<Upload size={14} />}
            onClick={() => {
              setAddTab("import");
              setAddModalOpen(true);
            }}
          >
            Import
          </Button>
          <Button icon={<Download size={14} />} onClick={handleExportMetadata} disabled={!accounts.length}>
            Export
          </Button>
        </div>
      </div>

      {/* Accounts Table */}
      <div className="agy-table-wrap">
        <table className="agy-table">
          <thead>
            <tr>
              <th>EMAIL</th>
              <th>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span>MODEL QUOTA</span>
                  <Select
                    size="small"
                    value={modelFilter}
                    onChange={(v) => setModelFilter(v)}
                    style={{ width: 120 }}
                    options={[
                      { value: "all", label: "All Models" },
                      { value: "gemini", label: "Gemini" },
                      { value: "claude", label: "Claude / GPT" },
                    ]}
                  />
                </div>
              </th>
              <th>LAST USED</th>
              <th>ACTIONS</th>
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={4} style={{ textAlign: "center", padding: 24 }}>
                  Loading accounts...
                </td>
              </tr>
            )}
            {isError && (
              <tr>
                <td colSpan={4} style={{ textAlign: "center", padding: 24, color: "#dc2626" }}>
                  Không thể kết nối tới <code>/api/v1/agent/agy/accounts</code>. Kiểm tra cấu hình <code>GEMOPS_BASE_URL</code> hoặc <code>gemops-agent</code>.{" "}
                  <Button size="small" onClick={() => refetch()}>
                    Retry
                  </Button>
                </td>
              </tr>
            )}
            {!isLoading && !isError && filteredAccounts.length === 0 && (
              <tr>
                <td colSpan={4} style={{ textAlign: "center", padding: 28, color: "var(--text-muted, #64748b)" }}>
                  Chưa có tài khoản nào khớp bộ lọc. Nhấn <strong>Add</strong> để đăng nhập Google hoặc Import OAuth JSON.
                </td>
              </tr>
            )}
            {filteredAccounts.map((acc) => {
              const usage = usageByAccount[acc.id];
              const tier = inferTier(acc, usage);
              const buckets = flattenBuckets(usage).filter((b) =>
                modelFilter === "all" ? true : b.groupKind === modelFilter
              );
              const credits = usage?.credits?.remaining_credits;
              const isRowRefreshing = Boolean(refreshingIds[acc.id]);

              return (
                <tr key={acc.id} className={acc.active ? "is-active" : ""}>
                  <td>
                    <div className="agy-email-cell">
                      <div className="agy-email-top">
                        <span className={`agy-email-text${acc.active ? " is-active-email" : ""}`}>
                          {acc.email || acc.label || acc.id}
                        </span>
                        <button
                          type="button"
                          className="agy-icon-btn"
                          title="Copy email / id"
                          onClick={() => {
                            void navigator.clipboard.writeText(acc.email || acc.id);
                            message.success("Copied");
                          }}
                        >
                          <Copy size={13} />
                        </button>
                      </div>
                      <div className="agy-badges">
                        {acc.active && <span className="agy-badge badge-active">ACTIVE</span>}
                        <span className={`agy-badge ${tier === "pro" ? "badge-pro" : "badge-free"}`}>
                          {tier.toUpperCase()}
                        </span>
                        <span className="agy-badge badge-free">{acc.id}</span>
                        {credits !== undefined && (
                          <span className="agy-badge badge-warn">Credits: {credits}</span>
                        )}
                        {acc.status === "error" && (
                          <span className="agy-badge badge-err" title={acc.lastError}>
                            Error
                          </span>
                        )}
                      </div>
                    </div>
                  </td>

                  <td className="agy-quota-cell">
                    {acc.lastError ? (
                      <div className="agy-quota-error">
                        <span>{acc.lastError}</span>
                      </div>
                    ) : buckets.length > 0 ? (
                      <div className="agy-quota-grid">
                        {buckets.map((b) => {
                          const cls = b.pct <= 15 ? "is-low" : b.pct <= 40 ? "is-warn" : "";
                          return (
                            <div key={b.key} className={`agy-quota-pill ${cls}`}>
                              <div className="agy-quota-fill" style={{ width: `${b.pct}%` }} />
                              <span className="agy-quota-name" title={b.label}>
                                {b.label}
                              </span>
                              <span className="agy-quota-meta">
                                {b.resetText && <span className="agy-quota-reset">{b.resetText}</span>}
                                <span className="agy-quota-pct">{b.pct}%</span>
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    ) : usage?.warnings?.length ? (
                      <div className="agy-quota-error" title={usage.warnings.join("\n")}>
                        <span>{usage.warnings[0]}</span>
                      </div>
                    ) : (
                      <span className="agy-quota-empty">Nhấn Refresh để kiểm tra quota</span>
                    )}
                  </td>

                  <td style={{ whiteSpace: "nowrap", fontSize: "0.78rem", color: "var(--text-muted, #64748b)" }}>
                    {formatLastUsed(acc.lastUsedAt || acc.updatedAt)}
                  </td>

                  <td>
                    <div className="agy-actions-cell">
                      <Button
                        size="small"
                        type={acc.active ? "default" : "primary"}
                        disabled={acc.active || !acc.hasOAuthCreds || isSwitching}
                        icon={<ArrowLeftRight size={13} />}
                        onClick={() => handleSwitch(acc)}
                      >
                        {acc.active ? "Active" : "Switch"}
                      </Button>
                      <Button
                        size="small"
                        loading={isRowRefreshing}
                        disabled={!acc.hasOAuthCreds}
                        icon={<RefreshCw size={13} />}
                        onClick={() => handleRefreshOne(acc.id)}
                      >
                        Refresh
                      </Button>
                      <Popconfirm
                        title={`Delete account "${acc.id}"?`}
                        okText="Delete"
                        okType="danger"
                        onConfirm={() => handleDelete(acc)}
                      >
                        <Button size="small" danger icon={<Trash2 size={13} />} />
                      </Popconfirm>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Add Account Modal */}
      <Modal
        title="Add AGY Google Account"
        open={addModalOpen}
        onCancel={() => setAddModalOpen(false)}
        footer={null}
        width={560}
      >
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 12 }}>
          <div>
            <div style={{ fontSize: 12, marginBottom: 4 }}>Account ID (slug, optional)</div>
            <Input
              placeholder="e.g. work, personal"
              value={formId}
              onChange={(e) => setFormId(e.target.value)}
            />
          </div>
          <div>
            <div style={{ fontSize: 12, marginBottom: 4 }}>Display Label (optional)</div>
            <Input
              placeholder="e.g. Work Google"
              value={formLabel}
              onChange={(e) => setFormLabel(e.target.value)}
            />
          </div>
        </div>

        <Tabs
          activeKey={addTab}
          onChange={setAddTab}
          items={[
            {
              key: "oauth",
              label: "Google OAuth Login",
              children: (
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <Button type="primary" loading={isStartingLogin} onClick={handleStartOAuth}>
                    1. Start Google Login
                  </Button>
                  {oauthUrl && (
                    <div style={{ padding: 10, borderRadius: 8, background: "rgba(37,99,235,0.06)", fontSize: 12 }}>
                      <div style={{ marginBottom: 6, fontWeight: 600 }}>Mở link đăng nhập Google:</div>
                      <a href={oauthUrl} target="_blank" rel="noreferrer" style={{ wordBreak: "break-all" }}>
                        {oauthUrl} <ExternalLink size={12} style={{ display: "inline" }} />
                      </a>
                    </div>
                  )}
                  {oauthLoginId && (
                    <div style={{ display: "flex", gap: 8 }}>
                      <Input
                        placeholder="Dán authorization code từ Google..."
                        value={oauthCode}
                        onChange={(e) => setOauthCode(e.target.value)}
                      />
                      <Button
                        type="primary"
                        loading={isCompletingLogin}
                        disabled={!oauthCode.trim()}
                        onClick={handleCompleteOAuth}
                      >
                        2. Complete
                      </Button>
                    </div>
                  )}
                </div>
              ),
            },
            {
              key: "import",
              label: "Import oauth_creds.json",
              children: (
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <Input.TextArea
                    rows={5}
                    placeholder='{"access_token":"...","refresh_token":"...","id_token":"..."}'
                    value={importJsonText}
                    onChange={(e) => setImportJsonText(e.target.value)}
                  />
                  <Button type="primary" loading={isImporting} onClick={handleImportJson}>
                    Import OAuth JSON
                  </Button>
                </div>
              ),
            },
            {
              key: "capture",
              label: "Capture Host Auth",
              children: (
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <p style={{ margin: 0, fontSize: 13 }}>
                    Snapshot tài khoản đang đăng nhập sẵn trong <code>~/.gemini</code> trên máy chủ chạy <code>gemops-agent</code>.
                  </p>
                  <Button type="primary" loading={isCapturing} onClick={handleCaptureHost}>
                    Capture Current Host Account
                  </Button>
                </div>
              ),
            },
          ]}
        />
      </Modal>
    </div>
  );
}
