/**
 * Unified Tauri + Web window identity & visibility lifecycle helper.
 *
 * In Tauri desktop, closing the "main" window hides it to the system tray
 * instead of destroying it, while popups (`search-overlay`, `doc-popup-*`,
 * `panel-popup-*`) mount the same `index.html` entry.
 *
 * This module lets frontend services:
 * 1. Synchronously detect whether they are running in the `"main"` window.
 * 2. Pause background polling while `"main"` is hidden in the tray.
 * 3. Trigger TTL-aware SWR revalidation when `"main"` is shown again.
 */

import { isMobile } from "@/infrastructure/platform";
import { isTauri } from "./sqliteDb";

export const MAIN_SHOWN_EVENT = "tomo:main-shown";
export const MAIN_HIDDEN_EVENT = "tomo:main-hidden";

export interface MainVisibilityPayload {
  reason?: string;
  timestamp?: number;
}

export type WindowVisibilityListener = (visible: boolean, reason: string) => void;

interface TauriInternalsWithMeta {
  metadata?: {
    currentWindow?: {
      label?: string;
    };
  };
}

let cachedLabel: string | null = null;
let windowVisible: boolean =
  typeof document === "undefined" ? true : !document.hidden;
let lastHiddenAt: number | null = null;
let lastShownAt: number = Date.now();
let listenersInitialized = false;
const listeners = new Set<WindowVisibilityListener>();

export function getCurrentWindowLabel(): string {
  if (cachedLabel) return cachedLabel;
  if (typeof window === "undefined") return "main";

  if (!isTauri()) {
    cachedLabel = "main";
    return cachedLabel;
  }

  const internals = (window as unknown as { __TAURI_INTERNALS__?: TauriInternalsWithMeta })
    .__TAURI_INTERNALS__;
  const metaLabel = internals?.metadata?.currentWindow?.label;
  if (typeof metaLabel === "string" && metaLabel.trim().length > 0) {
    cachedLabel = metaLabel.trim();
    return cachedLabel;
  }

  // Fallback by route pathname if Tauri internals metadata is unavailable
  const pathname = window.location.pathname || "";
  if (pathname === "/search" || pathname.startsWith("/search/")) {
    cachedLabel = "search-overlay";
  } else if (pathname.startsWith("/doc-popup")) {
    cachedLabel = "doc-popup";
  } else if (pathname.startsWith("/panel-popup")) {
    cachedLabel = "panel-popup";
  } else if (pathname.includes("splash")) {
    cachedLabel = "splash";
  } else if (pathname.includes("login")) {
    cachedLabel = "login";
  } else {
    cachedLabel = "main";
  }
  return cachedLabel;
}

export function isMainWindow(): boolean {
  if (!isTauri() || isMobile()) return true;
  return getCurrentWindowLabel() === "main";
}

export function isWindowActive(): boolean {
  return windowVisible;
}

export function getLastHiddenAt(): number | null {
  return lastHiddenAt;
}

export function getLastShownAt(): number {
  return lastShownAt;
}

function notifyVisibility(visible: boolean, reason: string): void {
  const now = Date.now();
  if (visible) {
    // Deduplicate redundant visibilitychange + tomo:main-shown bursts within 500ms
    if (windowVisible && now - lastShownAt < 500) {
      return;
    }
    const wasHidden = !windowVisible;
    windowVisible = true;
    lastShownAt = now;
    if (!wasHidden && reason === "visibilitychange") {
      return;
    }
  } else {
    if (!windowVisible) {
      return;
    }
    windowVisible = false;
    lastHiddenAt = now;
  }

  for (const listener of Array.from(listeners)) {
    try {
      listener(visible, reason);
    } catch {
      // isolate subscriber errors
    }
  }
}

function ensureGlobalListeners(): void {
  if (listenersInitialized || typeof window === "undefined") return;
  listenersInitialized = true;

  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", () => {
      notifyVisibility(!document.hidden, "visibilitychange");
    });
  }

  if (isTauri() && isMainWindow()) {
    void import("@tauri-apps/api/event")
      .then(({ listen }) => {
        void listen<MainVisibilityPayload>(MAIN_SHOWN_EVENT, (event) => {
          notifyVisibility(true, event.payload?.reason || "tauri-shown");
        });
        void listen<MainVisibilityPayload>(MAIN_HIDDEN_EVENT, (event) => {
          notifyVisibility(false, event.payload?.reason || "tauri-hidden");
        });
      })
      .catch(() => {
        // non-fatal if event API is unavailable
      });
  }
}

/**
 * Subscribe to main-window hide/show & document visibility transitions.
 * Safe to call from multiple components/hooks (shares a single global listener).
 */
export function subscribeMainWindowVisibility(
  listener: WindowVisibilityListener
): () => void {
  ensureGlobalListeners();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
