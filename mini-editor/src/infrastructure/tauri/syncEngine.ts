/**
 * syncEngine.ts — Offline outbox replay engine.
 *
 * When connectivity is restored (state: "reconnecting"), this engine:
 * 1. Replays FIFO queued mutations (create/update/delete) for doc entities.
 * 2. Maps local_id → backend_id for newly created docs.
 * 3. Applies exponential back-off on failure and gives up after MAX_RETRIES.
 */

import {
  listQueue,
  dequeue,
  bumpAttempt,
  type OutboxItem,
} from "./outboxService";
import {
  getDocFromSqlite,
  linkRemoteDocToLocal,
  normalizeDocStatus,
} from "./docCacheService";
import { computeDocRemoteHashSync } from "@/core/utils/contentHash";
import { clearTombstones } from "./tombstoneService";
import { getAccessToken } from "./authBridge";
import { syncFoldersWithServer } from "./folderService";
import { syncNodesWithServer } from "./nodeCacheService";
import { getGoApiBaseUrl } from "@/infrastructure/api/apiConfig";

const MAX_RETRIES = 5;

export interface SyncResult {
  synced: number;
  failed: number;
  skipped: number;
}

// ─── Authenticated fetch helper ────────────────────────────────────────────

async function authFetch(
  path: string,
  options: RequestInit = {}
): Promise<Response> {
  const token = await getAccessToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string>),
  };
  if (token && token !== "local-standalone-token") {
    headers["Authorization"] = `Bearer ${token}`;
  }
  return fetch(`${getGoApiBaseUrl()}${path}`, { ...options, headers });
}

// ─── Per-entity sync handlers ──────────────────────────────────────────────

async function syncDocItem(item: OutboxItem): Promise<void> {
  const rawPayload = item.payload_json ? JSON.parse(item.payload_json) : {};
  const localDoc = await getDocFromSqlite(item.backend_id ?? item.local_id);

  if (item.op === "delete") {
    const targetId =
      rawPayload.remoteId ||
      rawPayload.backendUuid ||
      rawPayload.slug ||
      localDoc?.backendUuid ||
      localDoc?.slug ||
      item.local_id ||
      String(item.backend_id ?? "");
    if (!targetId) return;
    const res = await authFetch(`/docs/${targetId}`, {
      method: "DELETE",
    });
    if (!res.ok && res.status !== 404) {
      throw new Error(`delete doc ${targetId} failed: ${res.status}`);
    }
    await clearTombstones("doc", [
      item.backend_id,
      item.local_id,
      rawPayload.remoteId,
      rawPayload.backendUuid,
      rawPayload.slug,
    ]);
    return;
  }

  if (item.op === "update" && !localDoc && !item.backend_id) {
    // Doc was already deleted locally
    return;
  }

  const effectiveTitle = localDoc?.title ?? rawPayload.title ?? "Untitled";
  const effectiveContent = localDoc !== null ? (localDoc.content ?? "") : (rawPayload.content ?? "");
  const effectiveStatusNum = localDoc
    ? normalizeDocStatus(localDoc.status)
    : normalizeDocStatus(rawPayload.status);
  const statusVal = effectiveStatusNum === 1 ? "PUBLISHED" : "DRAFT";
  const slugVal = localDoc?.slug || rawPayload.slug || item.local_id;

  const payload = {
    title: effectiveTitle,
    slug: slugVal,
    content: effectiveContent,
    metadata: localDoc?.metadata ?? rawPayload.metadata ?? "",
    status: statusVal,
  };
  const sentRemoteHash = computeDocRemoteHashSync({
    title: effectiveTitle,
    content: effectiveContent,
    status: effectiveStatusNum,
  });
  const localKey = localDoc?.id ?? item.backend_id ?? item.local_id;

  if (item.op === "create") {
    const res = await authFetch("/docs", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      throw new Error(`create doc failed: ${res.status} ${res.statusText}`);
    }
    const json = await res.json();
    const remoteDoc = json?.data ?? json;
    if (remoteDoc?.id) {
      await linkRemoteDocToLocal(localKey, remoteDoc as Record<string, unknown>, {
        force: true,
        confirmedRemoteHash: sentRemoteHash,
      });
    }
    return;
  }

  if (item.op === "update") {
    const targetId = localDoc?.backendUuid || localDoc?.slug || item.local_id;
    let res = await authFetch(`/docs/${targetId}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
    if (res.status === 404) {
      res = await authFetch("/docs", {
        method: "POST",
        body: JSON.stringify(payload),
      });
    }
    if (!res.ok) {
      throw new Error(`update doc ${targetId} failed: ${res.status}`);
    }
    const json = await res.json();
    const remoteDoc = json?.data ?? json;
    if (remoteDoc?.id) {
      await linkRemoteDocToLocal(localKey, remoteDoc as Record<string, unknown>, {
        force: true,
        confirmedRemoteHash: sentRemoteHash,
      });
    }
    return;
  }

  throw new Error(`Unknown op: ${item.op}`);
}

// ─── Public API ────────────────────────────────────────────────────────────

/**
 * Replay all pending outbox items FIFO.
 * Only processes items where a valid auth token exists (skips anonymous/standalone).
 */
export async function replayOutbox(): Promise<SyncResult> {
  const token = await getAccessToken();
  if (!token || token === "local-standalone-token") {
    return { synced: 0, failed: 0, skipped: 0 };
  }

  const items = await listQueue();
  let synced = 0;
  let failed = 0;
  let skipped = 0;

  for (const item of items) {
    try {
      if (item.entity_type === "doc") {
        await syncDocItem(item);
        await dequeue(item.id);
        synced++;
      } else {
        // Other entity types (canvas, note) handled by their own services
        skipped++;
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      await bumpAttempt(item.id, errMsg);
      failed++;

      if (item.attempts + 1 >= MAX_RETRIES) {
        // Give up — remove from outbox to prevent permanent block
        console.warn(
          `[SyncEngine] Dropping outbox item ${item.id} after ${MAX_RETRIES} attempts: ${errMsg}`
        );
        await dequeue(item.id);
      }
    }
  }

  console.info(
    `[SyncEngine] Outbox replay complete — synced=${synced}, failed=${failed}, skipped=${skipped}`
  );
  await syncFoldersWithServer().catch(() => {});
  await syncNodesWithServer().catch(() => {});
  return { synced, failed, skipped };
}

