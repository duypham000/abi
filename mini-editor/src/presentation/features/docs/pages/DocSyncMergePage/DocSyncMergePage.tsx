import { useMemo, useState, useCallback, useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { Button, Tag, message, Input } from "antd";
import { Check, GitCompare, ChevronsRight, ChevronsLeft, Edit3 } from "lucide-react";
import { type AppDispatch, type RootState } from "@/presentation/store";
import { clearDocSyncConflict, selectDocSyncConflict } from "@/presentation/store/docsSlice";
import { docsApi, useUpdateDocMutation } from "@/infrastructure/api/docsApi";
import { saveDocLocally, getDocSyncSnapshot } from "@/infrastructure/tauri/docCacheService";
import { isTauri } from "@/infrastructure/tauri/sqliteDb";
import { useLayoutManager } from "@/presentation/layout/golden/useLayoutManager";
import { PANEL_TYPES } from "@/presentation/layout/golden/panelRegistry";
import { diffLinesLCS, formatJsonText } from "@/presentation/features/git/utils/diffEngine";
import type { DocStatus } from "@/core/interfaces/docs";
import "./DocSyncMergePage.scss";

interface MergeHunk {
  id: string;
  type: "same" | "diff";
  localLines: string[];
  serverLines: string[];
  localStartLine: number;
  serverStartLine: number;
}

function buildMergeHunks(localText: string, serverText: string): MergeHunk[] {
  const { lines } = diffLinesLCS(localText, serverText);
  const hunks: MergeHunk[] = [];
  let idx = 0;
  let localLine = 1;
  let serverLine = 1;

  while (idx < lines.length) {
    const cur = lines[idx];
    if (cur.type === "context") {
      const sameLines: string[] = [];
      const lStart = localLine;
      const sStart = serverLine;
      while (idx < lines.length && lines[idx].type === "context") {
        sameLines.push(lines[idx].text);
        localLine++;
        serverLine++;
        idx++;
      }
      hunks.push({
        id: `same-${hunks.length}`,
        type: "same",
        localLines: sameLines,
        serverLines: sameLines,
        localStartLine: lStart,
        serverStartLine: sStart,
      });
    } else {
      const localLines: string[] = [];
      const serverLines: string[] = [];
      const lStart = localLine;
      const sStart = serverLine;
      while (idx < lines.length && lines[idx].type !== "context") {
        const line = lines[idx];
        if (line.type === "del") {
          localLines.push(line.text);
          localLine++;
        } else if (line.type === "add") {
          serverLines.push(line.text);
          serverLine++;
        }
        idx++;
      }
      hunks.push({
        id: `diff-${hunks.length}`,
        type: "diff",
        localLines,
        serverLines,
        localStartLine: lStart,
        serverStartLine: sStart,
      });
    }
  }

  return hunks;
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

  const localFormatted = useMemo(
    () => formatJsonText(localDoc?.content ?? "[]").formatted,
    [localDoc?.content]
  );
  const serverFormatted = useMemo(
    () => formatJsonText(serverDoc?.content ?? "[]").formatted,
    [serverDoc?.content]
  );

  const hunks = useMemo(
    () => buildMergeHunks(localFormatted, serverFormatted),
    [localFormatted, serverFormatted]
  );

  const [hunkChoices, setHunkChoices] = useState<Record<string, "local" | "server">>({});
  const [mergedTitle, setMergedTitle] = useState<string>(localDoc?.title ?? "Untitled");
  const [mergedStatus, setMergedStatus] = useState<DocStatus>(localDoc?.status ?? 0);
  const [manualMode, setManualMode] = useState(false);
  const [manualText, setManualText] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!conflict) return;
    setMergedTitle(conflict.localDoc.title || "Untitled");
    setMergedStatus(conflict.localDoc.status ?? 0);
    setHunkChoices({});
    setManualMode(false);
  }, [conflict?.detectedAt]);

  const mergedContentFormatted = useMemo(() => {
    const out: string[] = [];
    for (const h of hunks) {
      if (h.type === "same") {
        out.push(...h.localLines);
      } else {
        const choice = hunkChoices[h.id] ?? "local";
        out.push(...(choice === "local" ? h.localLines : h.serverLines));
      }
    }
    return out.join("\n");
  }, [hunks, hunkChoices]);

  const toggleManualMode = () => {
    if (!manualMode) {
      setManualText(mergedContentFormatted);
    }
    setManualMode((prev) => !prev);
  };

  const applyAll = useCallback((side: "local" | "server") => {
    if (!conflict) return;
    const nextChoices: Record<string, "local" | "server"> = {};
    for (const h of hunks) {
      if (h.type === "diff") {
        nextChoices[h.id] = side;
      }
    }
    setHunkChoices(nextChoices);
    const chosen = side === "local" ? conflict.localDoc : conflict.serverDoc;
    setMergedTitle(chosen.title || "Untitled");
    setMergedStatus(chosen.status ?? 0);
    if (manualMode) {
      setManualText(side === "local" ? localFormatted : serverFormatted);
    }
  }, [conflict, hunks, manualMode, localFormatted, serverFormatted]);

  const handleCloseTab = useCallback(() => {
    if (panelMode) {
      closePanel(PANEL_TYPES.DOC_SYNC_MERGE, { id: docId });
    } else {
      navigate(`/docs/${docId}`);
    }
  }, [panelMode, closePanel, docId, navigate]);

  const handleCompleted = async () => {
    if (!localDoc || !serverDoc) return;
    const rawResult = manualMode ? manualText : mergedContentFormatted;

    let normalizedContent = rawResult;
    try {
      const parsed = JSON.parse(rawResult);
      if (!Array.isArray(parsed)) {
        message.error("Nội dung kết quả phải là mảng JSON BlockNote hợp lệ.");
        return;
      }
      normalizedContent = JSON.stringify(parsed);
    } catch {
      message.error("JSON ở cột Kết quả không hợp lệ. Vui lòng kiểm tra lại trước khi bấm Completed.");
      return;
    }

    setIsSaving(true);
    try {
      const reqBody = {
        title: mergedTitle.trim() || "Untitled",
        content: normalizedContent,
        plainText: localDoc.plainText ?? null,
        metadata: localDoc.metadata ?? serverDoc.metadata ?? null,
        seriesId: localDoc.seriesId ?? serverDoc.seriesId ?? null,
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
      if (isTauri()) {
        const snap = await getDocSyncSnapshot(docId);
        dispatch(
          docsApi.util.upsertQueryData("getDocById", docId, {
            ...(snap?.doc ?? updated),
            remoteStatus: "online",
            remoteDiff: null,
          })
        );
      } else {
        dispatch(
          docsApi.util.upsertQueryData("getDocById", docId, {
            ...updated,
            remoteStatus: "online",
            remoteDiff: null,
          })
        );
      }

      dispatch(clearDocSyncConflict(docId));
      message.success("Đã đồng bộ và lưu bản kết quả thành công!");
      handleCloseTab();
    } catch (err: unknown) {
      message.error("Lưu bản đồng bộ thất bại: " + String((err as { message?: string })?.message || err));
    } finally {
      setIsSaving(false);
    }
  };

  if (!conflict || !localDoc || !serverDoc) {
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

  const diffCount = hunks.filter((h) => h.type === "diff").length;
  const titleDiffers = localDoc.title !== serverDoc.title;

  return (
    <div className="doc-sync-merge">
      <div className="doc-sync-merge__header">
        <div className="doc-sync-merge__title-group">
          <GitCompare size={18} />
          <h2>Đồng bộ tài liệu: {localDoc.title || `Doc #${docId}`}</h2>
          <Tag color={diffCount > 0 ? "orange" : "green"}>{diffCount} đoạn khác biệt</Tag>
        </div>

        <div className="doc-sync-merge__actions">
          <Button size="small" onClick={() => applyAll("local")} disabled={isSaving}>
            Dùng tất cả Local (&gt;&gt;)
          </Button>
          <Button size="small" onClick={() => applyAll("server")} disabled={isSaving}>
            (&lt;&lt;) Dùng tất cả Server
          </Button>
          <Button
            size="small"
            icon={<Edit3 size={13} />}
            type={manualMode ? "default" : "text"}
            onClick={toggleManualMode}
            disabled={isSaving}
          >
            {manualMode ? "Xem theo dòng" : "Sửa tay"}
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
              onClick={() => setMergedTitle(localDoc.title)}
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
              onClick={() => setMergedTitle(serverDoc.title)}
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
          <span>Kết quả (Merged)</span>
          <Tag color="green">Bản sẽ lưu</Tag>
        </div>
        <div className="doc-sync-merge__col-header">
          <span>Server</span>
          <Tag color="blue">Bản trên Server</Tag>
        </div>
      </div>

      {manualMode ? (
        <div className="doc-sync-merge__manual-editor">
          <textarea value={localFormatted} readOnly />
          <textarea value={manualText} onChange={(e) => setManualText(e.target.value)} />
          <textarea value={serverFormatted} readOnly />
        </div>
      ) : (
        <div className="doc-sync-merge__body">
          {hunks.map((hunk) => {
            const choice = hunkChoices[hunk.id] ?? "local";
            const resultLines = hunk.type === "same"
              ? hunk.localLines
              : choice === "local"
                ? hunk.localLines
                : hunk.serverLines;

            return (
              <div
                key={hunk.id}
                className={`doc-sync-merge__hunk-row ${hunk.type === "diff" ? "is-diff" : ""}`}
              >
                {/* Left: Local */}
                <div className={`doc-sync-merge__pane doc-sync-merge__pane--local ${hunk.type === "diff" ? "is-diff" : ""}`}>
                  {hunk.type === "diff" && (
                    <div className="doc-sync-merge__hunk-toolbar">
                      <span>Local ({hunk.localLines.length} dòng)</span>
                      <button
                        className={`doc-sync-merge__pick-btn ${choice === "local" ? "is-active" : ""}`}
                        onClick={() => setHunkChoices((prev) => ({ ...prev, [hunk.id]: "local" }))}
                        title="Dùng bản Local (&gt;&gt;)"
                      >
                        Dùng Local <ChevronsRight size={12} />
                      </button>
                    </div>
                  )}
                  {hunk.localLines.map((line, i) => (
                    <div key={i} className="doc-sync-merge__line">
                      <span className="doc-sync-merge__line-num">{hunk.localStartLine + i}</span>
                      <span className="doc-sync-merge__line-text">{line || " "}</span>
                    </div>
                  ))}
                </div>

                {/* Center: Merged Result */}
                <div className={`doc-sync-merge__pane doc-sync-merge__pane--result ${hunk.type === "diff" ? "is-diff" : ""}`}>
                  {hunk.type === "diff" && (
                    <div className="doc-sync-merge__hunk-toolbar">
                      <span>Đang chọn:</span>
                      <Tag color={choice === "local" ? "gold" : "blue"} style={{ margin: 0 }}>
                        {choice === "local" ? "Local (>>)" : "Server (<<)"}
                      </Tag>
                    </div>
                  )}
                  {resultLines.map((line, i) => (
                    <div key={i} className="doc-sync-merge__line">
                      <span className="doc-sync-merge__line-num">{i + 1}</span>
                      <span className="doc-sync-merge__line-text">{line || " "}</span>
                    </div>
                  ))}
                </div>

                {/* Right: Server */}
                <div className={`doc-sync-merge__pane doc-sync-merge__pane--server ${hunk.type === "diff" ? "is-diff" : ""}`}>
                  {hunk.type === "diff" && (
                    <div className="doc-sync-merge__hunk-toolbar">
                      <button
                        className={`doc-sync-merge__pick-btn ${choice === "server" ? "is-active" : ""}`}
                        onClick={() => setHunkChoices((prev) => ({ ...prev, [hunk.id]: "server" }))}
                        title="Dùng bản Server (&lt;&lt;)"
                      >
                        <ChevronsLeft size={12} /> Dùng Server
                      </button>
                      <span>Server ({hunk.serverLines.length} dòng)</span>
                    </div>
                  )}
                  {hunk.serverLines.map((line, i) => (
                    <div key={i} className="doc-sync-merge__line">
                      <span className="doc-sync-merge__line-num">{hunk.serverStartLine + i}</span>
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
