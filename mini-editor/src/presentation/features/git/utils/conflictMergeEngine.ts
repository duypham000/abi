import { diff3MergeRegions } from "node-diff3";
import { diffWords } from "diff";

export type HunkChoice = "ours" | "theirs" | "both";
export type TitleChoice = "ours" | "theirs";

export interface WordDiffPart {
  text: string;
  changed: boolean;
}

export type MergeChunk =
  | {
      kind: "ok";
      id: string;
      lines: string[];
      autoMergedFrom?: "ours" | "theirs";
    }
  | {
      kind: "conflict";
      id: string;
      index: number;
      ours: string[];
      base: string[];
      theirs: string[];
      wordDiff: {
        oursParts: WordDiffPart[];
        theirsParts: WordDiffPart[];
      };
    };

export interface LineMergeModel {
  chunks: MergeChunk[];
  conflictCount: number;
  autoMergedCount: number;
  isJson: boolean;
  formattedBase: string;
  formattedOurs: string;
  formattedTheirs: string;
}

export interface BlockNoteDocPayload {
  id?: string | number;
  backend_uuid?: string;
  title?: string;
  slug?: string;
  status?: string | number;
  metadata?: unknown;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  content: any[];
  [key: string]: unknown;
}

export interface DocBlockMergeItem {
  id: string;
  status: "unchanged" | "auto-ours" | "auto-theirs" | "conflict";
  blockType: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  oursBlocks: any[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  theirsBlocks: any[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  baseBlocks: any[];
  oursPreview: string;
  theirsPreview: string;
  wordDiff: {
    oursParts: WordDiffPart[];
    theirsParts: WordDiffPart[];
  };
}

export interface DocBlockMergeModel {
  isBlockNoteDoc: true;
  baseDoc: BlockNoteDocPayload | null;
  oursDoc: BlockNoteDocPayload | null;
  theirsDoc: BlockNoteDocPayload | null;
  titleMerge: {
    base: string;
    ours: string;
    theirs: string;
    status: "ok" | "auto-ours" | "auto-theirs" | "conflict";
    defaultValue: string;
  };
  items: DocBlockMergeItem[];
  conflictCount: number;
  autoMergedCount: number;
}

function tryFormatJson(raw: string): { text: string; isJson: boolean } {
  const trimmed = (raw ?? "").trim();
  if (!trimmed || (!trimmed.startsWith("{") && !trimmed.startsWith("["))) {
    return { text: raw ?? "", isJson: false };
  }
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const clone = { ...(parsed as Record<string, unknown>) };
      delete clone.saved_at;
      return { text: JSON.stringify(clone, null, 2), isJson: true };
    }
    return { text: JSON.stringify(parsed, null, 2), isJson: true };
  } catch {
    return { text: raw ?? "", isJson: false };
  }
}

function splitLines(text: string): string[] {
  if (!text) return [];
  return text.replace(/\r\n/g, "\n").split("\n");
}

export function computeWordDiffParts(
  oursText: string,
  theirsText: string
): { oursParts: WordDiffPart[]; theirsParts: WordDiffPart[] } {
  if (!oursText && !theirsText) {
    return { oursParts: [], theirsParts: [] };
  }
  const changes = diffWords(oursText, theirsText);
  const oursParts: WordDiffPart[] = [];
  const theirsParts: WordDiffPart[] = [];

  for (const c of changes) {
    if (c.added) {
      theirsParts.push({ text: c.value, changed: true });
    } else if (c.removed) {
      oursParts.push({ text: c.value, changed: true });
    } else {
      oursParts.push({ text: c.value, changed: false });
      theirsParts.push({ text: c.value, changed: false });
    }
  }
  return { oursParts, theirsParts };
}

