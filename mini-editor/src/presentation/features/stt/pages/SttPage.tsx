import { useEffect, useMemo, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { message } from "antd";
import {
  MicIcon,
  AppWindowIcon,
  LayersIcon,
  RefreshCwIcon,
  SquareIcon,
  PauseIcon,
  PlayIcon,
  UploadIcon,
  CopyIcon,
  FilePlusIcon,
  CornerDownLeftIcon,
  Trash2Icon,
  HistoryIcon,
  CheckIcon,
  SparklesIcon,
  AlertCircleIcon,
  Volume2Icon,
} from "lucide-react";
import { useGoldenLayout } from "@/presentation/layout/golden/GoldenLayoutContext";
import { PANEL_TYPES } from "@/presentation/layout/golden/panelRegistry";
import { useGetSttStatusQuery } from "@/infrastructure/api/sttApi";
import { docsApi } from "@/infrastructure/api/docsApi";
import { addRecent } from "@/presentation/features/docs/utils/recentDocs";
import type { AppDispatch, RootState } from "@/presentation/store";
import type { SttAudioSource, SttCaptureMode, SttProviderChoice } from "@/core/interfaces/stt";
import { STT_INSERT_TEXT_EVENT, type SttInsertTextDetail, useSttStore } from "../store/sttStore";
import "./SttPage.scss";

const LANGUAGE_OPTIONS = [
  { value: "auto", label: "Tự động (Auto)" },
  { value: "vi", label: "Tiếng Việt (vi)" },
  { value: "en", label: "English (en)" },
  { value: "ja", label: "日本語 (ja)" },
  { value: "ko", label: "한국어 (ko)" },
  { value: "zh", label: "中文 (zh)" },
  { value: "fr", label: "Français (fr)" },
  { value: "de", label: "Deutsch (de)" },
];

const PROVIDER_OPTIONS: { value: SttProviderChoice; label: string }[] = [
  { value: "auto", label: "Xoay vòng (Deepgram ⇄ Groq)" },
  { value: "deepgram", label: "Chỉ Deepgram (Nova-3)" },
  { value: "groq", label: "Chỉ Groq (Whisper-large-v3)" },
];

function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export default function SttPage({ panelMode }: { panelMode?: boolean }) {
  const dispatch = useDispatch<AppDispatch>();
  const { openPanel } = useGoldenLayout();
  const currentDocId = useSelector((s: RootState) => s.docs.currentDocId);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [showHistory, setShowHistory] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  const {
    data: backendStatus,
    isFetching: statusLoading,
    refetch: refetchStatus,
  } = useGetSttStatusQuery(undefined, { pollingInterval: 30000 });

  const {
    source,
    mode,
    provider,
    language,
    prompt,
    micDeviceId,
    targetWindowPid,
    micGain,
    systemGain,
    isNativeCapture,
    devices,
    windows,
    loadingHardware,
    recordingState,
    level,
    entries,
    pendingCount,
    error,
    history,
    setSource,
    setMode,
    setProvider,
    setLanguage,
    setPrompt,
    setMicDeviceId,
    setTargetWindow,
    setMicGain,
    setSystemGain,
    clearError,
    refreshHardware,
    startCapture,
    pauseCapture,
    resumeCapture,
    stopCapture,
    transcribeFile,
    updateEntryText,
    removeEntry,
    clearEntries,
    loadHistory,
    saveCurrentToHistory,
    deleteHistorySession,
    loadHistorySession,
  } = useSttStore();

  useEffect(() => {
    void refreshHardware();
    void loadHistory();
  }, [refreshHardware, loadHistory]);

  const isBusy = recordingState !== "idle";
  const fullTranscript = useMemo(
    () =>
      entries
        .filter((e) => e.status === "done" && e.text.trim())
        .map((e) => e.text.trim())
        .join(" "),
    [entries],
  );

  const levelPercent = Math.min(100, Math.round(level.rms * 650));

  const handleCopyAll = async () => {
    if (!fullTranscript) return;
    await navigator.clipboard.writeText(fullTranscript);
    message.success("Đã sao chép toàn bộ nội dung");
  };

  const handleCreateDoc = async () => {
    const doneEntries = entries.filter((e) => e.status === "done" && e.text.trim());
    if (doneEntries.length === 0) {
      message.warning("Chưa có nội dung để tạo tài liệu.");
      return;
    }
    try {
      const blocks = doneEntries.map((e) => ({
        type: "paragraph",
        content: [{ type: "text", text: e.text.trim(), styles: {} }],
      }));
      const title = `Transcript ${new Date().toLocaleString("vi-VN", {
        hour: "2-digit",
        minute: "2-digit",
        day: "2-digit",
        month: "2-digit",
      })}`;
      const doc = await dispatch(
        docsApi.endpoints.createDoc.initiate({
          title,
          content: JSON.stringify(blocks),
          metadata: null,
          lastSync: null,
          status: 0,
        }),
      ).unwrap();
      if (doc?.id) {
        addRecent({ id: doc.id, title: doc.title || title });
        openPanel(PANEL_TYPES.DOC_EDITOR, { id: doc.id }, { title: doc.title || title, singleton: true });
        message.success("Đã tạo tài liệu mới từ bản ghi");
      }
    } catch (err) {
      message.error(`Không thể tạo Doc: ${String(err)}`);
    }
  };

  const handleInsertToCurrentDoc = () => {
    if (!currentDocId) {
      message.info("Chưa có tài liệu nào đang mở. Hãy mở một Doc hoặc chọn 'Tạo Doc mới'.");
      return;
    }
    if (!fullTranscript) return;
    window.dispatchEvent(
      new CustomEvent<SttInsertTextDetail>(STT_INSERT_TEXT_EVENT, {
        detail: {
          docId: currentDocId,
          text: fullTranscript,
          entryId: `manual-${Date.now()}`,
        },
      }),
    );
    openPanel(PANEL_TYPES.DOC_EDITOR, { id: currentDocId }, { singleton: true });
    message.success("Đã chèn nội dung vào tài liệu đang mở");
  };

  const handleFilesSelected = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    void transcribeFile(files[0]);
  };

  return (
    <div className={`stt-page${panelMode ? " stt-page--panel" : ""}`}>
      {/* Header & Gateway Status */}
      <header className="stt-header">
        <div className="stt-header__title-group">
          <div className="stt-header__icon">
            <MicIcon size={18} />
          </div>
          <div>
            <h2>Speech to Text</h2>
            <p className="stt-header__subtitle">
              {isNativeCapture ? "Windows WASAPI Native" : "WebAudio Mode"} · Deepgram ⇄ Groq Gateway
            </p>
          </div>
        </div>

        <div className="stt-header__status">
          {(backendStatus?.providers ?? []).map((p) => (
            <span
              key={p.provider}
              className={`stt-provider-pill ${p.healthyKeys > 0 ? "is-healthy" : p.available ? "is-cooldown" : "is-offline"}`}
              title={`${p.provider} (${p.model}) — ${p.healthyKeys}/${p.configuredKeys} key sẵn sàng`}
            >
              <span className="stt-dot" />
              {p.provider === "deepgram" ? "Deepgram" : "Groq"}
              <small>{p.healthyKeys}/{p.configuredKeys}</small>
            </span>
          ))}
          {(!backendStatus || backendStatus.providers.length === 0) && (
            <span className="stt-provider-pill is-offline">
              <span className="stt-dot" />
              {statusLoading ? "Đang kiểm tra..." : "Chưa cấu hình key"}
            </span>
          )}
          <button
            className="stt-icon-btn"
            onClick={() => void refetchStatus()}
            title="Làm mới trạng thái Deepgram / Groq"
          >
            <RefreshCwIcon size={14} className={statusLoading ? "spin" : ""} />
          </button>
          <button
            className={`stt-icon-btn ${showHistory ? "is-active" : ""}`}
            onClick={() => setShowHistory((v) => !v)}
            title="Lịch sử phiên ghi âm"
          >
            <HistoryIcon size={14} />
          </button>
        </div>
      </header>

      <div className="stt-body">
        <div className="stt-main-col">
          {/* Source Selector Card */}
          <section className="stt-card">
            <div className="stt-source-tabs">
              {(
                [
                  { id: "mic", label: "Mic", desc: "Thu từ micro", icon: <MicIcon size={15} /> },
                  {
                    id: "window",
                    label: "Window",
                    desc: isNativeCapture ? "Âm thanh 1 cửa sổ" : "Chọn cửa sổ chia sẻ",
                    icon: <AppWindowIcon size={15} />,
                  },
                  {
                    id: "all",
                    label: "All",
                    desc: "Mic + Âm thanh máy tính",
                    icon: <LayersIcon size={15} />,
                  },
                ] as { id: SttAudioSource; label: string; desc: string; icon: React.ReactNode }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  disabled={isBusy}
                  className={`stt-source-tab ${source === tab.id ? "is-active" : ""}`}
                  onClick={() => setSource(tab.id)}
                >
                  <span className="stt-source-tab__icon">{tab.icon}</span>
                  <span className="stt-source-tab__text">
                    <strong>{tab.label}</strong>
                    <small>{tab.desc}</small>
                  </span>
                </button>
              ))}
            </div>

            {/* Source Specific Controls */}
            <div className="stt-source-config">
              {(source === "mic" || source === "all") && (
                <div className="stt-field">
                  <label>Microphone</label>
                  <div className="stt-field__row">
                    <select
                      disabled={isBusy}
                      value={micDeviceId}
                      onChange={(e) => setMicDeviceId(e.target.value)}
                    >
                      {devices.length === 0 && <option value="">Mặc định hệ thống</option>}
                      {devices.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name} {d.isDefault ? "(Mặc định)" : ""}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={isBusy || loadingHardware}
                      className="stt-icon-btn"
                      onClick={() => void refreshHardware()}
                      title="Quét lại thiết bị"
                    >
                      <RefreshCwIcon size={14} className={loadingHardware ? "spin" : ""} />
                    </button>
                  </div>
                </div>
              )}

              {(source === "window" || source === "all") && isNativeCapture && (
                <div className="stt-field">
                  <label>
                    {source === "all"
                      ? "Nguồn âm thanh máy tính (tuỳ chọn 1 cửa sổ hoặc toàn hệ thống)"
                      : "Cửa sổ ứng dụng mục tiêu"}
                  </label>
                  <div className="stt-field__row">
                    <select
                      disabled={isBusy}
                      value={targetWindowPid ?? ""}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (!val) {
                          setTargetWindow(null, "");
                        } else {
                          const pid = Number(val);
                          const win = windows.find((w) => w.rootPid === pid);
                          setTargetWindow(pid, win?.title ?? "");
                        }
                      }}
                    >
                      <option value="">
                        {source === "all"
                          ? "Toàn bộ âm thanh hệ thống (System Loopback)"
                          : "-- Chọn cửa sổ đang mở --"}
                      </option>
                      {windows.map((w) => (
                        <option key={`${w.hwnd}-${w.rootPid}`} value={w.rootPid}>
                          [{w.processName}] {w.title}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={isBusy || loadingHardware}
                      className="stt-icon-btn"
                      onClick={() => void refreshHardware()}
                      title="Làm mới danh sách cửa sổ"
                    >
                      <RefreshCwIcon size={14} className={loadingHardware ? "spin" : ""} />
                    </button>
                  </div>
                </div>
              )}

              {source === "all" && (
                <div className="stt-gains">
                  <div className="stt-gain-slider">
                    <span>
                      <MicIcon size={12} /> Mic: {Math.round(micGain * 100)}%
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={1.5}
                      step={0.05}
                      value={micGain}
                      onChange={(e) => setMicGain(Number(e.target.value))}
                    />
                  </div>
                  <div className="stt-gain-slider">
                    <span>
                      <Volume2Icon size={12} /> Hệ thống: {Math.round(systemGain * 100)}%
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={1.5}
                      step={0.05}
                      value={systemGain}
                      onChange={(e) => setSystemGain(Number(e.target.value))}
                    />
                  </div>
                </div>
              )}

              {!isNativeCapture && (source === "window" || source === "all") && (
                <p className="stt-hint">
                  Chế độ Web sẽ mở hộp thoại chọn cửa sổ/tab trình duyệt — nhớ bật{" "}
                  <strong>Chia sẻ âm thanh (Share audio)</strong>.
                </p>
              )}
            </div>

            {/* Mode, Language, Provider, Prompt */}
            <div className="stt-options-grid">
              <div className="stt-field">
                <label>Chế độ</label>
                <select
                  disabled={isBusy}
                  value={mode}
                  onChange={(e) => setMode(e.target.value as SttCaptureMode)}
                >
                  <option value="near-realtime">Near-Realtime (Tự ngắt câu)</option>
                  <option value="full">Ghi trọn bản (Batch)</option>
                </select>
              </div>
              <div className="stt-field">
                <label>Ngôn ngữ</label>
                <select
                  disabled={isBusy}
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                >
                  {LANGUAGE_OPTIONS.map((l) => (
                    <option key={l.value} value={l.value}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="stt-field">
                <label>Điều phối AI</label>
                <select
                  disabled={isBusy}
                  value={provider}
                  onChange={(e) => setProvider(e.target.value as SttProviderChoice)}
                >
                  {PROVIDER_OPTIONS.map((p) => {
                    const activeModel = backendStatus?.providers.find((bp) => bp.provider === p.value)?.model;
                    const label =
                      p.value === "groq" && activeModel
                        ? `Chỉ Groq (${activeModel})`
                        : p.value === "deepgram" && activeModel
                          ? `Chỉ Deepgram (${activeModel})`
                          : p.label;
                    return (
                      <option key={p.value} value={p.value}>
                        {label}
                      </option>
                    );
                  })}
                </select>
              </div>
              <div className="stt-field">
                <label>Từ khoá ngữ cảnh (tuỳ chọn)</label>
                <input
                  type="text"
                  disabled={isBusy}
                  placeholder="Vd: Tomo, BlockNote, Kubernetes..."
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                />
              </div>
            </div>
          </section>

          {/* Recorder Controls & Audio Dropzone */}
          <section
            className={`stt-recorder ${dragActive ? "is-drag" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              if (!isBusy) setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              if (!isBusy) handleFilesSelected(e.dataTransfer.files);
            }}
          >
            <div className="stt-recorder__left">
              {recordingState === "idle" ? (
                <button
                  type="button"
                  className="stt-btn stt-btn--primary"
                  onClick={() => void startCapture()}
                >
                  <MicIcon size={16} /> Bắt đầu thu âm
                </button>
              ) : (
                <>
                  {recordingState === "recording" ? (
                    <button
                      type="button"
                      className="stt-btn stt-btn--secondary"
                      onClick={() => void pauseCapture()}
                    >
                      <PauseIcon size={15} /> Tạm dừng
                    </button>
                  ) : recordingState === "paused" ? (
                    <button
                      type="button"
                      className="stt-btn stt-btn--primary"
                      onClick={() => void resumeCapture()}
                    >
                      <PlayIcon size={15} /> Tiếp tục
                    </button>
                  ) : null}

                  <button
                    type="button"
                    className="stt-btn stt-btn--danger"
                    disabled={recordingState === "processing" || recordingState === "starting"}
                    onClick={() => void stopCapture()}
                  >
                    <SquareIcon size={14} />{" "}
                    {recordingState === "processing" ? "Đang xử lý..." : "Dừng"}
                  </button>
                </>
              )}

              <input
                ref={fileInputRef}
                type="file"
                accept="audio/*,.wav,.mp3,.m4a,.webm,.ogg,.flac"
                hidden
                onChange={(e) => {
                  handleFilesSelected(e.target.files);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                className="stt-btn stt-btn--ghost"
                disabled={isBusy}
                onClick={() => fileInputRef.current?.click()}
                title="Tải lên hoặc kéo-thả file âm thanh"
              >
                <UploadIcon size={14} /> Upload file
              </button>
            </div>

            <div className="stt-recorder__meter">
              <div className="stt-meter-bar">
                <div className="stt-meter-bar__fill" style={{ width: `${levelPercent}%` }} />
              </div>
              <span className={`stt-vad-badge ${level.isSpeaking ? "is-speaking" : ""}`}>
                {recordingState === "recording"
                  ? level.isSpeaking
                    ? "Đang nói"
                    : "Lắng nghe"
                  : recordingState === "paused"
                    ? "Tạm dừng"
                    : recordingState === "processing"
                      ? `Đang dịch (${pendingCount})`
                      : "Sẵn sàng"}
              </span>
              <span className="stt-timer">{formatDuration(level.elapsedMs)}</span>
            </div>
          </section>

          {error && (
            <div className="stt-error-banner">
              <AlertCircleIcon size={15} />
              <span>{error}</span>
              <button type="button" onClick={clearError}>
                Đóng
              </button>
            </div>
          )}

          {/* Transcript Timeline */}
          <section className="stt-transcript-card">
            <div className="stt-transcript-card__bar">
              <span>
                Kết quả ({entries.filter((e) => e.status === "done").length} đoạn
                {pendingCount > 0 ? ` · ${pendingCount} đang xử lý` : ""})
              </span>
              <div className="stt-transcript-card__actions">
                <button
                  type="button"
                  className="stt-btn stt-btn--sm"
                  disabled={!fullTranscript}
                  onClick={() => void handleCopyAll()}
                >
                  <CopyIcon size={13} /> Sao chép
                </button>
                <button
                  type="button"
                  className="stt-btn stt-btn--sm"
                  disabled={!fullTranscript}
                  onClick={handleInsertToCurrentDoc}
                >
                  <CornerDownLeftIcon size={13} /> Chèn vào Doc
                </button>
                <button
                  type="button"
                  className="stt-btn stt-btn--sm stt-btn--accent"
                  disabled={!fullTranscript}
                  onClick={() => void handleCreateDoc()}
                >
                  <FilePlusIcon size={13} /> Tạo Doc mới
                </button>
                <button
                  type="button"
                  className="stt-btn stt-btn--sm stt-btn--ghost"
                  disabled={entries.length === 0}
                  onClick={() => {
                    void saveCurrentToHistory();
                    message.success("Đã lưu vào lịch sử STT");
                  }}
                >
                  Lưu
                </button>
                <button
                  type="button"
                  className="stt-icon-btn"
                  disabled={entries.length === 0 || isBusy}
                  onClick={clearEntries}
                  title="Xoá danh sách"
                >
                  <Trash2Icon size={14} />
                </button>
              </div>
            </div>

            <div className="stt-transcript-list">
              {entries.length === 0 ? (
                <div className="stt-empty">
                  <SparklesIcon size={24} />
                  <p>
                    Chọn nguồn <strong>Mic</strong>, <strong>Window</strong> hoặc{" "}
                    <strong>All</strong> rồi nhấn <strong>Bắt đầu thu âm</strong>, hoặc kéo-thả file
                    âm thanh vào đây.
                  </p>
                </div>
              ) : (
                entries.map((entry) => (
                  <div key={entry.id} className={`stt-entry is-${entry.status}`}>
                    <div className="stt-entry__meta">
                      <span className="stt-entry__time">{formatDuration(entry.timestampMs)}</span>
                      {entry.provider && (
                        <span className={`stt-badge stt-badge--${entry.provider}`}>
                          {entry.provider === "deepgram" ? "Deepgram" : "Groq"} · {entry.model}
                        </span>
                      )}
                      {entry.fallbackUsed && <span className="stt-badge stt-badge--failover">Failover</span>}
                      {entry.latencyMs != null && (
                        <span className="stt-entry__latency">{entry.latencyMs}ms</span>
                      )}
                      <div className="stt-entry__tools">
                        {entry.status === "done" && (
                          <button
                            type="button"
                            className="stt-icon-btn"
                            title="Sao chép đoạn"
                            onClick={async () => {
                              await navigator.clipboard.writeText(entry.text);
                              setCopiedId(entry.id);
                              setTimeout(() => setCopiedId(null), 1200);
                            }}
                          >
                            {copiedId === entry.id ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
                          </button>
                        )}
                        <button
                          type="button"
                          className="stt-icon-btn"
                          title="Xoá đoạn"
                          onClick={() => removeEntry(entry.id)}
                        >
                          <Trash2Icon size={12} />
                        </button>
                      </div>
                    </div>

                    {entry.status === "pending" ? (
                      <p className="stt-entry__pending">Đang chuyển giọng nói thành văn bản…</p>
                    ) : entry.status === "error" ? (
                      <p className="stt-entry__err">{entry.error || "Không thể nhận diện"}</p>
                    ) : editingId === entry.id ? (
                      <textarea
                        className="stt-entry__editor"
                        autoFocus
                        rows={2}
                        value={entry.text}
                        onChange={(e) => updateEntryText(entry.id, e.target.value)}
                        onBlur={() => setEditingId(null)}
                      />
                    ) : (
                      <p
                        className="stt-entry__text"
                        title="Nhấn để chỉnh sửa"
                        onClick={() => setEditingId(entry.id)}
                      >
                        {entry.text}
                      </p>
                    )}
                  </div>
                ))
              )}
            </div>
          </section>
        </div>

        {/* History Drawer */}
        {showHistory && (
          <aside className="stt-history-drawer">
            <div className="stt-history-drawer__header">
              <strong>Lịch sử gần đây</strong>
              <span>{history.length}</span>
            </div>
            {history.length === 0 ? (
              <p className="stt-history-empty">Chưa có phiên nào được lưu.</p>
            ) : (
              <div className="stt-history-list">
                {history.map((h) => (
                  <div key={h.id} className="stt-history-item">
                    <div
                      className="stt-history-item__main"
                      onClick={() => loadHistorySession(h)}
                    >
                      <strong>
                        {h.source.toUpperCase()} · {formatDuration(h.durationMs)}
                      </strong>
                      <small>{new Date(h.createdAt).toLocaleString("vi-VN")}</small>
                      <p>{h.entries.map((e) => e.text).join(" ").slice(0, 90)}…</p>
                    </div>
                    <button
                      type="button"
                      className="stt-icon-btn"
                      onClick={() => void deleteHistorySession(h.id)}
                    >
                      <Trash2Icon size={12} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}
