// src/presentation/features/git/utils/diffEngine.ts
import { diffLines as myersDiffLines, diffWords as myersDiffWords } from "diff";

export interface ParsedDiffLine {
  lineId: string;
  type: "add" | "del" | "context" | "header";
  oldLineNumber?: number;
  newLineNumber?: number;
  text: string;
  changeGroupIndex?: number;
  oldWordParts?: { text: string; changed: boolean }[];
  newWordParts?: { text: string; changed: boolean }[];
}

export interface ChangeGroup {
  index: number;
  firstLineId: string;
  type: "add" | "del" | "modify";
  oldStart?: number;
  newStart?: number;
  linesCount: number;
  summary: string;
  positionPercent: number; // 0 to 100 for minimap
}

export interface SemanticBlockDiff {
  type: "added" | "deleted" | "modified";
  blockType: string;
  title?: string;
  previewText?: string;
  id: string;
  searchToken?: string;
}

export interface SemanticDocSummary {
  isDoc: boolean;
  titleChange?: { old: string; new: string };
  statusChange?: { old: string | number; new: string | number };
  blocksSummary?: {
    oldCount: number;
    newCount: number;
    addedCount: number;
    deletedCount: number;
    modifiedCount: number;
    items: SemanticBlockDiff[];
  };
}

// ── JSON Detection & Formatting ──────────────────────────────────────────────

export function isJsonString(str: string): boolean {
  if (!str) return false;
  const trimmed = str.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return false;
  try {
    JSON.parse(trimmed);
    return true;
  } catch {
    return false;
  }
}

export function formatJsonText(text: string): { formatted: string; isJson: boolean } {
  if (!text) return { formatted: "", isJson: false };
  const trimmed = text.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) {
    return { formatted: text, isJson: false };
  }
  try {
    const parsed = JSON.parse(trimmed);
    return {
      formatted: JSON.stringify(parsed, null, 2),
      isJson: true,
    };
  } catch {
    return { formatted: text, isJson: false };
  }
}

// ── Word-Level Diff ─────────────────────────────────────────────────────────

export function tokenizeWords(str: string): string[] {
  if (!str) return [];
  // Match unicode words, numbers, punctuation, or spaces
  const match = str.match(/[\p{L}\p{N}_]+|[^\p{L}\p{N}_\s]+|\s+/gu);
  return match || [str];
}

export function diffWords(
  oldStr: string,
  newStr: string
): {
  oldParts: { text: string; changed: boolean }[];
  newParts: { text: string; changed: boolean }[];
} {
  if (!oldStr && !newStr) {
    return { oldParts: [], newParts: [] };
  }
  if (!oldStr) {
    return { oldParts: [], newParts: [{ text: newStr, changed: true }] };
  }
  if (!newStr) {
    return { oldParts: [{ text: oldStr, changed: true }], newParts: [] };
  }

  const changes = myersDiffWords(oldStr, newStr);
  const oldParts: { text: string; changed: boolean }[] = [];
  const newParts: { text: string; changed: boolean }[] = [];

  for (const part of changes) {
    if (part.added) {
      newParts.push({ text: part.value, changed: true });
    } else if (part.removed) {
      oldParts.push({ text: part.value, changed: true });
    } else {
      oldParts.push({ text: part.value, changed: false });
      newParts.push({ text: part.value, changed: false });
    }
  }

  return { oldParts, newParts };
}

// ── Line-Level Myers Diff ───────────────────────────────────────────────────

