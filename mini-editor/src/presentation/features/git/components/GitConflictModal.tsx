import { useEffect, useMemo, useState } from "react";
import {
  useGetConflictsQuery,
  useResolveConflictMutation,
} from "@/infrastructure/api/githubApi";
import type { GitConflictItem } from "@/core/interfaces/github";
import {
  assembleLineMerge,
  assembleMergedDocJson,
  buildDocBlockMergeModel,
  buildLineMergeModel,
  type HunkChoice,
  type TitleChoice,
  type WordDiffPart,
} from "../utils/conflictMergeEngine";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Code2,
  Columns2,
  FileText,
  FileWarning,
  GitMerge,
  Pencil,
  RefreshCw,
  X,
} from "lucide-react";
import "./GitConflictModal.scss";

export interface GitConflictResolvedResult {
  filePath: string;
  strategy: "ours" | "theirs" | "manual";
  resolvedContent?: string;
}

interface GitConflictModalProps {
  onClose: () => void;
  initialConflict?: GitConflictItem | null;
  onResolved?: (result: GitConflictResolvedResult) => Promise<void> | void;
}

type ViewMode = "doc" | "diff3" | "manual";

function WordDiffText({ parts, side }: { parts: WordDiffPart[]; side: "ours" | "theirs" }) {
  if (!parts || parts.length === 0) {
    return <span className="diff-empty-placeholder">(Trống)</span>;
  }
  return (
    <>
      {parts.map((p, idx) =>
        p.changed ? (
          <mark
            key={idx}
            className={`word-mark word-mark--${side}`}
          >
            {p.text}
          </mark>
        ) : (
          <span key={idx}>{p.text}</span>
        )
      )}
    </>
  );
}

function getBlockTypeLabel(type: string): string {
  switch (type) {
    case "heading":
      return "Tiêu đề";
    case "paragraph":
      return "Đoạn văn";
    case "bulletListItem":
      return "Danh sách";
    case "numberedListItem":
      return "Danh sách số";
    case "checkListItem":
      return "Checklist";
    case "codeBlock":
      return "Code";
    case "quote":
      return "Trích dẫn";
    case "table":
      return "Bảng";
    default:
      return type || "Block";
  }
}

