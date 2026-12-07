import { useEffect, useMemo, useState } from "react";
import { Button, Input, Modal, Popconfirm, Select, message } from "antd";
import {
  ArrowLeftRight,
  Copy,
  Download,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Terminal,
  Trash2,
} from "lucide-react";
import {
  AgyAccount,
  AgyUsageResponse,
  useActivateAgyAccountMutation,
  useDeleteAgyAccountMutation,
  useGetAgyUsageQuery,
  useLazyGetAgyAccountUsageQuery,
  useListAgyAccountsQuery,
  useReloadAgyAccountsMutation,
  useUpdateAgyAccountMutation,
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
  const [reloadAccounts, { isLoading: isReloading }] = useReloadAgyAccountsMutation();
  const [updateAccount, { isLoading: isUpdating }] = useUpdateAgyAccountMutation();
  const [activateAccount, { isLoading: isSwitching }] = useActivateAgyAccountMutation();
  const [deleteAccount] = useDeleteAgyAccountMutation();

  const [usageByAccount, setUsageByAccount] = useState<Record<string, AgyUsageResponse>>({});
  const [refreshingIds, setRefreshingIds] = useState<Record<string, boolean>>({});
  const [isRefreshingAll, setIsRefreshingAll] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [tierFilter, setTierFilter] = useState<TierFilter>("all");
  const [modelFilter, setModelFilter] = useState<ModelGroupFilter>("all");

  // Add account (Admin CLI guide) modal state
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [guideId, setGuideId] = useState("work");
  const [guideLabel, setGuideLabel] = useState("Work Google");

  // Edit metadata modal state
  const [editingAcc, setEditingAcc] = useState<AgyAccount | null>(null);
  const [editLabel, setEditLabel] = useState("");
  const [editEmail, setEditEmail] = useState("");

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

  const cliSnippet = useMemo(() => {
    const safeId = (guideId || "work").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "-") || "work";
    const safeLabel = (guideLabel || safeId).replace(/"/g, '\\"');
    return [
      "# 1. Tạo phiên agy trắng trơn (stash tài khoản hiện tại sang nơi tạm an toàn)",
      "sudo bash /opt/gemops/deploy/agy-account.sh new",
      "",
      "# 2. Đăng nhập Google trực tiếp qua bash bằng user gemops (xong gõ /quit hoặc Ctrl+D)",
      "sudo -iu gemops agy",
      "",
      "# 3. Lưu profile mới và khôi phục phiên gốc từ stash",
      `sudo bash /opt/gemops/deploy/agy-account.sh save ${safeId} --label "${safeLabel}" --activate`,
      "",
      "# (Nếu bỏ dở giữa chừng, hủy để khôi phục phiên cũ:)",
      "sudo bash /opt/gemops/deploy/agy-account.sh cancel",
    ].join("\n");
  }, [guideId, guideLabel]);

  const handleReload = async () => {
    try {
      await reloadAccounts().unwrap();
      message.success("Synced profiles from disk");
    } catch (err: unknown) {
      const msg = (err as { data?: { message?: string } })?.data?.message || "Failed to reload accounts";
      message.error(msg);
    }
  };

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

  const openEditModal = (acc: AgyAccount) => {
    setEditingAcc(acc);
    setEditLabel(acc.label || "");
    setEditEmail(acc.email || "");
  };

  const handleSaveEdit = async () => {
    if (!editingAcc) return;
    const label = editLabel.trim();
    const email = editEmail.trim();
    if (!label && !email) {
      message.warning("Nhập ít nhất Label hoặc Email để cập nhật.");
      return;
    }
    try {
      await updateAccount({
        id: editingAcc.id,
        label: label || undefined,
        email: email || undefined,
      }).unwrap();
      message.success(`Updated profile "${editingAcc.id}"`);
      setEditingAcc(null);
    } catch (err: unknown) {
      const msg = (err as { data?: { message?: string } })?.data?.message || "Update failed";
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
            Quản lý các profile tài khoản Google cho <code>agy</code> (được lưu qua <code>deploy/agy-account.sh</code>), kiểm tra quota và chuyển đổi nhanh.
          </p>
        </div>
      </div>

      {/* Top Toolbar */}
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
            onClick={() => setAddModalOpen(true)}
            title="Add Profile via Admin CLI"
          >
            Add Profile
          </Button>
          <Button
            icon={<RefreshCw size={14} className={isReloading ? "animate-spin" : ""} />}
            loading={isReloading}
            onClick={handleReload}
            title="Reload accounts.json from disk"
          >
            Sync
          </Button>
          <Button
            type="primary"
            icon={<RefreshCw size={14} className={isRefreshingAll ? "animate-spin" : ""} />}
            loading={isRefreshingAll}
            onClick={handleRefreshAll}
          >
            Refresh Quota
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
              <th>EMAIL / PROFILE</th>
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
                  Chưa có profile nào khớp bộ lọc. Nhấn <strong>Add Profile</strong> để xem 3 lệnh thêm tài khoản trên server, sau đó bấm <strong>Sync</strong>.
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
                        {acc.label && acc.label !== acc.id && (
                          <span className="agy-badge badge-free">{acc.label}</span>
                        )}
                        {credits !== undefined && (
                          <span className="agy-badge badge-warn">Credits: {credits}</span>
                        )}
                        {(acc.status === "error" || acc.status === "missing_auth") && (
                          <span className="agy-badge badge-err" title={acc.lastError || acc.status}>
                            {acc.status === "missing_auth" ? "No Auth" : "Error"}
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
                      <Button
                        size="small"
                        icon={<Pencil size={13} />}
                        title="Edit label / email"
                        onClick={() => openEditModal(acc)}
                      />
                      <Popconfirm
                        title={`Delete profile "${acc.id}"?`}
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

      {/* Add Profile via Admin CLI Modal */}
      <Modal
        title={
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <Terminal size={16} />
            <span>Thêm Profile AGY mới (Admin CLI qua SSH)</span>
          </span>
        }
        open={addModalOpen}
        onCancel={() => setAddModalOpen(false)}
        footer={[
          <Button
            key="copy"
            icon={<Copy size={14} />}
            onClick={() => {
              void navigator.clipboard.writeText(cliSnippet);
              message.success("Đã copy bộ lệnh Admin CLI");
            }}
          >
            Copy Commands
          </Button>,
          <Button
            key="sync"
            type="primary"
            icon={<RefreshCw size={14} />}
            loading={isReloading}
            onClick={async () => {
              await handleReload();
              setAddModalOpen(false);
            }}
          >
            Sync List
          </Button>,
        ]}
        width={620}
      >
        <p style={{ marginTop: 0, fontSize: 13, color: "var(--text-muted, #64748b)" }}>
          Đăng nhập trực tiếp trên server bằng <code>deploy/agy-account.sh</code> (stash phiên cũ → đăng nhập trắng qua bash → lưu profile). Sau khi lưu xong, bấm <strong>Sync List</strong>.
        </p>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 12 }}>
          <div>
            <div style={{ fontSize: 12, marginBottom: 4 }}>Profile ID (slug)</div>
            <Input
              placeholder="e.g. work, personal"
              value={guideId}
              onChange={(e) => setGuideId(e.target.value)}
            />
          </div>
          <div>
            <div style={{ fontSize: 12, marginBottom: 4 }}>Display Label</div>
            <Input
              placeholder="e.g. Work Google"
              value={guideLabel}
              onChange={(e) => setGuideLabel(e.target.value)}
            />
          </div>
        </div>

        <pre
          style={{
            margin: 0,
            padding: 12,
            borderRadius: 8,
            background: "rgba(15, 23, 42, 0.9)",
            color: "#e2e8f0",
            fontSize: 12,
            lineHeight: 1.55,
            overflowX: "auto",
          }}
        >
          {cliSnippet}
        </pre>
      </Modal>

      {/* Edit Profile Metadata Modal */}
      <Modal
        title={editingAcc ? `Edit Profile "${editingAcc.id}"` : "Edit Profile"}
        open={Boolean(editingAcc)}
        onCancel={() => setEditingAcc(null)}
        onOk={handleSaveEdit}
        confirmLoading={isUpdating}
        okText="Save"
        width={440}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 8 }}>
          <div>
            <div style={{ fontSize: 12, marginBottom: 4 }}>Display Label</div>
            <Input
              placeholder="e.g. Work Pro"
              value={editLabel}
              onChange={(e) => setEditLabel(e.target.value)}
            />
          </div>
          <div>
            <div style={{ fontSize: 12, marginBottom: 4 }}>Email</div>
            <Input
              placeholder="e.g. work@company.com"
              value={editEmail}
              onChange={(e) => setEditEmail(e.target.value)}
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}