export function diffLinesLCS(
  oldText: string,
  newText: string
): {
  lines: ParsedDiffLine[];
  changeGroups: ChangeGroup[];
  insertions: number;
  deletions: number;
} {
  const rawDiffLines: {
    type: "add" | "del" | "context";
    oldNum?: number;
    newNum?: number;
    text: string;
  }[] = [];

  const lineChanges = myersDiffLines(oldText ?? "", newText ?? "");
  let oldNum = 1;
  let newNum = 1;

  for (const part of lineChanges) {
    // Split preserving lines without trailing empty element after final \n
    const split = part.value.split("\n");
    if (split.length > 0 && split[split.length - 1] === "") {
      split.pop();
    }
    for (const line of split) {
      if (part.added) {
        rawDiffLines.push({ type: "add", newNum: newNum++, text: line });
      } else if (part.removed) {
        rawDiffLines.push({ type: "del", oldNum: oldNum++, text: line });
      } else {
        rawDiffLines.push({ type: "context", oldNum: oldNum++, newNum: newNum++, text: line });
      }
    }
  }

  // Group into change groups and parsed diff lines
  const parsedLines: ParsedDiffLine[] = [];
  const changeGroups: ChangeGroup[] = [];
  let currentGroup: ChangeGroup | null = null;
  let groupOldLines: { lineId: string; text: string }[] = [];
  let groupNewLines: { lineId: string; text: string }[] = [];
  let insertions = 0;
  let deletions = 0;

  const totalRawCount = rawDiffLines.length || 1;

  const finalizeGroup = () => {
    if (!currentGroup) return;

    // Check if modify and compute word diffs
    if (groupOldLines.length > 0 && groupNewLines.length > 0) {
      currentGroup.type = "modify";
      const pairCount = Math.min(groupOldLines.length, groupNewLines.length);
      for (let k = 0; k < pairCount; k++) {
        const oldEntry = groupOldLines[k];
        const newEntry = groupNewLines[k];
        const { oldParts, newParts } = diffWords(oldEntry.text, newEntry.text);

        const targetOld = parsedLines.find((l) => l.lineId === oldEntry.lineId);
        if (targetOld) targetOld.oldWordParts = oldParts;

        const targetNew = parsedLines.find((l) => l.lineId === newEntry.lineId);
        if (targetNew) targetNew.newWordParts = newParts;
      }
      currentGroup.summary = `Sửa đổi dòng ${currentGroup.oldStart || currentGroup.newStart} (${groupOldLines.length} xóa, ${groupNewLines.length} thêm)`;
    } else if (groupNewLines.length > 0) {
      currentGroup.type = "add";
      currentGroup.summary = `Thêm mới ${groupNewLines.length} dòng (tại dòng ${currentGroup.newStart})`;
    } else {
      currentGroup.type = "del";
      currentGroup.summary = `Xóa ${groupOldLines.length} dòng (tại dòng ${currentGroup.oldStart})`;
    }

    changeGroups.push(currentGroup);
    currentGroup = null;
    groupOldLines = [];
    groupNewLines = [];
  };

  rawDiffLines.forEach((raw, idx) => {
    const lineId = `diff-line-${idx}`;
    const percent = Math.round((idx / totalRawCount) * 100);

    if (raw.type === "context") {
      finalizeGroup();
      parsedLines.push({
        lineId,
        type: "context",
        oldLineNumber: raw.oldNum,
        newLineNumber: raw.newNum,
        text: raw.text,
      });
      return;
    }

    if (raw.type === "del") {
      deletions++;
      if (!currentGroup) {
        currentGroup = {
          index: changeGroups.length + 1,
          firstLineId: lineId,
          type: "del",
          oldStart: raw.oldNum,
          linesCount: 0,
          summary: `Xóa dòng ${raw.oldNum}`,
          positionPercent: percent,
        };
      }
      currentGroup.linesCount++;
      groupOldLines.push({ lineId, text: raw.text });

      parsedLines.push({
        lineId,
        type: "del",
        oldLineNumber: raw.oldNum,
        text: raw.text,
        changeGroupIndex: currentGroup.index,
      });
      return;
    }

    if (raw.type === "add") {
      insertions++;
      if (!currentGroup) {
        currentGroup = {
          index: changeGroups.length + 1,
          firstLineId: lineId,
          type: "add",
          newStart: raw.newNum,
          linesCount: 0,
          summary: `Thêm dòng ${raw.newNum}`,
          positionPercent: percent,
        };
      }
      if (!currentGroup.newStart) {
        currentGroup.newStart = raw.newNum;
      }
      currentGroup.linesCount++;
      groupNewLines.push({ lineId, text: raw.text });

      parsedLines.push({
        lineId,
        type: "add",
        newLineNumber: raw.newNum,
        text: raw.text,
        changeGroupIndex: currentGroup.index,
      });
      return;
    }
  });

  finalizeGroup();

  return { lines: parsedLines, changeGroups, insertions, deletions };
}