export function GitConflictModal({
  onClose,
  initialConflict,
  onResolved,
}: GitConflictModalProps) {
  const { data, isLoading, isFetching, refetch } = useGetConflictsQuery();
  const [resolveConflict, { isLoading: isResolving }] = useResolveConflictMutation();

  const conflicts = useMemo(() => {
    const serverList = data?.conflicts ?? [];
    if (!initialConflict?.path) return serverList;
    const exists = serverList.some((c) => c.path === initialConflict.path);
    if (exists) {
      // Prefer richer snapshot if server entry lacks 3-way content
      return serverList.map((c) =>
        c.path === initialConflict.path
          ? {
              ...c,
              baseContent: c.baseContent || initialConflict.baseContent,
              oursContent: c.oursContent || initialConflict.oursContent,
              theirsContent: c.theirsContent || initialConflict.theirsContent,
            }
          : c
      );
    }
    return [initialConflict, ...serverList];
  }, [data?.conflicts, initialConflict]);

  const [selectedPath, setSelectedPath] = useState<string>(
    initialConflict?.path || conflicts[0]?.path || ""
  );

  useEffect(() => {
    if (!selectedPath && conflicts.length > 0) {
      setSelectedPath(conflicts[0].path);
    }
  }, [selectedPath, conflicts]);

  const activeConflict = useMemo(
    () => conflicts.find((c) => c.path === selectedPath) || conflicts[0] || null,
    [conflicts, selectedPath]
  );

  const baseRaw = activeConflict?.baseContent ?? "";
  const oursRaw = activeConflict?.oursContent ?? "";
  const theirsRaw = activeConflict?.theirsContent ?? "";

  const docModel = useMemo(
    () => (activeConflict ? buildDocBlockMergeModel(baseRaw, oursRaw, theirsRaw) : null),
    [activeConflict, baseRaw, oursRaw, theirsRaw]
  );

  const lineModel = useMemo(
    () => (activeConflict ? buildLineMergeModel(baseRaw, oursRaw, theirsRaw) : null),
    [activeConflict, baseRaw, oursRaw, theirsRaw]
  );

  const [viewMode, setViewMode] = useState<ViewMode>(docModel ? "doc" : "diff3");
  const [onlyConflicts, setOnlyConflicts] = useState(false);
  const [titleChoice, setTitleChoice] = useState<TitleChoice>("ours");
  const [blockChoices, setBlockChoices] = useState<Record<string, HunkChoice>>({});
  const [hunkChoices, setHunkChoices] = useState<Record<string, HunkChoice>>({});
  const [manualText, setManualText] = useState("");
  const [statusBanner, setStatusBanner] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Reset per-file merge choices when switching active file
  useEffect(() => {
    if (!activeConflict) return;
    setStatusBanner(null);
    setTitleChoice("ours");
    setBlockChoices({});
    setHunkChoices({});
    setViewMode(docModel ? "doc" : "diff3");
  }, [activeConflict?.path, Boolean(docModel)]);

  // Keep assembled preview up-to-date
  const assembledPreview = useMemo(() => {
    if (viewMode === "doc" && docModel) {
      return assembleMergedDocJson(docModel, titleChoice, blockChoices);
    }
    if (lineModel) {
      return assembleLineMerge(lineModel, hunkChoices);
    }
    return oursRaw || theirsRaw;
  }, [viewMode, docModel, lineModel, titleChoice, blockChoices, hunkChoices, oursRaw, theirsRaw]);

  const enterManualMode = () => {
    setManualText(assembledPreview);
    setViewMode("manual");
  };

  const isJsonFile = Boolean(activeConflict?.path?.endsWith(".json") || lineModel?.isJson);
  const manualJsonError = useMemo(() => {
    if (viewMode !== "manual" || !isJsonFile) return null;
    try {
      JSON.parse(manualText);
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : "JSON không hợp lệ";
    }
  }, [viewMode, isJsonFile, manualText]);

  // Conflict resolution progress count
  const { totalConflicts, resolvedCount } = useMemo(() => {
    if (viewMode === "doc" && docModel) {
      const titleC = docModel.titleMerge.status === "conflict" ? 1 : 0;
      const blockC = docModel.items.filter((i) => i.status === "conflict");
      const total = titleC + blockC.length;
      const resolved =
        (titleC > 0 && titleChoice ? 1 : 0) +
        blockC.filter((i) => Boolean(blockChoices[i.id])).length;
      return { totalConflicts: total, resolvedCount: resolved };
    }
    if (lineModel) {
      const conflictChunks = lineModel.chunks.filter((c) => c.kind === "conflict");
      const total = conflictChunks.length;
      const resolved = conflictChunks.filter((c) => Boolean(hunkChoices[c.id])).length;
      return { totalConflicts: total, resolvedCount: resolved };
    }
    return { totalConflicts: 0, resolvedCount: 0 };
  }, [viewMode, docModel, lineModel, titleChoice, blockChoices, hunkChoices]);

  const handleBulkSelect = (side: "ours" | "theirs") => {
    if (docModel) {
      setTitleChoice(side);
      const next: Record<string, HunkChoice> = {};
      docModel.items.forEach((it) => {
        if (it.status === "conflict") next[it.id] = side;
      });
      setBlockChoices(next);
    }
    if (lineModel) {
      const next: Record<string, HunkChoice> = {};
      lineModel.chunks.forEach((c) => {
        if (c.kind === "conflict") next[c.id] = side;
      });
      setHunkChoices(next);
    }
    if (viewMode === "manual") {
      setManualText(side === "ours" ? (lineModel?.formattedOurs || oursRaw) : (lineModel?.formattedTheirs || theirsRaw));
    }
  };

  const handleApplyResolution = async (explicitStrategy?: "ours" | "theirs") => {
    if (!activeConflict) return;
    setStatusBanner(null);

    let strategy: "ours" | "theirs" | "manual" = explicitStrategy ?? "manual";
    let resolvedContent: string | undefined;

    if (explicitStrategy === "ours") {
      resolvedContent = oursRaw;
    } else if (explicitStrategy === "theirs") {
      resolvedContent = theirsRaw;
    } else if (viewMode === "manual") {
      if (manualJsonError) {
        setStatusBanner({ type: "error", text: `JSON không hợp lệ: ${manualJsonError}` });
        return;
      }
      strategy = "manual";
      resolvedContent = manualText;
    } else {
      strategy = "manual";
      resolvedContent = assembledPreview;
    }

    try {
      await resolveConflict({
        file_path: activeConflict.path,
        strategy,
        resolved_content:
          strategy === "manual" || (strategy === "ours" && resolvedContent)
            ? resolvedContent
            : undefined,
      }).unwrap();

      if (onResolved) {
        await onResolved({
          filePath: activeConflict.path,
          strategy,
          resolvedContent,
        });
      }

      setStatusBanner({
        type: "success",
        text: `Đã giải quyết xung đột cho ${activeConflict.path}!`,
      });

      const refreshed = await refetch();
      const remaining = refreshed.data?.conflicts?.filter((c) => c.path !== activeConflict.path) ?? [];
      if (remaining.length === 0) {
        setTimeout(() => {
          onClose();
        }, 450);
      } else {
        setSelectedPath(remaining[0].path);
      }
    } catch (err: unknown) {
      const msg =
        (err as { data?: { message?: string } })?.data?.message ||
        (err instanceof Error ? err.message : String(err));
      setStatusBanner({ type: "error", text: `Giải quyết xung đột thất bại: ${msg}` });
    }
  };

  return (
    <div className="git-conflict-overlay" onClick={onClose}>
      <div className="git-conflict-modal" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="conflict-header">
          <div className="conflict-title-group">
            <div className="conflict-badge-icon">
              <AlertTriangle size={18} />
            </div>
            <div>
              <div className="conflict-title-text">
                Giải quyết xung đột Git
                {conflicts.length > 0 && (
                  <span className="conflict-count-pill">{conflicts.length} file</span>
                )}
              </div>
              {activeConflict && (
                <div className="conflict-subtitle">{activeConflict.path}</div>
              )}
            </div>
          </div>

          <div className="conflict-header-controls">
            {activeConflict && (
              <div className="conflict-mode-tabs" role="tablist">
                {docModel && (
                  <button
                    className={`mode-tab ${viewMode === "doc" ? "active" : ""}`}
                    onClick={() => setViewMode("doc")}
                    title="So sánh theo từng block tài liệu"
                  >
                    <FileText size={14} />
                    <span>Tài liệu</span>
                  </button>
                )}
                <button
                  className={`mode-tab ${viewMode === "diff3" ? "active" : ""}`}
                  onClick={() => setViewMode("diff3")}
                  title="So sánh 3-way theo dòng (node-diff3)"
                >
                  <Columns2 size={14} />
                  <span>3-Way Diff</span>
                </button>
                <button
                  className={`mode-tab ${viewMode === "manual" ? "active" : ""}`}
                  onClick={enterManualMode}
                  title="Chỉnh sửa trực tiếp nội dung kết quả"
                >
                  <Pencil size={14} />
                  <span>Chỉnh sửa tay</span>
                </button>
              </div>
            )}

            <button
              className="btn-icon"
              onClick={() => refetch()}
              disabled={isFetching}
              title="Làm mới danh sách xung đột"
            >
              <RefreshCw size={15} className={isFetching ? "spin" : ""} />
            </button>
            <button className="btn-icon btn-close" onClick={onClose} title="Đóng">
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="conflict-body">
          {isLoading && conflicts.length === 0 ? (
            <div className="conflict-empty-state">Đang tải dữ liệu xung đột…</div>
          ) : conflicts.length === 0 ? (
            <div className="conflict-empty-state conflict-empty-state--clean">
              <CheckCircle2 size={40} />
              <div className="empty-title">Không còn xung đột nào</div>
              <div className="empty-desc">Working tree đã sạch và sẵn sàng đồng bộ.</div>
            </div>
          ) : (
            <>
              {conflicts.length > 1 && (
                <div className="conflict-file-list">
                  <div className="file-list-title">Danh sách file ({conflicts.length})</div>
                  {conflicts.map((c) => (
                    <button
                      key={c.path}
                      className={`conflict-file-item ${c.path === activeConflict?.path ? "active" : ""}`}
                      onClick={() => setSelectedPath(c.path)}
                    >
                      <FileWarning size={14} />
                      <span className="file-path">{c.path}</span>
                    </button>
                  ))}
                </div>
              )}

              {activeConflict && (
                <div className="conflict-resolver-pane">
                  {/* Action / Summary Strip */}
                  <div className="conflict-toolbar-strip">
                    <div className="strip-stats">
                      {viewMode === "doc" && docModel && (
                        <>
                          <span className="stat-chip stat-chip--auto">
                            <GitMerge size={13} /> {docModel.autoMergedCount} tự động gộp
                          </span>
                          <span className="stat-chip stat-chip--conflict">
                            <AlertTriangle size={13} /> {docModel.conflictCount} xung đột
                          </span>
                          <label className="strip-toggle">
                            <input
                              type="checkbox"
                              checked={onlyConflicts}
                              onChange={(e) => setOnlyConflicts(e.target.checked)}
                            />
                            <span>Chỉ hiện xung đột</span>
                          </label>
                        </>
                      )}
                      {viewMode === "diff3" && lineModel && (
                        <>
                          <span className="stat-chip stat-chip--auto">
                            <GitMerge size={13} /> {lineModel.autoMergedCount} vùng tự gộp
                          </span>
                          <span className="stat-chip stat-chip--conflict">
                            <AlertTriangle size={13} /> {lineModel.conflictCount} vùng xung đột
                          </span>
                        </>
                      )}
                      {viewMode === "manual" && (
                        <span className={`stat-chip ${manualJsonError ? "stat-chip--conflict" : "stat-chip--auto"}`}>
                          <Code2 size={13} />
                          {manualJsonError ? `Lỗi JSON: ${manualJsonError}` : "JSON hợp lệ"}
                        </span>
                      )}
                    </div>

                    <div className="strip-bulk-actions">
                      <button
                        className="btn-bulk btn-bulk--ours"
                        onClick={() => handleBulkSelect("ours")}
                        disabled={isResolving}
                      >
                        Chọn tất cả Local
                      </button>
                      <button
                        className="btn-bulk btn-bulk--theirs"
                        onClick={() => handleBulkSelect("theirs")}
                        disabled={isResolving}
                      >
                        Chọn tất cả Remote
                      </button>
                    </div>
                  </div>

                  {statusBanner && (
                    <div className={`conflict-banner conflict-banner--${statusBanner.type}`}>
                      {statusBanner.text}
                    </div>
                  )}

                  {/* Main Content Area */}
                  <div className="conflict-scroll-area">
                    {viewMode === "doc" && docModel && (
                      <div className="doc-merge-list">
                        {/* Title Conflict Card */}
                        {docModel.titleMerge.status === "conflict" && (
                          <div className="merge-card merge-card--conflict">
                            <div className="merge-card-header">
                              <div className="merge-card-title">
                                <span className="block-tag block-tag--conflict">Xung đột tiêu đề</span>
                              </div>
                              <div className="choice-pills">
                                <button
                                  className={`choice-pill choice-pill--ours ${titleChoice === "ours" ? "selected" : ""}`}
                                  onClick={() => setTitleChoice("ours")}
                                >
                                  Giữ Local
                                </button>
                                <button
                                  className={`choice-pill choice-pill--theirs ${titleChoice === "theirs" ? "selected" : ""}`}
                                  onClick={() => setTitleChoice("theirs")}
                                >
                                  Lấy Remote
                                </button>
                              </div>
                            </div>
                            <div className="merge-side-grid">
                              <div className={`side-box side-box--ours ${titleChoice === "ours" ? "chosen" : ""}`}>
                                <div className="side-label">Local (Bản trên máy)</div>
                                <div className="side-text">{docModel.titleMerge.ours || "(Không tiêu đề)"}</div>
                              </div>
                              <div className={`side-box side-box--theirs ${titleChoice === "theirs" ? "chosen" : ""}`}>
                                <div className="side-label">Remote (Trên Git)</div>
                                <div className="side-text">{docModel.titleMerge.theirs || "(Không tiêu đề)"}</div>
                              </div>
                            </div>
                          </div>
                        )}

                        {/* Block Items */}
                        {docModel.items
                          .filter((it) => !onlyConflicts || it.status === "conflict")
                          .map((item) => {
                            if (item.status !== "conflict") {
                              const text =
                                item.status === "auto-theirs"
                                  ? item.theirsPreview
                                  : item.oursPreview || item.theirsPreview;
                              return (
                                <div key={item.id} className={`merge-card merge-card--${item.status}`}>
                                  <div className="merge-card-compact">
                                    <span className="block-tag">{getBlockTypeLabel(item.blockType)}</span>
                                    <span className="compact-preview">
                                      {text || "(Block trống)"}
                                    </span>
                                    {item.status === "auto-ours" && (
                                      <span className="auto-badge auto-badge--ours">Auto · Local</span>
                                    )}
                                    {item.status === "auto-theirs" && (
                                      <span className="auto-badge auto-badge--theirs">Auto · Remote</span>
                                    )}
                                    {item.status === "unchanged" && (
                                      <span className="auto-badge">Giống nhau</span>
                                    )}
                                  </div>
                                </div>
                              );
                            }

                            const choice = blockChoices[item.id] ?? "ours";
                            return (
                              <div key={item.id} className="merge-card merge-card--conflict">
                                <div className="merge-card-header">
                                  <div className="merge-card-title">
                                    <span className="block-tag block-tag--conflict">
                                      Xung đột · {getBlockTypeLabel(item.blockType)}
                                    </span>
                                  </div>
                                  <div className="choice-pills">
                                    <button
                                      className={`choice-pill choice-pill--ours ${choice === "ours" ? "selected" : ""}`}
                                      onClick={() =>
                                        setBlockChoices((prev) => ({ ...prev, [item.id]: "ours" }))
                                      }
                                    >
                                      Giữ Local
                                    </button>
                                    <button
                                      className={`choice-pill choice-pill--theirs ${choice === "theirs" ? "selected" : ""}`}
                                      onClick={() =>
                                        setBlockChoices((prev) => ({ ...prev, [item.id]: "theirs" }))
                                      }
                                    >
                                      Lấy Remote
                                    </button>
                                    <button
                                      className={`choice-pill choice-pill--both ${choice === "both" ? "selected" : ""}`}
                                      onClick={() =>
                                        setBlockChoices((prev) => ({ ...prev, [item.id]: "both" }))
                                      }
                                    >
                                      Gộp cả hai
                                    </button>
                                  </div>
                                </div>

                                <div className="merge-side-grid">
                                  <div
                                    className={`side-box side-box--ours ${
                                      choice === "ours" || choice === "both" ? "chosen" : ""
                                    }`}
                                  >
                                    <div className="side-label">Local (Bản trên máy)</div>
                                    <div className="side-text">
                                      <WordDiffText parts={item.wordDiff.oursParts} side="ours" />
                                    </div>
                                  </div>
                                  <div
                                    className={`side-box side-box--theirs ${
                                      choice === "theirs" || choice === "both" ? "chosen" : ""
                                    }`}
                                  >
                                    <div className="side-label">Remote (Trên Git)</div>
                                    <div className="side-text">
                                      <WordDiffText parts={item.wordDiff.theirsParts} side="theirs" />
                                    </div>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                      </div>
                    )}

                    {viewMode === "diff3" && lineModel && (
                      <div className="diff3-chunks-list">
                        {lineModel.chunks.map((chunk) => {
                          if (chunk.kind === "ok") {
                            const previewLines = chunk.lines.slice(0, 6);
                            const hiddenCount = chunk.lines.length - previewLines.length;
                            return (
                              <div
                                key={chunk.id}
                                className={`diff3-ok-chunk ${
                                  chunk.autoMergedFrom ? `diff3-ok-chunk--${chunk.autoMergedFrom}` : ""
                                }`}
                              >
                                {chunk.autoMergedFrom && (
                                  <div className="ok-chunk-tag">
                                    Tự động gộp từ {chunk.autoMergedFrom === "ours" ? "Local" : "Remote"} ({chunk.lines.length} dòng)
                                  </div>
                                )}
                                <pre className="ok-chunk-code">
                                  {previewLines.join("\n")}
                                  {hiddenCount > 0 ? `\n… (+${hiddenCount} dòng không đổi)` : ""}
                                </pre>
                              </div>
                            );
                          }

                          const choice = hunkChoices[chunk.id] ?? "ours";
                          return (
                            <div key={chunk.id} className="diff3-conflict-chunk">
                              <div className="hunk-header">
                                <span className="hunk-title">
                                  Xung đột #{chunk.index}
                                </span>
                                <div className="choice-pills">
                                  <button
                                    className={`choice-pill choice-pill--ours ${choice === "ours" ? "selected" : ""}`}
                                    onClick={() =>
                                      setHunkChoices((prev) => ({ ...prev, [chunk.id]: "ours" }))
                                    }
                                  >
                                    Accept Local
                                  </button>
                                  <button
                                    className={`choice-pill choice-pill--theirs ${choice === "theirs" ? "selected" : ""}`}
                                    onClick={() =>
                                      setHunkChoices((prev) => ({ ...prev, [chunk.id]: "theirs" }))
                                    }
                                  >
                                    Accept Remote
                                  </button>
                                  <button
                                    className={`choice-pill choice-pill--both ${choice === "both" ? "selected" : ""}`}
                                    onClick={() =>
                                      setHunkChoices((prev) => ({ ...prev, [chunk.id]: "both" }))
                                    }
                                  >
                                    Accept Both
                                  </button>
                                </div>
                              </div>
                              <div className="merge-side-grid">
                                <div
                                  className={`side-box side-box--ours ${
                                    choice === "ours" || choice === "both" ? "chosen" : ""
                                  }`}
                                >
                                  <div className="side-label">Local ({chunk.ours.length} dòng)</div>
                                  <pre className="side-code">
                                    <WordDiffText parts={chunk.wordDiff.oursParts} side="ours" />
                                  </pre>
                                </div>
                                <div
                                  className={`side-box side-box--theirs ${
                                    choice === "theirs" || choice === "both" ? "chosen" : ""
                                  }`}
                                >
                                  <div className="side-label">Remote ({chunk.theirs.length} dòng)</div>
                                  <pre className="side-code">
                                    <WordDiffText parts={chunk.wordDiff.theirsParts} side="theirs" />
                                  </pre>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {viewMode === "manual" && (
                      <div className="manual-editor-area">
                        <textarea
                          value={manualText}
                          onChange={(e) => setManualText(e.target.value)}
                          spellCheck={false}
                          placeholder="Nhập nội dung đã gộp..."
                        />
                      </div>
                    )}
                  </div>

                  {/* Footer */}
                  <div className="conflict-footer">
                    <div className="footer-progress">
                      {viewMode === "manual" ? (
                        <span>Chế độ chỉnh sửa thủ công</span>
                      ) : totalConflicts > 0 ? (
                        <span>
                          Đã chọn phương án cho <strong>{resolvedCount}/{totalConflicts}</strong> xung đột (mặc định: Local)
                        </span>
                      ) : (
                        <span>Đã tự động gộp sạch sẽ bằng 3-way merge</span>
                      )}
                    </div>

                    <div className="footer-buttons">
                      <button
                        className="btn-footer btn-footer--secondary"
                        onClick={onClose}
                        disabled={isResolving}
                      >
                        Hủy
                      </button>
                      <button
                        className="btn-footer btn-footer--ours"
                        onClick={() => handleApplyResolution("ours")}
                        disabled={isResolving}
                      >
                        Giữ toàn bộ Local
                      </button>
                      <button
                        className="btn-footer btn-footer--theirs"
                        onClick={() => handleApplyResolution("theirs")}
                        disabled={isResolving}
                      >
                        Lấy toàn bộ Remote
                      </button>
                      <button
                        className="btn-footer btn-footer--primary"
                        onClick={() => handleApplyResolution()}
                        disabled={isResolving || Boolean(manualJsonError)}
                      >
                        <Check size={15} />
                        <span>{isResolving ? "Đang áp dụng…" : "Áp dụng bản gộp"}</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