export function buildLineMergeModel(
  baseRaw: string,
  oursRaw: string,
  theirsRaw: string
): LineMergeModel {
  const baseFmt = tryFormatJson(baseRaw);
  const oursFmt = tryFormatJson(oursRaw);
  const theirsFmt = tryFormatJson(theirsRaw);
  const isJson = baseFmt.isJson || oursFmt.isJson || theirsFmt.isJson;

  const formattedBase = baseFmt.text;
  const formattedOurs = oursFmt.text;
  const formattedTheirs = theirsFmt.text;

  // If base is missing, fall back to empty or ours-vs-theirs diff3
  const baseLines = splitLines(formattedBase || "");
  const oursLines = splitLines(formattedOurs);
  const theirsLines = splitLines(formattedTheirs);

  const regions = diff3MergeRegions(oursLines, baseLines, theirsLines);
  const chunks: MergeChunk[] = [];
  let conflictIndex = 0;
  let autoMergedCount = 0;

  regions.forEach((region, idx) => {
    if (region.stable) {
      const autoFrom =
        region.buffer === "a" ? "ours" : region.buffer === "b" ? "theirs" : undefined;
      if (autoFrom) autoMergedCount++;
      chunks.push({
        kind: "ok",
        id: `chunk-ok-${idx}`,
        lines: region.bufferContent,
        autoMergedFrom: autoFrom,
      });
    } else {
      conflictIndex++;
      const oursJoined = region.aContent.join("\n");
      const theirsJoined = region.bContent.join("\n");
      chunks.push({
        kind: "conflict",
        id: `chunk-conflict-${conflictIndex}`,
        index: conflictIndex,
        ours: region.aContent,
        base: region.oContent,
        theirs: region.bContent,
        wordDiff: computeWordDiffParts(oursJoined, theirsJoined),
      });
    }
  });

  return {
    chunks,
    conflictCount: conflictIndex,
    autoMergedCount,
    isJson,
    formattedBase,
    formattedOurs,
    formattedTheirs,
  };
}

export function assembleLineMerge(
  model: LineMergeModel,
  choices: Record<string, HunkChoice>
): string {
  const outLines: string[] = [];
  for (const chunk of model.chunks) {
    if (chunk.kind === "ok") {
      outLines.push(...chunk.lines);
    } else {
      const choice = choices[chunk.id] ?? "ours";
      if (choice === "ours") {
        outLines.push(...chunk.ours);
      } else if (choice === "theirs") {
        outLines.push(...chunk.theirs);
      } else {
        outLines.push(...chunk.ours, ...chunk.theirs);
      }
    }
  }
  return outLines.join("\n");
}

// ── Semantic BlockNote Document 3-Way Merge ───────────────────────────────────