// ── Unified Patch Parser (Fallback) ─────────────────────────────────────────

export function parseUnifiedPatch(patch: string): {
  lines: ParsedDiffLine[];
  changeGroups: ChangeGroup[];
} {
  if (!patch) return { lines: [], changeGroups: [] };

  const rawLines = patch.split("\n");
  const parsedLines: ParsedDiffLine[] = [];
  const changeGroups: ChangeGroup[] = [];

  let currOld = 1;
  let currNew = 1;
  let currentGroup: ChangeGroup | null = null;
  let currentGroupTypes = new Set<"add" | "del">();

  const hunkHeaderRegex = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)/;
  const totalRawCount = rawLines.length || 1;

  rawLines.forEach((raw, idx) => {
    const lineId = `diff-line-${idx}`;
    const percent = Math.round((idx / totalRawCount) * 100);

    if (raw.startsWith("@@")) {
      const match = raw.match(hunkHeaderRegex);
      if (match) {
        currOld = parseInt(match[1], 10);
        currNew = parseInt(match[3], 10);
      }
      if (currentGroup) {
        changeGroups.push(currentGroup);
        currentGroup = null;
        currentGroupTypes.clear();
      }
      parsedLines.push({
        lineId,
        type: "header",
        text: raw,
      });
      return;
    }

    if (raw.startsWith("---") || raw.startsWith("+++")) {
      parsedLines.push({
        lineId,
        type: "header",
        text: raw,
      });
      return;
    }

    if (raw.startsWith("+")) {
      const newLineNum = currNew++;
      if (!currentGroup) {
        currentGroup = {
          index: changeGroups.length + 1,
          firstLineId: lineId,
          type: "add",
          newStart: newLineNum,
          linesCount: 0,
          summary: `Thêm mới tại dòng ${newLineNum}`,
          positionPercent: percent,
        };
      }
      currentGroupTypes.add("add");
      currentGroup.linesCount++;
      if (currentGroupTypes.has("del")) {
        currentGroup.type = "modify";
        currentGroup.summary = `Sửa đổi dòng ${currentGroup.oldStart || newLineNum}`;
      }

      parsedLines.push({
        lineId,
        type: "add",
        newLineNumber: newLineNum,
        text: raw.slice(1),
        changeGroupIndex: currentGroup.index,
      });
      return;
    }

    if (raw.startsWith("-")) {
      const oldLineNum = currOld++;
      if (!currentGroup) {
        currentGroup = {
          index: changeGroups.length + 1,
          firstLineId: lineId,
          type: "del",
          oldStart: oldLineNum,
          linesCount: 0,
          summary: `Xóa tại dòng ${oldLineNum}`,
          positionPercent: percent,
        };
      }
      currentGroupTypes.add("del");
      currentGroup.linesCount++;
      if (currentGroupTypes.has("add")) {
        currentGroup.type = "modify";
        currentGroup.summary = `Sửa đổi dòng ${currentGroup.oldStart || oldLineNum}`;
      }

      parsedLines.push({
        lineId,
        type: "del",
        oldLineNumber: oldLineNum,
        text: raw.slice(1),
        changeGroupIndex: currentGroup.index,
      });
      return;
    }

    // Context line
    if (currentGroup) {
      changeGroups.push(currentGroup);
      currentGroup = null;
      currentGroupTypes.clear();
    }

    const oldNum = currOld++;
    const newNum = currNew++;
    const text = raw.startsWith(" ") ? raw.slice(1) : raw;

    parsedLines.push({
      lineId,
      type: "context",
      oldLineNumber: oldNum,
      newLineNumber: newNum,
      text,
    });
  });

  if (currentGroup) {
    changeGroups.push(currentGroup);
  }

  return { lines: parsedLines, changeGroups };
}

