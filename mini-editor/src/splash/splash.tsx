/**
 * Ultra-lightweight splash entry point.
 *
 * `splash.html` already paints the branded `#boot-splash` inline on frame 0
 * with zero JS overhead. Meanwhile, Rust `setup()` has already pre-created the
 * `main` (or `login`) window hidden in parallel and started a background JWT
 * refresh — so this script intentionally avoids importing React, Redux, AntD,
 * or global CSS.
 *
 * Its only jobs:
 * 1. Register the user's global shortcuts (needed especially for `--autostart`,
 *    where no `main` window is opened).
 * 2. Mark the tray status online and invoke `coord_start` (which destroys this
 *    splash immediately on `--autostart`, or acts as a safe no-op fallback if
 *    `main`/`login` is already booting and will dismiss splash via `coord_ready`).
 */

import { invoke } from "@tauri-apps/api/core";
import { getItem } from "@/infrastructure/tauri/kvStore";
import { registerShortcut } from "@/infrastructure/tauri/shortcutService";
import { setTrayStatus } from "@/infrastructure/tauri/trayStatus";

const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const DEFAULT_SHORTCUTS = {
  quickCreateDoc: "CommandOrControl+Shift+N",
  showMainWindow: "CommandOrControl+Shift+T",
  openSearch: "CommandOrControl+Shift+F",
};

interface PersistedSettings {
  shortcuts?: Partial<typeof DEFAULT_SHORTCUTS>;
}

async function registerShortcutsFromStorage(): Promise<void> {
  let shortcuts = { ...DEFAULT_SHORTCUTS };
  try {
    const raw = await getItem("settings");
    if (raw) {
      const parsed = JSON.parse(raw) as PersistedSettings;
      if (parsed?.shortcuts) {
        shortcuts = {
          quickCreateDoc: parsed.shortcuts.quickCreateDoc || shortcuts.quickCreateDoc,
          showMainWindow: parsed.shortcuts.showMainWindow || shortcuts.showMainWindow,
          openSearch: parsed.shortcuts.openSearch || shortcuts.openSearch,
        };
      }
    }
  } catch {
    // Fall back to default shortcuts
  }

  await Promise.allSettled([
    registerShortcut(shortcuts.quickCreateDoc, "quickCreateDoc"),
    registerShortcut(shortcuts.showMainWindow, "showMainWindow"),
    registerShortcut(shortcuts.openSearch, "openSearch"),
  ]);
}

async function bootSplash(): Promise<void> {
  if (!isTauri()) return;
  setTrayStatus("online");
  await registerShortcutsFromStorage();
  await invoke("coord_start").catch(() => {});
}

void bootSplash();