export function parseBlockNoteDoc(raw?: string | null): BlockNoteDocPayload | null {
  if (!raw || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    if (!("content" in parsed) && !("title" in parsed)) return null;

    let blocks: unknown[] = [];
    if (Array.isArray(parsed.content)) {
      blocks = parsed.content;
    } else if (typeof parsed.content === "string") {
      try {
        const inner = JSON.parse(parsed.content);
        if (Array.isArray(inner)) blocks = inner;
      } catch {
        blocks = [];
      }
    }

    return {
      ...(parsed as Record<string, unknown>),
      content: blocks,
    } as BlockNoteDocPayload;
  } catch {
    return null;
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function extractBlockPreviewText(block: any): string {
  if (!block) return "";
  if (typeof block.text === "string") return block.text;
  const parts: string[] = [];
  if (Array.isArray(block.content)) {
    for (const item of block.content) {
      if (typeof item === "string") parts.push(item);
      else if (item && typeof item.text === "string") parts.push(item.text);
    }
  } else if (typeof block.content === "string") {
    parts.push(block.content);
  }
  if (Array.isArray(block.children) && block.children.length > 0) {
    for (const child of block.children) {
      const childText = extractBlockPreviewText(child);
      if (childText) parts.push(childText);
    }
  }
  return parts.join(" ").trim();
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function blocksEqual(a: any, b: any): boolean {
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function blockKey(block: any, idx: number): string {
  if (block && typeof block.id === "string" && block.id.length > 0) {
    return block.id;
  }
  return `__anon_${idx}_${JSON.stringify(block)}`;
}

export function buildDocBlockMergeModel(
  baseRaw: string,
  oursRaw: string,
  theirsRaw: string
): DocBlockMergeModel | null {
  const oursDoc = parseBlockNoteDoc(oursRaw);
  const theirsDoc = parseBlockNoteDoc(theirsRaw);
  if (!oursDoc && !theirsDoc) return null;

  const baseDoc = parseBlockNoteDoc(baseRaw);

  const baseTitle = baseDoc?.title ?? "";
  const oursTitle = oursDoc?.title ?? "";
  const theirsTitle = theirsDoc?.title ?? "";

  let titleStatus: "ok" | "auto-ours" | "auto-theirs" | "conflict" = "ok";
  let defaultTitle = oursTitle || theirsTitle;

  if (oursTitle === theirsTitle) {
    titleStatus = "ok";
    defaultTitle = oursTitle;
  } else if (baseDoc) {
    const oursChanged = oursTitle !== baseTitle;
    const theirsChanged = theirsTitle !== baseTitle;
    if (oursChanged && theirsChanged) {
      titleStatus = "conflict";
    } else if (oursChanged) {
      titleStatus = "auto-ours";
      defaultTitle = oursTitle;
    } else if (theirsChanged) {
      titleStatus = "auto-theirs";
      defaultTitle = theirsTitle;
    }
  } else {
    titleStatus = oursTitle && theirsTitle ? "conflict" : "ok";
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const baseBlocks: any[] = baseDoc?.content ?? [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const oursBlocks: any[] = oursDoc?.content ?? [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const theirsBlocks: any[] = theirsDoc?.content ?? [];

  // Map keys -> block object
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const baseMap = new Map<string, any>();
  const baseKeys = baseBlocks.map((b, i) => {
    const k = blockKey(b, i);
    baseMap.set(k, b);
    return k;
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const oursMap = new Map<string, any>();
  const oursKeys = oursBlocks.map((b, i) => {
    const k = blockKey(b, i);
    oursMap.set(k, b);
    return k;
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const theirsMap = new Map<string, any>();
  const theirsKeys = theirsBlocks.map((b, i) => {
    const k = blockKey(b, i);
    theirsMap.set(k, b);
    return k;
  });

  const regions = diff3MergeRegions(oursKeys, baseKeys, theirsKeys);
  const items: DocBlockMergeItem[] = [];
  let conflictCount = titleStatus === "conflict" ? 1 : 0;
  let autoMergedCount = titleStatus === "auto-ours" || titleStatus === "auto-theirs" ? 1 : 0;

  const makeItem = (
    id: string,
    status: DocBlockMergeItem["status"],
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    oursB: any[],
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    theirsB: any[],
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    baseB: any[]
  ): DocBlockMergeItem => {
    const oursPreview = oursB.map(extractBlockPreviewText).filter(Boolean).join("\n");
    const theirsPreview = theirsB.map(extractBlockPreviewText).filter(Boolean).join("\n");
    const firstBlock = oursB[0] ?? theirsB[0] ?? baseB[0];
    return {
      id,
      status,
      blockType: firstBlock?.type || "paragraph",
      oursBlocks: oursB,
      theirsBlocks: theirsB,
      baseBlocks: baseB,
      oursPreview,
      theirsPreview,
      wordDiff: computeWordDiffParts(oursPreview, theirsPreview),
    };
  };

  regions.forEach((region, rIdx) => {
    if (region.stable) {
      for (const k of region.bufferContent) {
        const bBase = baseMap.get(k);
        const bOurs = oursMap.get(k);
        const bTheirs = theirsMap.get(k);

        if (region.buffer === "o") {
          // Present in both ours and theirs — check if content inside same block ID changed
          const oursChanged = bOurs && bBase ? !blocksEqual(bOurs, bBase) : false;
          const theirsChanged = bTheirs && bBase ? !blocksEqual(bTheirs, bBase) : false;

          if (bOurs && bTheirs && blocksEqual(bOurs, bTheirs)) {
            items.push(makeItem(`blk-${rIdx}-${k}`, "unchanged", [bOurs], [bTheirs], bBase ? [bBase] : []));
          } else if (oursChanged && theirsChanged) {
            conflictCount++;
            items.push(makeItem(`blk-${rIdx}-${k}`, "conflict", bOurs ? [bOurs] : [], bTheirs ? [bTheirs] : [], bBase ? [bBase] : []));
          } else if (oursChanged || (bOurs && !bTheirs)) {
            autoMergedCount++;
            items.push(makeItem(`blk-${rIdx}-${k}`, "auto-ours", bOurs ? [bOurs] : [], bTheirs ? [bTheirs] : [], bBase ? [bBase] : []));
          } else if (theirsChanged || (bTheirs && !bOurs)) {
            autoMergedCount++;
            items.push(makeItem(`blk-${rIdx}-${k}`, "auto-theirs", bOurs ? [bOurs] : [], bTheirs ? [bTheirs] : [], bBase ? [bBase] : []));
          } else {
            const chosen = bOurs ?? bTheirs ?? bBase;
            items.push(makeItem(`blk-${rIdx}-${k}`, "unchanged", chosen ? [chosen] : [], chosen ? [chosen] : [], bBase ? [bBase] : []));
          }
        } else if (region.buffer === "a") {
          autoMergedCount++;
          items.push(makeItem(`blk-${rIdx}-${k}`, "auto-ours", bOurs ? [bOurs] : [], [], bBase ? [bBase] : []));
        } else {
          autoMergedCount++;
          items.push(makeItem(`blk-${rIdx}-${k}`, "auto-theirs", [], bTheirs ? [bTheirs] : [], bBase ? [bBase] : []));
        }
      }
    } else {
      const oursB = region.aContent.map((k) => oursMap.get(k)).filter(Boolean);
      const theirsB = region.bContent.map((k) => theirsMap.get(k)).filter(Boolean);
      const baseB = region.oContent.map((k) => baseMap.get(k)).filter(Boolean);

      if (blocksEqual(oursB, theirsB)) {
        items.push(makeItem(`blk-region-${rIdx}`, "unchanged", oursB, theirsB, baseB));
      } else {
        conflictCount++;
        items.push(makeItem(`blk-region-${rIdx}`, "conflict", oursB, theirsB, baseB));
      }
    }
  });

  return {
    isBlockNoteDoc: true,
    baseDoc,
    oursDoc,
    theirsDoc,
    titleMerge: {
      base: baseTitle,
      ours: oursTitle,
      theirs: theirsTitle,
      status: titleStatus,
      defaultValue: defaultTitle,
    },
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

export function assembleMergedDocJson(
  model: DocBlockMergeModel,
  titleChoice: TitleChoice,
  blockChoices: Record<string, HunkChoice>
): string {
  const baseTemplate = model.oursDoc ?? model.theirsDoc ?? model.baseDoc ?? { content: [] };

  let mergedTitle = model.titleMerge.defaultValue;
  if (model.titleMerge.status === "conflict") {
    mergedTitle = titleChoice === "theirs" ? model.titleMerge.theirs : model.titleMerge.ours;
  }

  const seenIds = new Set<string>();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const mergedBlocks: any[] = [];
  for (const item of model.items) {
    if (item.status === "unchanged" || item.status === "auto-ours") {
      mergedBlocks.push(...cloneBlocksWithUniqueIds(item.oursBlocks, seenIds));
    } else if (item.status === "auto-theirs") {
      mergedBlocks.push(...cloneBlocksWithUniqueIds(item.theirsBlocks, seenIds));
    } else {
      const choice = blockChoices[item.id] ?? "ours";
      if (choice === "ours") {
        mergedBlocks.push(...cloneBlocksWithUniqueIds(item.oursBlocks, seenIds));
      } else if (choice === "theirs") {
        mergedBlocks.push(...cloneBlocksWithUniqueIds(item.theirsBlocks, seenIds));
      } else {
        mergedBlocks.push(
          ...cloneBlocksWithUniqueIds(item.oursBlocks, seenIds),
          ...cloneBlocksWithUniqueIds(item.theirsBlocks, seenIds)
        );
      }
    }
  }

  const out: BlockNoteDocPayload = {
    ...baseTemplate,
    title: mergedTitle,
    content: mergedBlocks,
    saved_at: new Date().toISOString(),
  };

  return JSON.stringify(out, null, 2);
}