// ── Semantic Document Diff ──────────────────────────────────────────────────

function extractBlockText(block: any): string {
  if (!block) return "";
  if (Array.isArray(block.content)) {
    return block.content
      .map((c: any) => (typeof c === "string" ? c : c?.text || ""))
      .join(" ");
  }
  return "";
}

export function parseSemanticDocDiff(oldRaw?: string, newRaw?: string): SemanticDocSummary | null {
  if (!oldRaw && !newRaw) return null;
  try {
    const oldDoc = oldRaw ? JSON.parse(oldRaw) : null;
    const newDoc = newRaw ? JSON.parse(newRaw) : null;

    const isOldDoc = oldDoc && typeof oldDoc === "object" && ("content" in oldDoc || "title" in oldDoc);
    const isNewDoc = newDoc && typeof newDoc === "object" && ("content" in newDoc || "title" in newDoc);

    if (!isOldDoc && !isNewDoc) return null;

    const summary: SemanticDocSummary = { isDoc: true };

    // Title change
    const oldTitle = oldDoc?.title || "";
    const newTitle = newDoc?.title || "";
    if (oldTitle !== newTitle) {
      summary.titleChange = {
        old: oldTitle || "(Chưa đặt tiêu đề)",
        new: newTitle || "(Chưa đặt tiêu đề)",
      };
    }

    // Status change
    const oldStatus = oldDoc?.status;
    const newStatus = newDoc?.status;
    if (oldStatus !== undefined && newStatus !== undefined && oldStatus !== newStatus) {
      summary.statusChange = { old: oldStatus, new: newStatus };
    }

    // Block changes
    const oldBlocks: any[] = Array.isArray(oldDoc?.content)
      ? oldDoc.content
      : typeof oldDoc?.content === "string"
      ? JSON.parse(oldDoc.content || "[]")
      : [];

    const newBlocks: any[] = Array.isArray(newDoc?.content)
      ? newDoc.content
      : typeof newDoc?.content === "string"
      ? JSON.parse(newDoc.content || "[]")
      : [];

    const oldMap = new Map<string, any>();
    oldBlocks.forEach((b) => {
      if (b?.id) oldMap.set(b.id, b);
    });

    const newMap = new Map<string, any>();
    newBlocks.forEach((b) => {
      if (b?.id) newMap.set(b.id, b);
    });

    const items: SemanticBlockDiff[] = [];
    let addedCount = 0;
    let deletedCount = 0;
    let modifiedCount = 0;

    // Added or modified
    newBlocks.forEach((nb) => {
      if (!nb?.id) return;
      const ob = oldMap.get(nb.id);
      const textPreview = extractBlockText(nb);
      if (!ob) {
        addedCount++;
        items.push({
          type: "added",
          id: nb.id,
          blockType: nb.type || "paragraph",
          previewText: textPreview,
          searchToken: nb.id,
        });
      } else {
        const obJson = JSON.stringify(ob);
        const nbJson = JSON.stringify(nb);
        if (obJson !== nbJson) {
          modifiedCount++;
          items.push({
            type: "modified",
            id: nb.id,
            blockType: nb.type || "paragraph",
            previewText: textPreview,
            searchToken: nb.id,
          });
        }
      }
    });

    // Deleted
    oldBlocks.forEach((ob) => {
      if (!ob?.id) return;
      if (!newMap.has(ob.id)) {
        deletedCount++;
        items.push({
          type: "deleted",
          id: ob.id,
          blockType: ob.type || "paragraph",
          previewText: extractBlockText(ob),
          searchToken: ob.id,
        });
      }
    });

    summary.blocksSummary = {
      oldCount: oldBlocks.length,
      newCount: newBlocks.length,
      addedCount,
      deletedCount,
      modifiedCount,
      items: items.slice(0, 40),
    };

    return summary;
  } catch {
    return null;
  }
}
