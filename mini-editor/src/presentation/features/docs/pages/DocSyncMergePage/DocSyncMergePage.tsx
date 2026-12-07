import { useMemo, useState, useCallback, useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { Button, Tag, message, Input, Segmented, Switch } from "antd";
import { Check, GitCompare, ChevronsRight, ChevronsLeft, Edit3 } from "lucide-react";
import { type AppDispatch, type RootState } from "@/presentation/store";
import { clearDocSyncConflict, selectDocSyncConflict } from "@/presentation/store/docsSlice";
import { docsApi, useUpdateDocMutation } from "@/infrastructure/api/docsApi";
import { saveDocLocally, getDocSyncSnapshot } from "@/infrastructure/tauri/docCacheService";
import { isTauri } from "@/infrastructure/tauri/sqliteDb";
import { useLayoutManager } from "@/presentation/layout/golden/useLayoutManager";
import { PANEL_TYPES } from "@/presentation/layout/golden/panelRegistry";
import { formatJsonText } from "@/presentation/features/git/utils/diffEngine";
import {
  assembleLineMerge,
  buildLineMergeModel,
  type HunkChoice,
  type WordDiffPart,
} from "@/presentation/features/git/utils/conflictMergeEngine";
import {
  assembleDoc3WayMerge,
  buildDoc3WayMergeModel,
  parseDocContentBlocks,
  type DocMergeChoice,
  type DocTitleChoice,
} from "../../utils/docSyncMergeEngine";
import { extractBlocksPlainText } from "../../utils/plainTextExtractor";
import type { DocBaseSnapshot, DocDto, DocStatus } from "@/core/interfaces/docs";
import "./DocSyncMergePage.scss";

type MergeViewMode = "blocks" | "diff3" | "manual";

function WordDiffInline({ parts, side }: { parts: WordDiffPart[]; side: "local" | "server" }) {
  if (!parts || parts.length === 0) {
    return <span style={{ opacity: 0.45, fontStyle: "italic" }}>(Trống)</span>;
  }
  const bg = side === "local" ? "rgba(245, 158, 11, 0.28)" : "rgba(59, 130, 246, 0.28)";
  return (
    <>
      {parts.map((p, idx) =>
        p.changed ? (
          <mark key={idx} style={{ backgroundColor: bg, color: "inherit", borderRadius: 2, padding: "0 2px" }}>
            {p.text}
          </mark>
        ) : (
          <span key={idx}>{p.text}</span>
        )
      )}
    </>
  );
}

interface DocSyncMergePageProps {
  panelMode?: boolean;
  docIdProp?: number;
}

export default function DocSyncMergePage({ panelMode, docIdProp }: DocSyncMergePageProps) {
  const params = useParams<{ id?: string }>();
  const navigate = useNavigate();
  const dispatch = useDispatch<AppDispatch>();
  const { closePanel } = useLayoutManager();
  const [updateDoc] = useUpdateDocMutation();

  const docId = docIdProp ?? Number(params.id);
  const conflict = useSelector((state: RootState) =>
    Number.isFinite(docId) ? selectDocSyncConflict(state, docId) : null
  );

  const localDoc = conflict?.localDoc ?? null;
  const serverDoc = conflict?.serverDoc ?? null;
  const baseSnapshot = conflict?.baseSnapshot ?? null;

  const localSnap = useMemo<DocBaseSnapshot | null>(
    () =>
      localDoc
        ? {
            title: localDoc.title || "Untitled",
            content: localDoc.content ?? "[]",
            status: localDoc.status ?? 0,
          }
        : null,
    [localDoc]
  );

  const serverSnap = useMemo<DocBaseSnapshot | null>(
    () =>
      serverDoc
        ? {
            title: serverDoc.title || "Untitled",
            content: serverDoc.content ?? "[]",
            status: serverDoc.status ?? 0,
          }
        : null,
    [serverDoc]
  );

  const blockModel = useMemo(
    () => (localSnap && serverSnap ? buildDoc3WayMergeModel(baseSnapshot, localSnap, serverSnap) : null),
    [baseSnapshot, localSnap, serverSnap]
  );

  const baseFormatted = useMemo(
    () => formatJsonText(baseSnapshot?.content ?? "[]").formatted,
    [baseSnapshot?.content]
  );
  const localFormatted = useMemo(
    () => formatJsonText(localDoc?.content ?? "[]").formatted,
    [localDoc?.content]
  );
  const serverFormatted = useMemo(
    () => formatJsonText(serverDoc?.content ?? "[]").formatted,
    [serverDoc?.content]
  );

  const lineModel = useMemo(
    () =>
      localDoc && serverDoc
        ? buildLineMergeModel(baseSnapshot ? baseFormatted : "", localFormatted, serverFormatted)
        : null,
    [localDoc, serverDoc, baseSnapshot, baseFormatted, localFormatted, serverFormatted]
  );

  const [viewMode, setViewMode] = useState<MergeViewMode>("blocks");
  const [onlyConflicts, setOnlyConflicts] = useState(false);
  const [blockChoices, setBlockChoices] = useState<Record<string, DocMergeChoice>>({});
  const [lineChoices, setLineChoices] = useState<Record<string, HunkChoice>>({});
  const [titleChoice, setTitleChoice] = useState<DocTitleChoice>("local");
  const [mergedTitle, setMergedTitle] = useState<string>(localDoc?.title ?? "Untitled");
  const [mergedStatus, setMergedStatus] = useState<DocStatus>(localDoc?.status ?? 0);
  const [manualText, setManualText] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!conflict) return;
    setMergedTitle(blockModel?.titleMerge.defaultValue || conflict.localDoc.title || "Untitled");
    setMergedStatus(blockModel?.mergedStatus ?? conflict.localDoc.status ?? 0);
    setTitleChoice("local");
    setBlockChoices({});
    setLineChoices({});
    setViewMode("blocks");
    setOnlyConflicts(false);
  }, [conflict?.detectedAt, blockModel?.titleMerge.defaultValue, blockModel?.mergedStatus]);

  const assembledBlockContent = useMemo(() => {
    if (!blockModel) return localFormatted;
    const snap = assembleDoc3WayMerge(blockModel, titleChoice, blockChoices);
    return formatJsonText(snap.content ?? "[]").formatted;
  }, [blockModel, titleChoice, blockChoices, localFormatted]);

  const assembledLineContent = useMemo(() => {
    if (!lineModel) return localFormatted;
    return assembleLineMerge(lineModel, lineChoices);
  }, [lineModel, lineChoices, localFormatted]);

  const handleViewModeChange = (next: MergeViewMode) => {
    if (next === "manual" && viewMode !== "manual") {
      setManualText(viewMode === "blocks" ? assembledBlockContent : assembledLineContent);
    }
    setViewMode(next);
  };

  const applyAll = useCallback(
    (side: "local" | "server") => {
      if (!conflict) return;
      if (blockModel) {
        const nextBlocks: Record<string, DocMergeChoice> = {};
        for (const item of blockModel.items) {
          if (item.status === "conflict") {
            nextBlocks[item.id] = side;
          }
        }
        setBlockChoices(nextBlocks);
      }
      if (lineModel) {
        const nextLines: Record<string, HunkChoice> = {};
        for (const chunk of lineModel.chunks) {
          if (chunk.kind === "conflict") {
            nextLines[chunk.id] = side === "local" ? "ours" : "theirs";
          }
        }
        setLineChoices(nextLines);
      }
      const chosen = side === "local" ? conflict.localDoc : conflict.serverDoc;
      setTitleChoice(side);
      setMergedTitle(chosen.title || "Untitled");
      setMergedStatus(chosen.status ?? 0);
      if (viewMode === "manual") {
        setManualText(side === "local" ? localFormatted : serverFormatted);
      }
    },
    [conflict, blockModel, lineModel, viewMode, localFormatted, serverFormatted]
  );

  const handleCloseTab = useCallback(() => {
    if (panelMode) {
      closePanel(PANEL_TYPES.DOC_SYNC_MERGE, { id: docId });
    } else {
      navigate(`/docs/${docId}`);
    }
  }, [panelMode, closePanel, docId, navigate]);

  const handleCompleted = async () => {
    if (!localDoc || !serverDoc) return;
    const rawResult =
      viewMode === "manual"
        ? manualText
        : viewMode === "blocks"
          ? assembledBlockContent
          : assembledLineContent;

    let normalizedContent = rawResult;
    try {
      const parsed = JSON.parse(rawResult);
      if (!Array.isArray(parsed)) {
        message.error("Nội dung kết quả phải là mảng JSON BlockNote hợp lệ.");
        return;
      }
      normalizedContent = JSON.stringify(parsed);
    } catch {
      message.error("JSON kết quả không hợp lệ. Vui lòng kiểm tra lại trước khi bấm Completed.");
      return;
    }

    setIsSaving(true);
    try {
      const plainText = extractBlocksPlainText(parseDocContentBlocks(normalizedContent));
      const reqBody = {
        title: mergedTitle.trim() || "Untitled",
        content: normalizedContent,
        plainText,
        metadata: localDoc.metadata ?? serverDoc.metadata ?? null,
        lastSync: new Date().toISOString(),
        status: mergedStatus,
        yjsState: null,
        backendUuid: serverDoc.backendUuid ?? localDoc.backendUuid ?? null,
        slug: serverDoc.slug ?? localDoc.slug ?? null,
      };

      if (isTauri()) {
        await saveDocLocally(docId, reqBody, { isDirty: true, preserveSyncedHash: true });
      }

      const updated = await updateDoc({ id: docId, body: reqBody }).unwrap();
      let finalDoc: DocDto;
      if (isTauri()) {
        const snap = await getDocSyncSnapshot(docId);
        finalDoc = {
          ...(snap?.doc ?? updated),
          id: docId,
          remoteStatus: updated.remoteStatus ?? "online",
          remoteDiff: null,
        };
      } else {
        finalDoc = {
          ...updated,
          id: docId,
          remoteStatus: "online",
          remoteDiff: null,
        };
      }

      dispatch(docsApi.util.upsertQueryData("getDocById", docId, finalDoc));
      dispatch(clearDocSyncConflict(docId));

      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("tomo:doc-sync-merged", { detail: { docId, doc: finalDoc } })
        );
      }

      message.success("Đã giải quyết xung đột và đồng bộ thành công!");
      handleCloseTab();
    } catch (err: unknown) {
      message.error("Lưu bản đồng bộ thất bại: " + String((err as { message?: string })?.message || err));
    } finally {
      setIsSaving(false);
    }
  };

  if (!conflict || !localDoc || !serverDoc || !blockModel || !lineModel) {
    return (
      <div className="doc-sync-merge">
        <div className="doc-sync-merge__empty">
          <GitCompare size={32} />
          <div>Không còn xung đột nào cần đồng bộ cho tài liệu #{docId}.</div>
          <Button onClick={handleCloseTab}>Đóng tab</Button>
        </div>
      </div>
    );
  }

  const activeConflictCount =
    viewMode === "diff3" ? lineModel.conflictCount : blockModel.conflictCount;
  const activeAutoMergedCount =
    viewMode === "diff3" ? lineModel.autoMergedCount : blockModel.autoMergedCount;
  const titleDiffers = localDoc.title !== serverDoc.title;

  const visibleBlocks = onlyConflicts
    ? blockModel.items.filter((i) => i.status === "conflict")
    : blockModel.items;
  const visibleChunks = onlyConflicts
    ? lineModel.chunks.filter((c) => c.kind === "conflict")
    : lineModel.chunks;

  return (
    <div className="doc-sync-merge">
      <div className="doc-sync-merge__header">
        <div className="doc-sync-merge__title-group">
          <GitCompare size={18} />
          <h2>Merge 3-Way: {localDoc.title || `Doc #${docId}`}</h2>
          <Tag color={activeConflictCount > 0 ? "red" : "green"}>
            {activeConflictCount} xung đột
          </Tag>
          {activeAutoMergedCount > 0 && (
            <Tag color="cyan">{activeAutoMergedCount} tự động gộp</Tag>
          )}
          {!baseSnapshot && (
            <Tag color="default">Chưa có base cũ</Tag>
          )}
        </div>

        <div className="doc-sync-merge__actions">
          {viewMode !== "manual" && (
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, marginRight: 6 }}>
              <Switch size="small" checked={onlyConflicts} onChange={setOnlyConflicts} />
              Chỉ xung đột
            </span>
          )}
          <Segmented
            size="small"
            value={viewMode}
            onChange={(val) => handleViewModeChange(val as MergeViewMode)}
            options={[
              { label: "Theo nội dung", value: "blocks" },
              { label: "Theo dòng (Diff3)", value: "diff3" },
              {
                label: (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                    <Edit3 size={12} /> Sửa tay
                  </span>
                ),
                value: "manual",
              },
            ]}
          />
          <Button size="small" onClick={() => applyAll("local")} disabled={isSaving}>
            Tất cả Local (&gt;&gt;)
          </Button>
          <Button size="small" onClick={() => applyAll("server")} disabled={isSaving}>
            (&lt;&lt;) Tất cả Server
          </Button>
          <Button
            type="primary"
            size="small"
            icon={<Check size={14} />}
            loading={isSaving}
            onClick={handleCompleted}
          >
            Completed
          </Button>
        </div>
      </div>

      {titleDiffers && (
        <div className="doc-sync-merge__meta-bar">
          <div className="doc-sync-merge__meta-cell">
            <span>
              <strong>Title Local:</strong> {localDoc.title}
            </span>
            <button
              className={`doc-sync-merge__pick-btn ${mergedTitle === localDoc.title ? "is-active" : ""}`}
              onClick={() => {
                setTitleChoice("local");
                setMergedTitle(localDoc.title);
              }}
            >
              &gt;&gt;
            </button>
          </div>
          <div className="doc-sync-merge__meta-cell">
            <Input
              size="small"
              value={mergedTitle}
              onChange={(e) => setMergedTitle(e.target.value)}
              prefix={<strong style={{ fontSize: 11 }}>Title:</strong>}
            />
          </div>
          <div className="doc-sync-merge__meta-cell">
            <button
              className={`doc-sync-merge__pick-btn ${mergedTitle === serverDoc.title ? "is-active" : ""}`}
              onClick={() => {
                setTitleChoice("server");
                setMergedTitle(serverDoc.title);
              }}
            >
              &lt;&lt;
            </button>
            <span>
              <strong>Title Server:</strong> {serverDoc.title}
            </span>
          </div>
        </div>
      )}

      <div className="doc-sync-merge__col-headers">
        <div className="doc-sync-merge__col-header">
          <span>Local (SQLite)</span>
          <Tag color="gold">Bản trên máy</Tag>
        </div>
        <div className="doc-sync-merge__col-header">
          <span>Kết quả (Merged 3-Way)</span>
          <Tag color="green">Bản sẽ lưu</Tag>
        </div>
        <div className="doc-sync-merge__col-header">
          <span>Server</span>
          <Tag color="blue">Bản trên Server</Tag>
        </div>
      </div>

      {viewMode === "manual" ? (
        <div className="doc-sync-merge__manual-editor">
          <textarea value={localFormatted} readOnly />
          <textarea value={manualText} onChange={(e) => setManualText(e.target.value)} />
          <textarea value={serverFormatted} readOnly />
        </div>
      ) : viewMode === "blocks" ? (
        <div className="doc-sync-merge__body">
          {visibleBlocks.map((item, idx) => {
            const isConflict = item.status === "conflict";
            const choice = blockChoices[item.id] ?? "local";

            const autoLabel =
              item.status === "auto-local"
                ? "Tự giữ Local"
                : item.status === "auto-server"
                  ? "Tự lấy Server"
                  : item.status === "auto-merged"
                    ? "Tự gộp theo dòng"
                    : null;

            const resultText =
              item.status === "unchanged" || item.status === "auto-local"
                ? item.localPreview
                : item.status === "auto-server"
                  ? item.serverPreview
                  : item.status === "auto-merged"
                    ? (item.mergedBlocks ?? []).map((b) =>
                        typeof b?.content === "string"
                          ? b.content
                          : Array.isArray(b?.content)
                            ? b.content.map((c: { text?: string }) => c?.text ?? "").join("")
                            : ""
                      ).join("\n")
                    : choice === "local"
                      ? item.localPreview
                      : choice === "server"
                        ? item.serverPreview
                        : [item.localPreview, item.serverPreview].filter(Boolean).join("\n---\n");

            return (
              <div
                key={item.id}
                className={`doc-sync-merge__hunk-row ${isConflict ? "is-diff" : ""}`}
              >
                {/* Left: Local */}
                <div className={`doc-sync-merge__pane doc-sync-merge__pane--local ${isConflict ? "is-diff" : ""}`}>
                  {isConflict && (
                    <div className="doc-sync-merge__hunk-toolbar">
                      <span>Local ({item.blockType})</span>
                      <button
                        className={`doc-sync-merge__pick-btn ${choice === "local" ? "is-active" : ""}`}
                        onClick={() => setBlockChoices((prev) => ({ ...prev, [item.id]: "local" }))}
                      >
                        Dùng Local <ChevronsRight size={12} />
                      </button>
                    </div>
                  )}
                  <div className="doc-sync-merge__line">
                    <span className="doc-sync-merge__line-num">{idx + 1}</span>
                    <span className="doc-sync-merge__line-text" style={{ whiteSpace: "pre-wrap" }}>
                      {isConflict ? (
                        <WordDiffInline parts={item.wordDiff.oursParts} side="local" />
                      ) : (
                        item.localPreview || " "
                      )}
                    </span>
                  </div>
                </div>

                {/* Center: Merged Result */}
                <div className={`doc-sync-merge__pane doc-sync-merge__pane--result ${isConflict ? "is-diff" : ""}`}>
                  {isConflict ? (
                    <div className="doc-sync-merge__hunk-toolbar">
                      <span>Xung đột:</span>
                      <div style={{ display: "inline-flex", gap: 4 }}>
                        <Tag color={choice === "local" ? "gold" : choice === "server" ? "blue" : "purple"} style={{ margin: 0 }}>
                          {choice === "local" ? "Local" : choice === "server" ? "Server" : "Cả hai"}
                        </Tag>
                        <button
                          className={`doc-sync-merge__pick-btn ${choice === "both" ? "is-active" : ""}`}
                          onClick={() => setBlockChoices((prev) => ({ ...prev, [item.id]: "both" }))}
                        >
                          Giữ cả hai
                        </button>
                      </div>
                    </div>
                  ) : autoLabel ? (
                    <div className="doc-sync-merge__hunk-toolbar">
                      <Tag color="cyan" style={{ margin: 0 }}>{autoLabel}</Tag>
                    </div>
                  ) : null}
                  <div className="doc-sync-merge__line">
                    <span className="doc-sync-merge__line-num">{idx + 1}</span>
                    <span className="doc-sync-merge__line-text" style={{ whiteSpace: "pre-wrap" }}>
                      {resultText || " "}
                    </span>
                  </div>
                </div>

                {/* Right: Server */}
                <div className={`doc-sync-merge__pane doc-sync-merge__pane--server ${isConflict ? "is-diff" : ""}`}>
                  {isConflict && (
                    <div className="doc-sync-merge__hunk-toolbar">
                      <button
                        className={`doc-sync-merge__pick-btn ${choice === "server" ? "is-active" : ""}`}
                        onClick={() => setBlockChoices((prev) => ({ ...prev, [item.id]: "server" }))}
                      >
                        <ChevronsLeft size={12} /> Dùng Server
                      </button>
                      <span>Server ({item.blockType})</span>
                    </div>
                  )}
                  <div className="doc-sync-merge__line">
                    <span className="doc-sync-merge__line-num">{idx + 1}</span>
                    <span className="doc-sync-merge__line-text" style={{ whiteSpace: "pre-wrap" }}>
                      {isConflict ? (
                        <WordDiffInline parts={item.wordDiff.theirsParts} side="server" />
                      ) : (
                        item.serverPreview || " "
                      )}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="doc-sync-merge__body">
          {visibleChunks.map((chunk) => {
            if (chunk.kind === "ok") {
              return (
                <div key={chunk.id} className="doc-sync-merge__hunk-row">
                  <div className="doc-sync-merge__pane doc-sync-merge__pane--local">
                    {chunk.lines.map((line, i) => (
                      <div key={i} className="doc-sync-merge__line">
                        <span className="doc-sync-merge__line-num">{i + 1}</span>
                        <span className="doc-sync-merge__line-text">{line || " "}</span>
                      </div>
                    ))}
                  </div>
                  <div className="doc-sync-merge__pane doc-sync-merge__pane--result">
                    {chunk.autoMergedFrom && (
                      <div className="doc-sync-merge__hunk-toolbar">
                        <Tag color="cyan" style={{ margin: 0 }}>
                          {chunk.autoMergedFrom === "ours" ? "Tự giữ Local" : "Tự lấy Server"}
                        </Tag>
                      </div>
                    )}
                    {chunk.lines.map((line, i) => (
                      <div key={i} className="doc-sync-merge__line">
                        <span className="doc-sync-merge__line-num">{i + 1}</span>
                        <span className="doc-sync-merge__line-text">{line || " "}</span>
                      </div>
                    ))}
                  </div>
                  <div className="doc-sync-merge__pane doc-sync-merge__pane--server">
                    {chunk.lines.map((line, i) => (
                      <div key={i} className="doc-sync-merge__line">
                        <span className="doc-sync-merge__line-num">{i + 1}</span>
                        <span className="doc-sync-merge__line-text">{line || " "}</span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            }

            const choice = lineChoices[chunk.id] ?? "ours";
            const resultLines =
              choice === "ours"
                ? chunk.ours
                : choice === "theirs"
                  ? chunk.theirs
                  : [...chunk.ours, ...chunk.theirs];

            return (
              <div key={chunk.id} className="doc-sync-merge__hunk-row is-diff">
                <div className="doc-sync-merge__pane doc-sync-merge__pane--local is-diff">
                  <div className="doc-sync-merge__hunk-toolbar">
                    <span>Local ({chunk.ours.length} dòng)</span>
                    <button
                      className={`doc-sync-merge__pick-btn ${choice === "ours" ? "is-active" : ""}`}
                      onClick={() => setLineChoices((prev) => ({ ...prev, [chunk.id]: "ours" }))}
                    >
                      Dùng Local <ChevronsRight size={12} />
                    </button>
                  </div>
                  {chunk.ours.map((line, i) => (
                    <div key={i} className="doc-sync-merge__line">
                      <span className="doc-sync-merge__line-num">{i + 1}</span>
                      <span className="doc-sync-merge__line-text">{line || " "}</span>
                    </div>
                  ))}
                </div>

                <div className="doc-sync-merge__pane doc-sync-merge__pane--result is-diff">
                  <div className="doc-sync-merge__hunk-toolbar">
                    <span>Xung đột #{chunk.index}:</span>
                    <Tag color={choice === "ours" ? "gold" : choice === "theirs" ? "blue" : "purple"} style={{ margin: 0 }}>
                      {choice === "ours" ? "Local" : choice === "theirs" ? "Server" : "Cả hai"}
                    </Tag>
                  </div>
                  {resultLines.map((line, i) => (
                    <div key={i} className="doc-sync-merge__line">
                      <span className="doc-sync-merge__line-num">{i + 1}</span>
                      <span className="doc-sync-merge__line-text">{line || " "}</span>
                    </div>
                  ))}
                </div>

                <div className="doc-sync-merge__pane doc-sync-merge__pane--server is-diff">
                  <div className="doc-sync-merge__hunk-toolbar">
                    <button
                      className={`doc-sync-merge__pick-btn ${choice === "theirs" ? "is-active" : ""}`}
                      onClick={() => setLineChoices((prev) => ({ ...prev, [chunk.id]: "theirs" }))}
                    >
                      <ChevronsLeft size={12} /> Dùng Server
                    </button>
                    <span>Server ({chunk.theirs.length} dòng)</span>
                  </div>
                  {chunk.theirs.map((line, i) => (
                    <div key={i} className="doc-sync-merge__line">
                      <span className="doc-sync-merge__line-num">{i + 1}</span>
                      <span className="doc-sync-merge__line-text">{line || " "}</span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
