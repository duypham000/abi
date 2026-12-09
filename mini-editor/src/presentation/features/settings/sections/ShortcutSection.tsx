import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useDispatch, useSelector } from "react-redux";
import { message } from "antd";
import { RootState, AppDispatch } from "@/presentation/store";
import {
  DEFAULT_SHORTCUTS,
  updateShortcut,
  resetShortcuts,
  ShortcutSettings,
} from "@/presentation/store/settingsSlice";
import {
  registerShortcut,
  unregisterShortcut,
  isShortcutRegistered,
} from "@/infrastructure/tauri/shortcutService";
import "@/presentation/features/settings/pages/SettingsPage/SettingsPage.scss";
import "./ShortcutSection.scss";

const SHORTCUT_LABELS: Record<keyof ShortcutSettings, string> = {
  quickCreateDoc: "Quick create doc",
  showMainWindow: "Show main window",
  openSearch: "Open search overlay",
};

const SHORTCUT_DESCS: Record<keyof ShortcutSettings, string> = {
  quickCreateDoc: "Open a new doc in a small floating window",
  showMainWindow: "Bring the Tomo window to the front",
  openSearch: "Open the fullscreen search overlay",
};

// A single recorded key: `accel` is the Tauri accelerator token used for
// registration, `display` is the friendly label shown while recording.
interface KeyToken {
  accel: string;
  display: string;
  isModifier: boolean;
}

// Hardware-only keys that should never be recorded. The Fn key fires
// inconsistently across laptops (often not at all; sometimes as e.key="Fn"
// or e.code="Fn"). Explicitly block them so they cannot accidentally shadow a
// real modifier (e.g. when BIOS fn/ctrl swap is active).
const BLOCKED_KEYS = new Set(["Fn", "FnLock", "Symbol", "SymbolLock", "Hyper"]);

// Map the four modifiers by their stable `e.key`. Note: the hardware "Fn" key
// generally does NOT emit a JS keydown on most laptops, so it cannot be
// captured here. The Windows/Super key arrives as `e.key === "Meta"`.
const MODIFIER_TOKENS: Record<string, KeyToken> = {
  Control: { accel: "Control", display: "Ctrl", isModifier: true },
  Shift: { accel: "Shift", display: "Shift", isModifier: true },
  Alt: { accel: "Alt", display: "Alt", isModifier: true },
  Meta: { accel: "Super", display: "Win", isModifier: true },
};

// Canonical ordering of modifiers in the final accelerator string.
const MODIFIER_ORDER = ["Control", "Alt", "Shift", "Super"];

// Map non-modifier keys via `e.code` (layout-stable) to a Tauri accelerator key
// name. Using `e.code` rather than `e.key` avoids the broken `Shift+1 → "!"`
// problem that produced unregistrable accelerator strings.
function codeToAccel(code: string, fallbackKey: string): string | null {
  if (code.startsWith("Key")) return code.slice(3); // KeyN -> N
  if (code.startsWith("Digit")) return code.slice(5); // Digit1 -> 1
  if (code.startsWith("Numpad")) return code; // Numpad0, NumpadAdd, ...
  if (/^F\d{1,2}$/.test(code)) return code; // F1..F24
  if (code.startsWith("Arrow")) return code.slice(5); // ArrowUp -> Up

  const direct: Record<string, string> = {
    Space: "Space",
    Enter: "Enter",
    Tab: "Tab",
    Backspace: "Backspace",
    Delete: "Delete",
    Escape: "Escape",
    Home: "Home",
    End: "End",
    PageUp: "PageUp",
    PageDown: "PageDown",
    Insert: "Insert",
    Minus: "-",
    Equal: "=",
    BracketLeft: "[",
    BracketRight: "]",
    Backslash: "\\",
    Semicolon: ";",
    Quote: "'",
    Comma: ",",
    Period: ".",
    Slash: "/",
    Backquote: "`",
  };
  if (direct[code]) return direct[code];

  // Fallback: single printable character from e.key.
  if (fallbackKey && fallbackKey.length === 1) return fallbackKey.toUpperCase();
  return null;
}

function keyToToken(e: KeyboardEvent): KeyToken | null {
  if (BLOCKED_KEYS.has(e.key) || BLOCKED_KEYS.has(e.code)) return null;
  const mod = MODIFIER_TOKENS[e.key];
  if (mod) return mod;

  const accel = codeToAccel(e.code, e.key);
  if (!accel) return null;
  return { accel, display: accel, isModifier: false };
}

// Build the final combo from the set of pressed tokens: modifiers first (in
// canonical order), then the single main key.
function buildCombo(tokens: KeyToken[]): {
  accel: string;
  display: string;
  valid: boolean;
} {
  const mods = tokens.filter((t) => t.isModifier);
  const keys = tokens.filter((t) => !t.isModifier);

  const orderedMods = MODIFIER_ORDER.map((m) =>
    mods.find((t) => t.accel === m)
  ).filter((t): t is KeyToken => Boolean(t));

  // A single function/standalone key (e.g. F5) is allowed; only a
  // modifier-only combo is rejected (Tauri can't register those).
  const mainKey = keys[0];
  const ordered = mainKey ? [...orderedMods, mainKey] : orderedMods;
  const valid = Boolean(mainKey);

  return {
    accel: ordered.map((t) => t.accel).join("+"),
    display: ordered.map((t) => t.display).join("+"),
    valid,
  };
}

