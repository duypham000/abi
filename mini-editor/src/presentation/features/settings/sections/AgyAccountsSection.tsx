import { useEffect, useMemo, useState } from "react";
import { Button, Dropdown, Input, Modal, Tooltip, message } from "antd";
import type { MenuProps } from "antd";
import {
  Check,
  Copy,
  MoreHorizontal,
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

interface QuotaRow {
  key: string;
  label: string;
  pct: number;
  resetText: string;
}

interface QuotaGroupView {
  key: string;
  name: string;
  rows: QuotaRow[];
}

function formatResetTime(raw?: string): string {
  if (!raw) return "";
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) return raw;
  const diffMs = dt.getTime() - Date.now();
  if (diffMs <= 0) return "";
  const totalMins = Math.floor(diffMs / 60000);
  const days = Math.floor(totalMins / (60 * 24));
  const hours = Math.floor((totalMins % (60 * 24)) / 60);
  const mins = totalMins % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

function formatBucketLabel(name?: string, window?: string, id?: string): string {
  const n = (name || "").trim();
  const w = (window || "").trim();
  if (n && w && !n.toLowerCase().includes(w.toLowerCase())) {
    return `${n} (${w})`;
  }
  return n || (w ? `${w} limit` : id || "Limit");
}

function buildQuotaGroups(usage?: AgyUsageResponse): QuotaGroupView[] {
  const groups = usage?.quota?.groups;
  if (!Array.isArray(groups)) return [];
  const out: QuotaGroupView[] = [];
  for (let gi = 0; gi < groups.length; gi++) {
    const g = groups[gi];
    const buckets = g.buckets || [];
    if (!buckets.length) continue;
    const rows: QuotaRow[] = buckets.map((b, bi) => {
      const frac = typeof b.remaining_fraction === "number" ? b.remaining_fraction : 0;
      return {
        key: `${gi}-${b.id || b.name || bi}`,
        label: formatBucketLabel(b.name, b.window, b.id),
        pct: Math.max(0, Math.min(100, Math.round(frac * 100))),
        resetText: formatResetTime(b.reset_time),
      };
    });
    out.push({
      key: `${g.name || "group"}-${gi}`,
      name: g.name || "Models",
      rows,
    });
  }
  return out;
}

function QuotaRing({ pct, level }: { pct: number; level: "is-ok" | "is-warn" | "is-low" }) {
  const size = 18;
  const stroke = 2.2;
  const r = (size - stroke) / 2;
  const circumference = 2 * Math.PI * r;
  const offset = circumference * (1 - pct / 100);
  return (
    <svg
      className={`agy-quota-ring ${level}`}
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      aria-hidden="true"
    >
      <circle
        className="agy-quota-ring-track"
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        strokeWidth={stroke}
      />
      <circle
        className="agy-quota-ring-fill"
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        strokeWidth={stroke}
        strokeDasharray={circumference}
        strokeDashoffset={offset}
        strokeLinecap="round"
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
    </svg>
  );
}

function getInitials(acc: AgyAccount): string {
  const src = (acc.label || acc.email || acc.id || "A").trim();
  const parts = src.split(/[\s@._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return src.slice(0, 2).toUpperCase();
}

export default function AgyAccountsSection() {
  const { data, isLoading, isError, refetch } = useListAgyAccountsQuery(undefined, {
    refetchOnMountOrArgChange: 30,
  });
  const { data: activeUsage, refetch: refetchActiveUsage } = useGetAgyUsageQuery(undefined, {
    skip: !data?.activeAccountId,
  });

  const [fetchAccountUsage] = useLazyGetAgyAccountUsageQuery();
  const [reloadAccounts] = useReloadAgyAccountsMutation();
  const [updateAccount, { isLoading: isUpdating }] = useUpdateAgyAccountMutation();
  const [activateAccount, { isLoading: isSwitching }] = useActivateAgyAccountMutation();
  const [deleteAccount] = useDeleteAgyAccountMutation();

  const [usageByAccount, setUsageByAccount] = useState<Record<string, AgyUsageResponse>>({});
  const [refreshingIds, setRefreshingIds] = useState<Record<string, boolean>>({});
  const [isRefreshingAll, setIsRefreshingAll] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  // Add Profile (Admin CLI) modal
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [guideId, setGuideId] = useState("work");
  const [guideLabel, setGuideLabel] = useState("Work");

  // Edit Profile modal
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

  const filteredAccounts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return accounts;
    return accounts.filter((acc) =>
      `${acc.email || ""} ${acc.label || ""} ${acc.id}`.toLowerCase().includes(q)
    );
  }, [accounts, searchQuery]);

  const cliSnippet = useMemo(() => {
    const safeId = (guideId || "work").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "-") || "work";
    const safeLabel = (guideLabel || safeId).replace(/"/g, '\\"');
    return [
      "# 1. Tạo phiên trắng trơn (stash phiên cũ an toàn)",
      "sudo bash /opt/gemops/deploy/agy-account.sh new",
      "",
      "# 2. Đăng nhập Google qua bash (xong gõ /quit)",
      "sudo -iu gemops agy",
      "",
      "# 3. Lưu profile mới và khôi phục stash",
      `sudo bash /opt/gemops/deploy/agy-account.sh save ${safeId} --label "${safeLabel}" --activate`,
    ].join("\n");
  }, [guideId, guideLabel]);

  const handleRefreshOne = async (id: string) => {
    setRefreshingIds((prev) => ({ ...prev, [id]: true }));
    try {
      const res = await fetchAccountUsage(id, false).unwrap();
      setUsageByAccount((prev) => ({ ...prev, [id]: res }));
    } catch (err: unknown) {
      const msg = (err as { data?: { message?: string } })?.data?.message || "Không thể kiểm tra quota";
      message.error(`${id}: ${msg}`);
    } finally {
      setRefreshingIds((prev) => ({ ...prev, [id]: false }));
    }
  };

  // Unified Refresh: syncs accounts.json from disk, then refreshes quota for ready profiles.
  const handleSyncAndRefreshAll = async () => {
    setIsRefreshingAll(true);
    try {
      const reloaded = await reloadAccounts().unwrap();
      const latest = reloaded.accounts || accounts;
      for (const acc of latest) {
        if (!acc.hasOAuthCreds) continue;
        setRefreshingIds((prev) => ({ ...prev, [acc.id]: true }));
        try {
          const res = await fetchAccountUsage(acc.id, false).unwrap();
          setUsageByAccount((prev) => ({ ...prev, [acc.id]: res }));
        } catch {
          // Keep refreshing remaining profiles
        } finally {
          setRefreshingIds((prev) => ({ ...prev, [acc.id]: false }));
        }
      }
      message.success("Đã đồng bộ danh sách và cập nhật quota");
    } catch (err: unknown) {
      const msg = (err as { data?: { message?: string } })?.data?.message || "Đồng bộ thất bại";
      message.error(msg);
    } finally {
      setIsRefreshingAll(false);
    }
  };

  const handleSwitch = async (acc: AgyAccount, force = false) => {
    try {
      const res = await activateAccount({ id: acc.id, force }).unwrap();
      message.success(`Đã chuyển sang ${res.activeAccount.label || res.activeAccount.id}`);
      void refetchActiveUsage();
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      if (status === 409 && !force) {
        Modal.confirm({
          title: "Đang có phiên AI chạy",
          content: "Hủy lượt hiện tại và chuyển sang profile mới ngay?",
          okText: "Force Switch",
          okType: "danger",
          onOk: () => handleSwitch(acc, true),
        });
        return;
      }
      const msg = (err as { data?: { message?: string } })?.data?.message || "Chuyển profile thất bại";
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
      message.warning("Nhập ít nhất Label hoặc Email");
      return;
    }
    try {
      await updateAccount({
        id: editingAcc.id,
        label: label || undefined,
        email: email || undefined,
      }).unwrap();
      message.success(`Đã cập nhật "${editingAcc.id}"`);
      setEditingAcc(null);
    } catch (err: unknown) {
      const msg = (err as { data?: { message?: string } })?.data?.message || "Cập nhật thất bại";
      message.error(msg);
    }
  };

  const confirmDelete = (acc: AgyAccount) => {
    Modal.confirm({
      title: `Xoá profile "${acc.label || acc.id}"?`,
      content: acc.active
        ? "Profile này đang hoạt động. Xoá sẽ ngắt liên kết profile đang dùng."
        : "Thao tác này sẽ xoá thư mục credential đã lưu trên server.",
      okText: "Xoá",
      okType: "danger",
      cancelText: "Hủy",
      onOk: async () => {
        try {
          await deleteAccount({ id: acc.id, force: acc.active }).unwrap();
          message.success(`Đã xoá "${acc.id}"`);
        } catch (err: unknown) {
          const msg = (err as { data?: { message?: string } })?.data?.message || "Xoá thất bại";
          message.error(msg);
        }
      },
    });
  };

  const buildRowMenu = (acc: AgyAccount): MenuProps["items"] => [
    {
      key: "edit",
      label: "Sửa tên / email",
      icon: <Pencil size={13} />,
      onClick: () => openEditModal(acc),
    },
    {
      key: "copy",
      label: "Copy ID / Email",
      icon: <Copy size={13} />,
      onClick: () => {
        void navigator.clipboard.writeText(acc.email || acc.id);
        message.success("Đã copy");
      },
    },
    { type: "divider" },
    {
      key: "delete",
      label: "Xoá profile",
      icon: <Trash2 size={13} />,
      danger: true,
      onClick: () => confirmDelete(acc),
    },
  ];

  return (
    <div className="settings-section agy-accounts-section">
      {/* Compact Header */}
      <div className="agy-header">
        <div className="agy-header-title">
          <h2>AGY Profiles</h2>
          {accounts.length > 0 && <span className="agy-count-chip">{accounts.length}</span>}
        </div>
        <div className="agy-header-actions">
          <Tooltip title="Đồng bộ từ disk & làm mới quota">
            <Button
              size="small"
              icon={<RefreshCw size={13} className={isRefreshingAll ? "animate-spin" : ""} />}
              loading={isRefreshingAll}
              onClick={handleSyncAndRefreshAll}
            >
              Refresh
            </Button>
          </Tooltip>
          <Button
            size="small"
            type="primary"
            icon={<Plus size={13} />}
            onClick={() => setAddModalOpen(true)}
          >
            Add Profile
          </Button>
        </div>
      </div>

      {/* Show search only when list grows beyond 4 profiles */}
      {accounts.length > 4 && (
        <div className="agy-search">
          <Search size={14} />
          <input
            type="text"
            placeholder="Tìm theo tên, email hoặc id..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
      )}

      {/* States */}
      {isLoading && <div className="agy-state-box">Đang tải danh sách profile...</div>}

      {isError && (
        <div className="agy-state-box is-error">
          <span>Không thể kết nối tới <code>gemops-agent</code>.</span>
          <Button size="small" onClick={() => refetch()}>
            Thử lại
          </Button>
        </div>
      )}

      {!isLoading && !isError && filteredAccounts.length === 0 && (
        <div className="agy-state-box">
          <span>
            {accounts.length === 0
              ? "Chưa có profile nào. Bấm Add Profile để thêm tài khoản qua bash script."
              : "Không tìm thấy profile phù hợp."}
          </span>
        </div>
      )}

      {/* Clean Card List */}
      {!isLoading && !isError && filteredAccounts.length > 0 && (
        <div className="agy-profile-list">
          {filteredAccounts.map((acc) => {
            const usage = usageByAccount[acc.id];
            const quotaGroups = buildQuotaGroups(usage);
            const credits = usage?.credits?.remaining_credits;
            const isRowRefreshing = Boolean(refreshingIds[acc.id]);
            const displayTitle = acc.label || acc.email || acc.id;
            const subParts = [
              acc.email && acc.email !== displayTitle ? acc.email : "",
              `@${acc.id}`,
            ].filter(Boolean);

            return (
              <div
                key={acc.id}
                className={`agy-profile-card${acc.active ? " is-active" : ""}`}
              >
                <div className="agy-card-main">
                  <div className={`agy-avatar${acc.active ? " is-active" : ""}`}>
                    {getInitials(acc)}
                  </div>

                  <div className="agy-identity">
                    <div className="agy-name-row">
                      <span className="agy-name">{displayTitle}</span>
                      {acc.active && (
                        <span className="agy-status-dot is-active">
                          <Check size={11} /> Active
                        </span>
                      )}
                      {(!acc.hasOAuthCreds || acc.status === "missing_auth") && (
                        <span className="agy-status-dot is-error">No Auth</span>
                      )}
                      {acc.status === "error" && (
                        <span className="agy-status-dot is-error" title={acc.lastError}>
                          Error
                        </span>
                      )}
                      {typeof credits === "number" && credits > 0 && (
                        <span className="agy-credit-chip">{credits} credits</span>
                      )}
                    </div>
                    <div className="agy-sub-row">{subParts.join(" · ")}</div>
                  </div>

                  <div className="agy-card-actions">
                    {!acc.active && (
                      <Button
                        size="small"
                        type="primary"
                        disabled={!acc.hasOAuthCreds || isSwitching}
                        onClick={() => handleSwitch(acc)}
                      >
                        Switch
                      </Button>
                    )}
                    <Tooltip title="Kiểm tra quota">
                      <Button
                        size="small"
                        type="text"
                        loading={isRowRefreshing}
                        disabled={!acc.hasOAuthCreds}
                        icon={<RefreshCw size={13} />}
                        onClick={() => handleRefreshOne(acc.id)}
                      />
                    </Tooltip>
                    <Dropdown menu={{ items: buildRowMenu(acc) }} trigger={["click"]} placement="bottomRight">
                      <Button size="small" type="text" icon={<MoreHorizontal size={15} />} />
                    </Dropdown>
                  </div>
                </div>

                {/* Grouped Usage List with Circular Progress Rings */}
                {acc.lastError ? (
                  <div className="agy-card-alert">{acc.lastError}</div>
                ) : quotaGroups.length > 0 ? (
                  <div className="agy-usage-panel">
                    {quotaGroups.map((group) => (
                      <div key={group.key} className="agy-usage-group">
                        <div className="agy-usage-group-title">{group.name}</div>
                        <div className="agy-usage-rows">
                          {group.rows.map((row) => {
                            const level =
                              row.pct <= 15 ? "is-low" : row.pct <= 40 ? "is-warn" : "is-ok";
                            return (
                              <div key={row.key} className="agy-usage-row">
                                <div className="agy-usage-row-left">
                                  <span className="agy-usage-limit">{row.label}</span>
                                  {row.resetText && row.pct < 100 && (
                                    <span className="agy-usage-reset">
                                      Resets in {row.resetText}
                                    </span>
                                  )}
                                </div>
                                <div className="agy-usage-row-right">
                                  <span className={`agy-usage-pct ${level}`}>{row.pct}% left</span>
                                  <QuotaRing pct={row.pct} level={level} />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : usage?.warnings?.length ? (
                  <div className="agy-card-alert" title={usage.warnings.join("\n")}>
                    {usage.warnings[0]}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      {/* Add Profile Modal (Admin CLI 3-step) */}
      <Modal
        title={
          <span className="agy-modal-title">
            <Terminal size={15} />
            <span>Thêm Profile AGY (Admin CLI)</span>
          </span>
        }
        open={addModalOpen}
        onCancel={() => setAddModalOpen(false)}
        footer={[
          <Button
            key="copy"
            icon={<Copy size={13} />}
            onClick={() => {
              void navigator.clipboard.writeText(cliSnippet);
              message.success("Đã copy bộ lệnh");
            }}
          >
            Copy
          </Button>,
          <Button
            key="sync"
            type="primary"
            icon={<RefreshCw size={13} />}
            loading={isRefreshingAll}
            onClick={async () => {
              await handleSyncAndRefreshAll();
              setAddModalOpen(false);
            }}
          >
            Đã lưu xong — Sync
          </Button>,
        ]}
        width={560}
      >
        <div className="agy-modal-fields">
          <label>
            <span>Profile ID</span>
            <Input
              placeholder="work"
              value={guideId}
              onChange={(e) => setGuideId(e.target.value)}
            />
          </label>
          <label>
            <span>Label</span>
            <Input
              placeholder="Work"
              value={guideLabel}
              onChange={(e) => setGuideLabel(e.target.value)}
            />
          </label>
        </div>
        <pre className="agy-cli-box">{cliSnippet}</pre>
      </Modal>

      {/* Edit Profile Modal */}
      <Modal
        title={editingAcc ? `Sửa profile "${editingAcc.id}"` : "Sửa profile"}
        open={Boolean(editingAcc)}
        onCancel={() => setEditingAcc(null)}
        onOk={handleSaveEdit}
        confirmLoading={isUpdating}
        okText="Lưu"
        cancelText="Hủy"
        width={400}
      >
        <div className="agy-modal-fields is-stack">
          <label>
            <span>Tên hiển thị (Label)</span>
            <Input
              placeholder="Work Pro"
              value={editLabel}
              onChange={(e) => setEditLabel(e.target.value)}
            />
          </label>
          <label>
            <span>Email</span>
            <Input
              placeholder="work@company.com"
              value={editEmail}
              onChange={(e) => setEditEmail(e.target.value)}
            />
          </label>
        </div>
      </Modal>
    </div>
  );
}
