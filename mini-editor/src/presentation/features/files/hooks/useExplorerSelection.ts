import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { UnifiedFileItem } from "../types";

export interface ExplorerClipboard {
  mode: "cut" | "copy";
  keys: string[];
}

interface UseExplorerSelectionOptions {
  items: UnifiedFileItem[];
  onOpenItem: (item: UnifiedFileItem) => void;
  onNavigateUp: () => void;
  onTrashItems: (items: UnifiedFileItem[]) => void;
  onPasteItems: (clipboard: ExplorerClipboard) => void;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (target.closest(".ant-modal-wrap, .ant-select-dropdown")) return true;
  return false;
}

export function useExplorerSelection({
  items,
  onOpenItem,
  onNavigateUp,
  onTrashItems,
  onPasteItems,
}: UseExplorerSelectionOptions) {
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  const [anchorKey, setAnchorKey] = useState<string | null>(null);
  const [renamingKey, setRenamingKey] = useState<string | null>(null);
  const [clipboard, setClipboard] = useState<ExplorerClipboard | null>(null);

  const typeAheadRef = useRef<{ buffer: string; timer: number | null }>({
    buffer: "",
    timer: null,
  });

  const itemByKey = useMemo(() => {
    const map = new Map<string, UnifiedFileItem>();
    for (const item of items) map.set(item.key, item);
    return map;
  }, [items]);

  const indexByKey = useMemo(() => {
    const map = new Map<string, number>();
    items.forEach((item, idx) => map.set(item.key, idx));
    return map;
  }, [items]);

  // Prune keys that are no longer visible
  useEffect(() => {
    setSelectedKeys((prev) => {
      let changed = false;
      const next = new Set<string>();
      for (const k of prev) {
        if (itemByKey.has(k)) next.add(k);
        else changed = true;
      }
      return changed ? next : prev;
    });
    setFocusedKey((prev) => (prev && itemByKey.has(prev) ? prev : null));
    setAnchorKey((prev) => (prev && itemByKey.has(prev) ? prev : null));
    setRenamingKey((prev) => (prev && itemByKey.has(prev) ? prev : null));
  }, [itemByKey]);

  const scrollRowIntoView = useCallback((key: string) => {
    const el = document.querySelector<HTMLElement>(`[data-file-key="${CSS.escape(key)}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, []);

  const selectRange = useCallback(
    (fromKey: string, toKey: string, additive = false) => {
      const startIdx = indexByKey.get(fromKey);
      const endIdx = indexByKey.get(toKey);
      if (startIdx === undefined || endIdx === undefined) {
        setSelectedKeys(new Set([toKey]));
        return;
      }
      const lo = Math.min(startIdx, endIdx);
      const hi = Math.max(startIdx, endIdx);
      setSelectedKeys((prev) => {
        const next = additive ? new Set(prev) : new Set<string>();
        for (let i = lo; i <= hi; i++) {
          next.add(items[i].key);
        }
        return next;
      });
    },
    [indexByKey, items]
  );

  const handleRowClick = useCallback(
    (item: UnifiedFileItem, e: React.MouseEvent) => {
      if (renamingKey === item.key) return;
      const isCtrlOrMeta = e.ctrlKey || e.metaKey;

      if (e.shiftKey) {
        const anchor = anchorKey ?? focusedKey ?? items[0]?.key ?? item.key;
        selectRange(anchor, item.key, isCtrlOrMeta);
        if (!anchorKey) setAnchorKey(anchor);
        setFocusedKey(item.key);
        return;
      }

      if (isCtrlOrMeta) {
        setSelectedKeys((prev) => {
          const next = new Set(prev);
          if (next.has(item.key)) next.delete(item.key);
          else next.add(item.key);
          return next;
        });
        setAnchorKey(item.key);
        setFocusedKey(item.key);
        return;
      }

      setSelectedKeys(new Set([item.key]));
      setAnchorKey(item.key);
      setFocusedKey(item.key);
    },
    [renamingKey, anchorKey, focusedKey, items, selectRange]
  );

  const handleToggleSelect = useCallback((key: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
    setAnchorKey(key);
    setFocusedKey(key);
  }, []);

  const handleSelectAll = useCallback(() => {
    setSelectedKeys(new Set(items.map((i) => i.key)));
  }, [items]);

  const handleClearSelection = useCallback(() => {
    setSelectedKeys(new Set());
  }, []);

  const getEffectiveSelectedItems = useCallback((): UnifiedFileItem[] => {
    if (selectedKeys.size > 0) {
      return Array.from(selectedKeys)
        .map((k) => itemByKey.get(k))
        .filter((i): i is UnifiedFileItem => Boolean(i));
    }
    if (focusedKey) {
      const focused = itemByKey.get(focusedKey);
      if (focused) return [focused];
    }
    return [];
  }, [selectedKeys, focusedKey, itemByKey]);

  const copyToClipboard = useCallback(
    (mode: "cut" | "copy", explicitKeys?: string[]) => {
      const keys =
        explicitKeys && explicitKeys.length > 0
          ? explicitKeys
          : getEffectiveSelectedItems().map((i) => i.key);
      if (keys.length === 0) return;
      setClipboard({ mode, keys });
    },
    [getEffectiveSelectedItems]
  );

  const clearClipboard = useCallback(() => {
    setClipboard(null);
  }, []);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (renamingKey !== null || isEditableTarget(e.target)) return;
      const isCtrlOrMeta = e.ctrlKey || e.metaKey;

      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        if (items.length === 0) return;
        e.preventDefault();
        const delta = e.key === "ArrowDown" ? 1 : -1;
        const currentIdx = focusedKey ? (indexByKey.get(focusedKey) ?? -1) : -1;
        const nextIdx =
          currentIdx === -1
            ? delta > 0
              ? 0
              : items.length - 1
            : Math.max(0, Math.min(items.length - 1, currentIdx + delta));
        const nextItem = items[nextIdx];
        if (!nextItem) return;

        setFocusedKey(nextItem.key);
        scrollRowIntoView(nextItem.key);

        if (e.shiftKey) {
          const anchor = anchorKey ?? focusedKey ?? nextItem.key;
          if (!anchorKey) setAnchorKey(anchor);
          selectRange(anchor, nextItem.key, false);
        } else if (!isCtrlOrMeta) {
          setSelectedKeys(new Set([nextItem.key]));
          setAnchorKey(nextItem.key);
        }
        return;
      }

      if (e.key === "Home" || e.key === "End") {
        if (items.length === 0) return;
        e.preventDefault();
        const targetItem = e.key === "Home" ? items[0] : items[items.length - 1];
        setFocusedKey(targetItem.key);
        scrollRowIntoView(targetItem.key);
        if (e.shiftKey) {
          const anchor = anchorKey ?? focusedKey ?? targetItem.key;
          if (!anchorKey) setAnchorKey(anchor);
          selectRange(anchor, targetItem.key, false);
        } else {
          setSelectedKeys(new Set([targetItem.key]));
          setAnchorKey(targetItem.key);
        }
        return;
      }

      if (e.key === " ") {
        if (!focusedKey) return;
        e.preventDefault();
        handleToggleSelect(focusedKey);
        return;
      }

      if (e.key === "Enter") {
        const target =
          (focusedKey ? itemByKey.get(focusedKey) : undefined) ??
          getEffectiveSelectedItems()[0];
        if (target) {
          e.preventDefault();
          onOpenItem(target);
        }
        return;
      }

      if (e.key === "Backspace" || (e.altKey && e.key === "ArrowLeft")) {
        e.preventDefault();
        onNavigateUp();
        return;
      }

      if (e.key === "F2") {
        const target =
          (focusedKey ? itemByKey.get(focusedKey) : undefined) ??
          getEffectiveSelectedItems()[0];
        if (target) {
          e.preventDefault();
          setRenamingKey(target.key);
        }
        return;
      }

      if (isCtrlOrMeta && e.key.toLowerCase() === "a") {
        e.preventDefault();
        handleSelectAll();
        return;
      }

      if (isCtrlOrMeta && e.key.toLowerCase() === "x") {
        e.preventDefault();
        copyToClipboard("cut");
        return;
      }

      if (isCtrlOrMeta && e.key.toLowerCase() === "c") {
        e.preventDefault();
        copyToClipboard("copy");
        return;
      }

      if (isCtrlOrMeta && e.key.toLowerCase() === "v") {
        if (clipboard && clipboard.keys.length > 0) {
          e.preventDefault();
          onPasteItems(clipboard);
        }
        return;
      }

      if (e.key === "Delete") {
        const targets = getEffectiveSelectedItems();
        if (targets.length > 0) {
          e.preventDefault();
          onTrashItems(targets);
        }
        return;
      }

      if (e.key === "Escape") {
        if (clipboard?.mode === "cut") {
          setClipboard(null);
        } else if (selectedKeys.size > 0) {
          setSelectedKeys(new Set());
        }
        return;
      }

      // Type-ahead jump to item
      if (
        !isCtrlOrMeta &&
        !e.altKey &&
        e.key.length === 1 &&
        /[\p{L}\p{N}_-]/u.test(e.key) &&
        items.length > 0
      ) {
        const state = typeAheadRef.current;
        if (state.timer !== null) window.clearTimeout(state.timer);
        state.buffer += e.key.toLowerCase();
        state.timer = window.setTimeout(() => {
          state.buffer = "";
          state.timer = null;
        }, 550);

        const match = items.find((it) =>
          it.title.toLowerCase().startsWith(state.buffer)
        );
        if (match) {
          setFocusedKey(match.key);
          setSelectedKeys(new Set([match.key]));
          setAnchorKey(match.key);
          scrollRowIntoView(match.key);
        }
      }
    },
    [
      renamingKey,
      items,
      focusedKey,
      indexByKey,
      anchorKey,
      selectRange,
      scrollRowIntoView,
      handleToggleSelect,
      itemByKey,
      getEffectiveSelectedItems,
      onOpenItem,
      onNavigateUp,
      handleSelectAll,
      copyToClipboard,
      clipboard,
      onPasteItems,
      onTrashItems,
      selectedKeys.size,
    ]
  );

  const cutKeySet = useMemo(() => {
    if (clipboard?.mode !== "cut") return new Set<string>();
    return new Set(clipboard.keys);
  }, [clipboard]);

  return {
    selectedKeys,
    setSelectedKeys,
    focusedKey,
    setFocusedKey,
    anchorKey,
    setAnchorKey,
    renamingKey,
    setRenamingKey,
    clipboard,
    cutKeySet,
    itemByKey,
    handleRowClick,
    handleToggleSelect,
    handleSelectAll,
    handleClearSelection,
    copyToClipboard,
    clearClipboard,
    handleKeyDown,
  };
}