function formatAccelForDisplay(accel: string): string {
  const isMac =
    typeof navigator !== "undefined" && /Mac|iPhone|iPad/i.test(navigator.platform);
  return accel
    .split("+")
    .map((part) => {
      if (part === "CommandOrControl") return isMac ? "Cmd" : "Ctrl";
      if (part === "Control") return "Ctrl";
      if (part === "Super") return isMac ? "Cmd" : "Win";
      return part;
    })
    .join("+");
}

interface ShortcutRecorderProps {
  value: string;
  savedValue: string;
  onChange: (value: string) => void;
  onConflict?: (accel: string) => string | null;
}

function ShortcutRecorder({
  value,
  savedValue,
  onChange,
  onConflict,
}: ShortcutRecorderProps) {
  const [recording, setRecording] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [conflict, setConflict] = useState<string | null>(null);
  const ref = useRef<HTMLButtonElement>(null);
  // Ordered set of currently-pressed tokens, keyed by accel. Kept in a ref so
  // the keydown/keyup handlers always read the live set (no stale closures).
  const downKeys = useRef<Map<string, KeyToken>>(new Map());

  const stop = useCallback(() => {
    setRecording(false);
    downKeys.current.clear();
  }, []);

  // Cancel without recording anything (mouse interaction / focus loss).
  const cancel = useCallback(() => {
    setPreview(null);
    setConflict(null);
    stop();
  }, [stop]);

  const handleKeyDown = useCallback((e: KeyboardEvent) => {
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat) return; // ignore auto-repeat, but still swallow the event
    const token = keyToToken(e);
    if (!token) return;
    if (!downKeys.current.has(token.accel)) {
      downKeys.current.set(token.accel, token);
    }
    const { display } = buildCombo([...downKeys.current.values()]);
    setPreview(display);
  }, []);

  // First keyup ends the session: finalize with the accumulated key set.
  const handleKeyUp = useCallback(
    (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      const tokens = [...downKeys.current.values()];
      const { accel, display, valid } = buildCombo(tokens);
      if (!valid) {
        // Modifier-only — nothing to register; keep listening for a real combo.
        return;
      }
      setPreview(display);
      onChange(accel);
      const local = onConflict?.(accel) ?? null;
      setConflict(local);
      stop();

      // Best-effort OS-level check: warn if the combo is already registered as
      // a global shortcut by another app/binding. Skip if it is already this
      // action's own saved shortcut or a local duplicate was already reported.
      if (!local && accel !== savedValue) {
        isShortcutRegistered(accel)
          .then((taken) => {
            if (taken) setConflict("Phím tắt này đã được đăng ký — sẽ ghi đè");
          })
          .catch(() => {});
      }
    },
    [onChange, onConflict, savedValue, stop]
  );

  useEffect(() => {
    if (!recording) return;

    const onMouse = (e: Event) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      cancel();
    };
    const onVisibility = () => cancel();

    // Capture phase + stopImmediatePropagation isolates the recording from the
    // rest of the app while it is active.
    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("keyup", handleKeyUp, true);
    window.addEventListener("mousedown", onMouse, true);
    window.addEventListener("click", onMouse, true);
    window.addEventListener("contextmenu", onMouse, true);
    window.addEventListener("wheel", onMouse, true);
    window.addEventListener("blur", onVisibility, true);
    document.addEventListener("visibilitychange", onVisibility, true);

    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("keyup", handleKeyUp, true);
      window.removeEventListener("mousedown", onMouse, true);
      window.removeEventListener("click", onMouse, true);
      window.removeEventListener("contextmenu", onMouse, true);
      window.removeEventListener("wheel", onMouse, true);
      window.removeEventListener("blur", onVisibility, true);
      document.removeEventListener("visibilitychange", onVisibility, true);
    };
  }, [recording, handleKeyDown, handleKeyUp, cancel]);

  const displayValue = recording
    ? preview ?? "Press keys…"
    : formatAccelForDisplay(value);

  return (
    <div className="shortcut-recorder-wrap">
      <button
        ref={ref}
        className={`shortcut-recorder ${recording ? "recording" : ""}`}
        onClick={() => {
          downKeys.current.clear();
          setPreview(null);
          setConflict(null);
          setRecording(true);
        }}
        title={recording ? "Press a key combination" : "Click to record shortcut"}
      >
        <kbd className="shortcut-kbd">{displayValue}</kbd>
        {recording && <span className="shortcut-recording-hint">recording…</span>}
      </button>
      {conflict && <div className="shortcut-conflict">{conflict}</div>}
    </div>
  );
}

