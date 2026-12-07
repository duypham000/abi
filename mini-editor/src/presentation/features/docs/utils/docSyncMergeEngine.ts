import { diff3MergeRegions } from "node-diff3";
import { diffLines as myersDiffLines } from "diff";
import type {
  DocBackendSyncStatus,
  DocBaseSnapshot,
  DocStatus,
} from "@/core/interfaces/docs";
import {
  computeDocRemoteHashSync,
  normalizeDocStatusValue,
  stableStringify,
} from "@/core/utils/contentHash";
import {
  computeWordDiffParts,
  extractBlockPreviewText,
  type WordDiffPart,
} from "@/presentation/features/git/utils/conflictMergeEngine";

export type DocMergeChoice = "local" | "server" | "both";
export type DocTitleChoice = "local" | "server";

export interface Doc3WayBlockItem {
  id: string;
  status: "unchanged" | "auto-local" | "auto-server" | "auto-merged" | "conflict";
  blockType: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  baseBlocks: any[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  localBlocks: any[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  serverBlocks: any[];
  /** Present when status === "auto-merged" (same block edited on non-overlapping lines) */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  mergedBlocks?: any[];
  localPreview: string;
  serverPreview: string;
  wordDiff: {
    oursParts: WordDiffPart[];
    theirsParts: WordDiffPart[];
  };
}

export interface Doc3WayMergeModel {
  base: DocBaseSnapshot | null;
  local: DocBaseSnapshot;
  server: DocBaseSnapshot;
  titleMerge: {
    base: string;
    local: string;
    server: string;
    status: "ok" | "auto-local" | "auto-server" | "conflict";
    defaultValue: string;
  };
  mergedStatus: DocStatus;
  items: Doc3WayBlockItem[];
  conflictCount: number;
  autoMergedCount: number;
}

export interface BackendDocSyncAnalysis {
  status: DocBackendSyncStatus;
  localRemoteHash: string;
  serverRemoteHash: string;
  conflictCount: number;
  autoMergedCount: number;
  insertions: number;
  deletions: number;
  mergeModel: Doc3WayMergeModel | null;
  autoMergedSnapshot: DocBaseSnapshot | null;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function parseDocContentBlocks(raw: string | null | undefined): any[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed;
    if (parsed && typeof parsed === "object" && Array.isArray((parsed as { content?: unknown }).content)) {
      return (parsed as { content: unknown[] }).content;
    }
    return [];
  } catch {
    return [
      {
        id: "plain-text-block",
        type: "paragraph",
        props: {},
        content: [{ type: "text", text: raw, styles: {} }],
        children: [],
      },
    ];
  }
}

/**
 * Convert BlockNote blocks to readable text lines for line-level stats (+insertions / -deletions).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function blocksToReadableLines(blocks: any[]): string {
  const out: string[] = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const walk = (list: any[], depth = 0) => {
    for (const b of list) {
      if (!b || typeof b !== "object") continue;
      const prefix = depth > 0 ? "  ".repeat(depth) : "";
      const text = extractSingleBlockRawText(b);
      if (text.includes("\n")) {
        for (const line of text.split(/\r?\n/)) {
          out.push(`${prefix}${line}`);
        }
      } else {
        out.push(`${prefix}${text || `[${b.type || "block"}]`}`);
      }
      if (Array.isArray(b.children) && b.children.length > 0) {
        walk(b.children, depth + 1);
      }
    }
  };
  walk(blocks);
  return out.join("\n");
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function extractSingleBlockRawText(block: any): string {
  if (!block || typeof block !== "object") return "";
  if (typeof block.text === "string") return block.text;
  if (typeof block.content === "string") return block.content;
  if (Array.isArray(block.content)) {
    return block.content
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .map((c: any) => (typeof c === "string" ? c : typeof c?.text === "string" ? c.text : ""))
      .join("");
  }
  return "";
}

/**
 * Check if a block has simple plain text content (no rich inline styles/links or nested children diffs)
 * so we can safely attempt line-level 3-way merge inside the block (ideal for codeBlocks & multi-line paragraphs).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function isPlainTextMergeableBlock(block: any): boolean {
  if (!block || typeof block !== "object") return false;
  if (Array.isArray(block.children) && block.children.length > 0) return false;
  if (typeof block.content === "string") return true;
  if (!Array.isArray(block.content)) return false;
  return block.content.every(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (item: any) =>
      typeof item === "string" ||
      (item &&
        typeof item === "object" &&
        item.type === "text" &&
        typeof item.text === "string" &&
        (!item.styles || Object.keys(item.styles).length === 0))
  );
}

/**
 * Attempt line-level 3-way merge inside a single block (e.g. two users editing different lines of a codeBlock).
 * Returns the merged block if there are 0 line conflicts, otherwise null.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function tryLineMergeSingleBlock(baseBlock: any, localBlock: any, serverBlock: any): any | null {
  if (
    !isPlainTextMergeableBlock(baseBlock) ||
    !isPlainTextMergeableBlock(localBlock) ||
    !isPlainTextMergeableBlock(serverBlock)
  ) {
    return null;
  }
  if (baseBlock.type !== localBlock.type || baseBlock.type !== serverBlock.type) {
    return null;
  }
  if (
    stableStringify(baseBlock.props ?? {}) !== stableStringify(localBlock.props ?? {}) ||
    stableStringify(baseBlock.props ?? {}) !== stableStringify(serverBlock.props ?? {})
  ) {
    return null;
  }

  const baseLines = extractSingleBlockRawText(baseBlock).replace(/\r\n/g, "\n").split("\n");
  const localLines = extractSingleBlockRawText(localBlock).replace(/\r\n/g, "\n").split("\n");
  const serverLines = extractSingleBlockRawText(serverBlock).replace(/\r\n/g, "\n").split("\n");

  const regions = diff3MergeRegions(localLines, baseLines, serverLines);
  const mergedLines: string[] = [];
  for (const region of regions) {
    if (!region.stable) {
      return null; // True overlapping line conflict inside this block
    }
    mergedLines.push(...region.bufferContent);
  }

  const mergedText = mergedLines.join("\n");
  const cloned = JSON.parse(JSON.stringify(localBlock));
  if (typeof cloned.content === "string") {
    cloned.content = mergedText;
  } else {
    cloned.content = mergedText ? [{ type: "text", text: mergedText, styles: {} }] : [];
  }
  return cloned;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function blocksCanonEqual(a: any, b: any): boolean {
  return stableStringify(a) === stableStringify(b);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function blockKey(block: any, idx: number): string {
  if (block && typeof block.id === "string" && block.id.length > 0) {
    return block.id;
  }
  return `__anon_${idx}_${stableStringify(block)}`;
}

export function computeReadableLineDiffStats(
  localContent: string | null,
  serverContent: string | null
): { insertions: number; deletions: number } {
  const localText = blocksToReadableLines(parseDocContentBlocks(localContent));
  const serverText = blocksToReadableLines(parseDocContentBlocks(serverContent));
  const changes = myersDiffLines(localText, serverText);
  let insertions = 0;
  let deletions = 0;
  for (const part of changes) {
    const split = part.value.split("\n");
    if (split.length > 0 && split[split.length - 1] === "") split.pop();
    const count = split.length;
    if (part.added) insertions += count;
    else if (part.removed) deletions += count;
  }
  return { insertions, deletions };
}

export function buildDoc3WayMergeModel(
  base: DocBaseSnapshot | null,
  local: DocBaseSnapshot,
  server: DocBaseSnapshot
): Doc3WayMergeModel {
  const baseTitle = base?.title ?? "";
  const localTitle = local.title || "Untitled";
  const serverTitle = server.title || "Untitled";

  let titleStatus: "ok" | "auto-local" | "auto-server" | "conflict" = "ok";
  let defaultTitle = localTitle;

  if (localTitle === serverTitle) {
    titleStatus = "ok";
    defaultTitle = localTitle;
  } else if (base) {
    const localChanged = localTitle !== baseTitle;
    const serverChanged = serverTitle !== baseTitle;
    if (localChanged && serverChanged) {
      titleStatus = "conflict";
      defaultTitle = localTitle;
    } else if (localChanged) {
      titleStatus = "auto-local";
      defaultTitle = localTitle;
    } else if (serverChanged) {
      titleStatus = "auto-server";
      defaultTitle = serverTitle;
    }
  } else {
    titleStatus = "conflict";
    defaultTitle = localTitle;
  }

  const baseStatus = base ? normalizeDocStatusValue(base.status) : null;
  const localStatus = normalizeDocStatusValue(local.status);
  const serverStatus = normalizeDocStatusValue(server.status);
  let mergedStatus: DocStatus = localStatus;
  if (localStatus !== serverStatus && baseStatus !== null) {
    if (localStatus === baseStatus && serverStatus !== baseStatus) {
      mergedStatus = serverStatus;
    } else if (serverStatus === baseStatus && localStatus !== baseStatus) {
      mergedStatus = localStatus;
    } else {
      mergedStatus = localStatus === 1 || serverStatus === 1 ? 1 : 0;
    }
  }

  const baseBlocks = base ? parseDocContentBlocks(base.content) : [];
  const localBlocks = parseDocContentBlocks(local.content);
  const serverBlocks = parseDocContentBlocks(server.content);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const baseMap = new Map<string, any>();
  const baseKeys = baseBlocks.map((b, i) => {
    const k = blockKey(b, i);
    baseMap.set(k, b);
    return k;
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const localMap = new Map<string, any>();
  const localKeys = localBlocks.map((b, i) => {
    const k = blockKey(b, i);
    localMap.set(k, b);
    return k;
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const serverMap = new Map<string, any>();
  const serverKeys = serverBlocks.map((b, i) => {
    const k = blockKey(b, i);
    serverMap.set(k, b);
    return k;
  });

  const regions = diff3MergeRegions(localKeys, baseKeys, serverKeys);
  const items: Doc3WayBlockItem[] = [];
  let conflictCount = titleStatus === "conflict" ? 1 : 0;
  let autoMergedCount = titleStatus === "auto-local" || titleStatus === "auto-server" ? 1 : 0;

  const makeItem = (
    id: string,
    status: Doc3WayBlockItem["status"],
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    localB: any[],
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    serverB: any[],
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    baseB: any[],
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    mergedB?: any[]
  ): Doc3WayBlockItem => {
    const localPreview = localB.map(extractBlockPreviewText).filter(Boolean).join("\n");
    const serverPreview = serverB.map(extractBlockPreviewText).filter(Boolean).join("\n");
    const firstBlock = localB[0] ?? serverB[0] ?? baseB[0];
    return {
      id,
      status,
      blockType: firstBlock?.type || "paragraph",
      baseBlocks: baseB,
      localBlocks: localB,
      serverBlocks: serverB,
      mergedBlocks: mergedB,
      localPreview,
      serverPreview,
      wordDiff: computeWordDiffParts(localPreview, serverPreview),
    };
  };

  regions.forEach((region, rIdx) => {
    if (region.stable) {
      for (const k of region.bufferContent) {
        const bBase = baseMap.get(k);
        const bLocal = localMap.get(k);
        const bServer = serverMap.get(k);

        if (region.buffer === "o") {
          const localChanged = bLocal && bBase ? !blocksCanonEqual(bLocal, bBase) : Boolean(bLocal !== bBase);
          const serverChanged = bServer && bBase ? !blocksCanonEqual(bServer, bBase) : Boolean(bServer !== bBase);

          if (bLocal && bServer && blocksCanonEqual(bLocal, bServer)) {
            items.push(makeItem(`blk-${rIdx}-${k}`, "unchanged", [bLocal], [bServer], bBase ? [bBase] : []));
          } else if (localChanged && serverChanged) {
            // Try fine-grained line-level 3-way merge inside the block before declaring conflict
            const lineMerged = bBase && bLocal && bServer ? tryLineMergeSingleBlock(bBase, bLocal, bServer) : null;
            if (lineMerged) {
              autoMergedCount++;
              items.push(
                makeItem(
                  `blk-${rIdx}-${k}`,
                  "auto-merged",
                  [bLocal],
                  [bServer],
                  [bBase],
                  [lineMerged]
                )
              );
            } else {
              conflictCount++;
              items.push(
                makeItem(
                  `blk-${rIdx}-${k}`,
                  "conflict",
                  bLocal ? [bLocal] : [],
                  bServer ? [bServer] : [],
                  bBase ? [bBase] : []
                )
              );
            }
          } else if (localChanged || (bLocal && !bServer)) {
            autoMergedCount++;
            items.push(
              makeItem(
                `blk-${rIdx}-${k}`,
                "auto-local",
                bLocal ? [bLocal] : [],
                bServer ? [bServer] : [],
                bBase ? [bBase] : []
              )
            );
          } else if (serverChanged || (bServer && !bLocal)) {
            autoMergedCount++;
            items.push(
              makeItem(
                `blk-${rIdx}-${k}`,
                "auto-server",
                bLocal ? [bLocal] : [],
                bServer ? [bServer] : [],
                bBase ? [bBase] : []
              )
            );
          } else {
            const chosen = bLocal ?? bServer ?? bBase;
            items.push(
              makeItem(
                `blk-${rIdx}-${k}`,
                "unchanged",
                chosen ? [chosen] : [],
                chosen ? [chosen] : [],
                bBase ? [bBase] : []
              )
            );
          }
        } else if (region.buffer === "a") {
          autoMergedCount++;
          items.push(makeItem(`blk-${rIdx}-${k}`, "auto-local", bLocal ? [bLocal] : [], [], bBase ? [bBase] : []));
        } else {
          autoMergedCount++;
          items.push(makeItem(`blk-${rIdx}-${k}`, "auto-server", [], bServer ? [bServer] : [], bBase ? [bBase] : []));
        }
      }
    } else {
      const localB = region.aContent.map((k) => localMap.get(k)).filter(Boolean);
      const serverB = region.bContent.map((k) => serverMap.get(k)).filter(Boolean);
      const baseB = region.oContent.map((k) => baseMap.get(k)).filter(Boolean);

      if (blocksCanonEqual(localB, serverB)) {
        items.push(makeItem(`blk-region-${rIdx}`, "unchanged", localB, serverB, baseB));
      } else {
        conflictCount++;
        items.push(makeItem(`blk-region-${rIdx}`, "conflict", localB, serverB, baseB));
      }
    }
  });

  return {
    base,
    local,
    server,
    titleMerge: {
      base: baseTitle,
      local: localTitle,
      server: serverTitle,
      status: titleStatus,
      defaultValue: defaultTitle,
    },
    mergedStatus,
    items,
    conflictCount,
    autoMergedCount,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function cloneBlocksWithUniqueIds(blocks: any[], seenIds: Set<string>): any[] {
  return blocks.map((block) => {
    const cloned = JSON.parse(JSON.stringify(block));
    if (cloned && typeof cloned === "object") {
      if (!cloned.id || seenIds.has(cloned.id)) {
        cloned.id =
          typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
            ? crypto.randomUUID()
            : `blk-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
      }
      seenIds.add(cloned.id);
      if (Array.isArray(cloned.children) && cloned.children.length > 0) {
        cloned.children = cloneBlocksWithUniqueIds(cloned.children, seenIds);
      }
    }
    return cloned;
  });
}

export function assembleDoc3WayMerge(
  model: Doc3WayMergeModel,
  titleChoice: DocTitleChoice = "local",
  itemChoices: Record<string, DocMergeChoice> = {}
): DocBaseSnapshot {
  let mergedTitle = model.titleMerge.defaultValue;
  if (model.titleMerge.status === "conflict") {
    mergedTitle = titleChoice === "server" ? model.titleMerge.server : model.titleMerge.local;
  }

  const seenIds = new Set<string>();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const mergedBlocks: any[] = [];

  for (const item of model.items) {
    if (item.status === "unchanged" || item.status === "auto-local") {
      mergedBlocks.push(...cloneBlocksWithUniqueIds(item.localBlocks, seenIds));
    } else if (item.status === "auto-server") {
      mergedBlocks.push(...cloneBlocksWithUniqueIds(item.serverBlocks, seenIds));
    } else if (item.status === "auto-merged" && item.mergedBlocks) {
      mergedBlocks.push(...cloneBlocksWithUniqueIds(item.mergedBlocks, seenIds));
    } else {
      const choice = itemChoices[item.id] ?? "local";
      if (choice === "local") {
        mergedBlocks.push(...cloneBlocksWithUniqueIds(item.localBlocks, seenIds));
      } else if (choice === "server") {
        mergedBlocks.push(...cloneBlocksWithUniqueIds(item.serverBlocks, seenIds));
      } else {
        mergedBlocks.push(
          ...cloneBlocksWithUniqueIds(item.localBlocks, seenIds),
          ...cloneBlocksWithUniqueIds(item.serverBlocks, seenIds)
        );
      }
    }
  }

  return {
    title: mergedTitle.trim() || "Untitled",
    content: JSON.stringify(mergedBlocks),
    status: model.mergedStatus,
  };
}

/**
 * Git-inspired 3-way analysis comparing (base, local, server):
 * - synced:    local == server
 * - ahead:     server == base, local != base (user has local edits; NOT outdated)
 * - behind:    local == base, server != base (server has newer version; fast-forward pull)
 * - mergeable: both changed non-overlapping blocks/lines (conflictCount === 0; clean 3-way auto-merge)
 * - conflict:  both changed overlapping lines/blocks (conflictCount > 0; requires Merge UI)
 */
export function analyzeBackendDocSync(params: {
  base: DocBaseSnapshot | null;
  local: DocBaseSnapshot;
  server: DocBaseSnapshot;
  syncedHash: string | null;
}): BackendDocSyncAnalysis {
  const { base, local, server, syncedHash } = params;

  const localRemoteHash = computeDocRemoteHashSync(local);
  const serverRemoteHash = computeDocRemoteHashSync(server);

  // 1. Exact match
  if (localRemoteHash === serverRemoteHash) {
    return {
      status: "synced",
      localRemoteHash,
      serverRemoteHash,
      conflictCount: 0,
      autoMergedCount: 0,
      insertions: 0,
      deletions: 0,
      mergeModel: null,
      autoMergedSnapshot: null,
    };
  }

  const effectiveBaseHash = syncedHash ?? (base ? computeDocRemoteHashSync(base) : null);

  // 2. Server unchanged since base -> Local is ahead (user's own edits, NOT outdated!)
  if (effectiveBaseHash && serverRemoteHash === effectiveBaseHash) {
    return {
      status: "ahead",
      localRemoteHash,
      serverRemoteHash,
      conflictCount: 0,
      autoMergedCount: 0,
      insertions: 0,
      deletions: 0,
      mergeModel: null,
      autoMergedSnapshot: null,
    };
  }

  const { insertions, deletions } = computeReadableLineDiffStats(local.content, server.content);

  // 3. Local unchanged since base -> Server is ahead (fast-forward behind, NO conflict!)
  if (effectiveBaseHash && localRemoteHash === effectiveBaseHash) {
    return {
      status: "behind",
      localRemoteHash,
      serverRemoteHash,
      conflictCount: 0,
      autoMergedCount: 0,
      insertions,
      deletions,
      mergeModel: null,
      autoMergedSnapshot: server,
    };
  }

  // 4. Diverged (or missing base on legacy row) -> 3-way block + line-level diff3
  const mergeModel = buildDoc3WayMergeModel(base, local, server);

  if (base && mergeModel.conflictCount === 0) {
    const autoMergedSnapshot = assembleDoc3WayMerge(mergeModel);
    return {
      status: "mergeable",
      localRemoteHash,
      serverRemoteHash,
      conflictCount: 0,
      autoMergedCount: mergeModel.autoMergedCount,
      insertions,
      deletions,
      mergeModel,
      autoMergedSnapshot,
    };
  }

  return {
    status: "conflict",
    localRemoteHash,
    serverRemoteHash,
    conflictCount: Math.max(1, mergeModel.conflictCount),
    autoMergedCount: mergeModel.autoMergedCount,
    insertions,
    deletions,
    mergeModel,
    autoMergedSnapshot: null,
  };
}
