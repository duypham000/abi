import { useEffect } from "react";
import {
  MicIcon,
  AppWindowIcon,
  LayersIcon,
  PauseIcon,
  PlayIcon,
  SquareIcon,
  Maximize2Icon,
  XIcon,
  RefreshCwIcon,
} from "lucide-react";
import { useGoldenLayout } from "@/presentation/layout/golden/GoldenLayoutContext";
import { PANEL_TYPES } from "@/presentation/layout/golden/panelRegistry";
import type { SttAudioSource } from "@/core/interfaces/stt";
import {
  STT_INSERT_TEXT_EVENT,
  type SttInsertTextDetail,
  useSttStore,
} from "../store/sttStore";
import "./DocSttWidget.scss";

interface DocSttWidgetProps {
  docId: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  editor: any;
  open: boolean;
  onClose: () => void;
}

const INLINE_TEXT_TYPES = new Set([
  "paragraph",
  "heading",
  "bulletListItem",
  "numberedListItem",
  "checkListItem",
  "quote",
]);

function formatTimer(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

export function DocSttWidget({ docId, editor, open, onClose }: DocSttWidgetProps) {
  const { openPanel } = useGoldenLayout();
  const {
    source,
    language,
    targetWindowPid,
    isNativeCapture,
    windows,
    recordingState,
    level,
    pendingCount,
    error,
    setSource,
    setLanguage,
    setTargetWindow,
    refreshHardware,
    startCapture,
    pauseCapture,
    resumeCapture,
    stopCapture,
  } = useSttStore();

  useEffect(() => {
    if (open) {
      void refreshHardware();
    }
  }, [open, refreshHardware]);

  useEffect(() => {
    const onInsert = (event: Event) => {
      const detail = (event as CustomEvent<SttInsertTextDetail>).detail;
      if (!detail || detail.docId !== docId || !detail.text?.trim() || !editor) return;

      const text = detail.text.trim();
      try {
        const cursor = editor.getTextCursorPosition?.();
        const block = cursor?.block;

        if (block && INLINE_TEXT_TYPES.has(block.type)) {
          const existingContent = Array.isArray(block.content)
            ? block.content
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                .map((c: any) => (typeof c?.text === "string" ? c.text : ""))
                .join("")
            : "";
          const prefix =
            existingContent.length > 0 && !/\s$/.test(existingContent) ? " " : "";
          editor.insertInlineContent([{ type: "text", text: `${prefix}${text}`, styles: {} }]);
          return;
        }

        const docBlocks = editor.document ?? [];
        const refBlock = block ?? docBlocks[docBlocks.length - 1];
        if (refBlock) {
          editor.insertBlocks(
            [{ type: "paragraph", content: [{ type: "text", text, styles: {} }] }],
            refBlock,
            "after",
          );
        }
      } catch (err) {
        console.warn("[DocSttWidget] Failed inserting STT text into BlockNote:", err);
      }
    };

    window.addEventListener(STT_INSERT_TEXT_EVENT, onInsert);
    return () => window.removeEventListener(STT_INSERT_TEXT_EVENT, onInsert);
  }, [docId, editor]);

  if (!open) return null;

  const isBusy = recordingState !== "idle";
  const meterPct = Math.min(100, Math.round(level.rms * 650));

  return (
    <div className="doc-stt-widget">
      <div className="doc-stt-widget__sources">
        {(
          [
            { id: "mic", label: "Mic", icon: <MicIcon size={13} /> },
            { id: "window", label: "Window", icon: <AppWindowIcon size={13} /> },
            { id: "all", label: "All", icon: <LayersIcon size={13} /> },
          ] as { id: SttAudioSource; label: string; icon: React.ReactNode }[]
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            disabled={isBusy}
            className={`doc-stt-pill ${source === item.id ? "is-active" : ""}`}
            onClick={() => setSource(item.id)}
          >
            {item.icon} {item.label}
          </button>
        ))}
      </div>

      {(source === "window" || source === "all") && isNativeCapture && (
        <div className="doc-stt-widget__window">
          <select
            disabled={isBusy}
            value={targetWindowPid ?? ""}
            onChange={(e) => {
              const v = e.target.value;
              if (!v) setTargetWindow(null, "");
              else {
                const pid = Number(v);
                const w = windows.find((x) => x.rootPid === pid);
                setTargetWindow(pid, w?.title ?? "");
              }
            }}
          >
            <option value="">
              {source === "all" ? "Toàn hệ thống" : "Chọn cửa sổ..."}
            </option>
            {windows.map((w) => (
              <option key={`${w.hwnd}-${w.rootPid}`} value={w.rootPid}>
                [{w.processName}] {w.title}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="doc-stt-icon-btn"
            disabled={isBusy}
            onClick={() => void refreshHardware()}
            title="Làm mới cửa sổ"
          >
            <RefreshCwIcon size={12} />
          </button>
        </div>
      )}

      <select
        className="doc-stt-widget__lang"
        disabled={isBusy}
        value={language}
        onChange={(e) => setLanguage(e.target.value)}
      >
        <option value="auto">Auto</option>
        <option value="vi">VI</option>
        <option value="en">EN</option>
        <option value="ja">JA</option>
      </select>

      <div className="doc-stt-widget__meter">
        <div className="doc-stt-meter-track">
          <div className="doc-stt-meter-fill" style={{ width: `${meterPct}%` }} />
        </div>
        <span className="doc-stt-timer">
          {formatTimer(level.elapsedMs)}
          {pendingCount > 0 ? ` (${pendingCount})` : ""}
        </span>
      </div>

      <div className="doc-stt-widget__actions">
        {recordingState === "idle" ? (
          <button
            type="button"
            className="doc-stt-action is-start"
            onClick={() => void startCapture(docId)}
          >
            <MicIcon size={13} /> Đọc
          </button>
        ) : (
          <>
            {recordingState === "recording" ? (
              <button
                type="button"
                className="doc-stt-action is-pause"
                onClick={() => void pauseCapture()}
              >
                <PauseIcon size={13} />
              </button>
            ) : recordingState === "paused" ? (
              <button
                type="button"
                className="doc-stt-action is-start"
                onClick={() => void resumeCapture()}
              >
                <PlayIcon size={13} />
              </button>
            ) : null}
            <button
              type="button"
              className="doc-stt-action is-stop"
              disabled={recordingState === "processing"}
              onClick={() => void stopCapture()}
            >
              <SquareIcon size={12} /> Dừng
            </button>
          </>
        )}

        <button
          type="button"
          className="doc-stt-icon-btn"
          title="Mở Panel Speech to Text đầy đủ"
          onClick={() => openPanel(PANEL_TYPES.STT, {}, { singleton: true })}
        >
          <Maximize2Icon size={13} />
        </button>
        <button
          type="button"
          className="doc-stt-icon-btn"
          title="Đóng"
          onClick={onClose}
        >
          <XIcon size={13} />
        </button>
      </div>

      {error && <div className="doc-stt-widget__err">{error}</div>}
    </div>
  );
}