export default function ShortcutSection() {
  const dispatch = useDispatch<AppDispatch>();
  const { shortcuts } = useSelector((state: RootState) => state.settings);
  const [pending, setPending] = useState<Partial<ShortcutSettings>>({});
  const [saving, setSaving] = useState(false);

  const effectiveShortcuts = useMemo<ShortcutSettings>(
    () => ({ ...shortcuts, ...pending }),
    [shortcuts, pending]
  );

  const hasPending = Object.keys(pending).length > 0;

  const hasDuplicateShortcuts = useMemo(() => {
    const seen = new Set<string>();
    for (const val of Object.values(effectiveShortcuts)) {
      const normalized = val.trim().toLowerCase();
      if (!normalized) continue;
      if (seen.has(normalized)) return true;
      seen.add(normalized);
    }
    return false;
  }, [effectiveShortcuts]);

  const handleChange = (key: keyof ShortcutSettings, value: string) => {
    setPending((prev) => {
      if (value === shortcuts[key]) {
        const next = { ...prev };
        delete next[key];
        return next;
      }
      return { ...prev, [key]: value };
    });
  };

  const handleSave = async () => {
    if (hasDuplicateShortcuts) {
      message.error("Có phím tắt bị trùng nhau. Vui lòng chọn tổ hợp khác.");
      return;
    }

    setSaving(true);
    try {
      const entries = Object.entries(pending) as [
        keyof ShortcutSettings,
        string
      ][];

      // 1. Unregister all changed old shortcuts first so swapping two shortcuts
      //    in a single Save never unregisters the newly bound key.
      const toUnregister = new Set<string>();
      for (const [key] of entries) {
        const old = shortcuts[key];
        if (old) toUnregister.add(old);
      }
      for (const old of toUnregister) {
        await unregisterShortcut(old).catch(() => {});
      }

      // 2. Register all changed new shortcuts and persist to Redux/SQLite.
      const failed: string[] = [];
      for (const [key, value] of entries) {
        try {
          await registerShortcut(value, key);
          dispatch(updateShortcut({ key, value }));
        } catch (err) {
          failed.push(`${SHORTCUT_LABELS[key]} (${String(err)})`);
          // Restore previous shortcut binding if registration failed.
          const old = shortcuts[key];
          if (old) {
            await registerShortcut(old, key).catch(() => {});
          }
        }
      }

      if (failed.length > 0) {
        message.error(`Không thể đăng ký phím tắt: ${failed.join(", ")}`);
      } else {
        setPending({});
        message.success("Đã lưu phím tắt");
      }
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setSaving(true);
    try {
      const uniqueOld = new Set(Object.values(shortcuts).filter(Boolean));
      for (const value of uniqueOld) {
        await unregisterShortcut(value).catch(() => {});
      }

      const defaultEntries = Object.entries(DEFAULT_SHORTCUTS) as [
        keyof ShortcutSettings,
        string
      ][];
      for (const [key, value] of defaultEntries) {
        await registerShortcut(value, key).catch(() => {});
      }

      dispatch(resetShortcuts());
      setPending({});
      message.success("Đã khôi phục phím tắt mặc định");
    } finally {
      setSaving(false);
    }
  };

  const currentValue = (key: keyof ShortcutSettings) =>
    pending[key] ?? shortcuts[key];

  // Warn if the recorded combo duplicates another binding (saved or pending).
  const checkConflict =
    (key: keyof ShortcutSettings) => (accel: string): string | null => {
      for (const other of Object.keys(SHORTCUT_LABELS) as (keyof ShortcutSettings)[]) {
        if (other === key) continue;
        if (currentValue(other).toLowerCase() === accel.toLowerCase()) {
          return `Trùng với "${SHORTCUT_LABELS[other]}"`;
        }
      }
      return null;
    };

  return (
    <div>
      <h2 className="settings-section-title">Shortcuts</h2>

      <div className="settings-card">
        {(Object.keys(SHORTCUT_LABELS) as (keyof ShortcutSettings)[]).map(
          (key) => (
            <div className="settings-row" key={key}>
              <div>
                <div className="settings-row-label">{SHORTCUT_LABELS[key]}</div>
                <div className="settings-row-desc">{SHORTCUT_DESCS[key]}</div>
              </div>
              <ShortcutRecorder
                value={currentValue(key)}
                savedValue={shortcuts[key]}
                onChange={(v) => handleChange(key, v)}
                onConflict={checkConflict(key)}
              />
            </div>
          )
        )}
      </div>

      <div className="shortcut-actions">
        <button
          className="settings-btn primary"
          onClick={handleSave}
          disabled={!hasPending || saving || hasDuplicateShortcuts}
        >
          {saving ? "Saving…" : "Save"}
        </button>
        <button
          className="settings-btn"
          onClick={handleReset}
          disabled={saving}
        >
          Reset to defaults
        </button>
      </div>
    </div>
  );
}
