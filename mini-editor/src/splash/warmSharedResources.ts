/**
 * Lightweight resource warmer kept for backwards compatibility.
 *
 * Network token refresh now runs non-blocking in Rust `setup()`, and SQLite
 * tables are initialized lazily on demand in the `main` window — so this helper
 * only warms the in-memory `resource_cache` L1 mirror without blocking on HTTP
 * or dumping full `docs`/`canvas` tables across IPC.
 */

import { preloadAllCachedResources } from "@/infrastructure/tauri/resourceCacheService";

export async function warmSharedResources(onStep?: (step: string) => void): Promise<void> {
  onStep?.("Đang chuẩn bị bộ nhớ đệm…");
  await preloadAllCachedResources().catch(() => undefined);
}
