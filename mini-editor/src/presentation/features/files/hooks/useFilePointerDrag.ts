import { useCallback, useEffect, useRef, useState } from "react";
import type { UnifiedFileItem } from "../types";

export const ROOT_DROP_ID = "__root__";

export interface PointerDragState {
  keys: string[];
  label: string;
  x: number;
  y: number;
}

interface UseFilePointerDragOptions {
  selectedKeys: Set<string>;
  renamingKey: string | null;
  canDropToFolder: (keys: string[], targetFolderId: string | null) => boolean;
  onDragKeysStart: (keys: string[]) => void;
  onDragKeysEnd: () => void;
  onDropItemsToFolder: (keys: string[], targetFolderId: string | null) => void;
  onSpringOpenFolder: (folderId: string) => void;
}

export function useFilePointerDrag({
  selectedKeys,
  renamingKey,
  canDropToFolder,
  onDragKeysStart,
  onDragKeysEnd,
  onDropItemsToFolder,
  onSpringOpenFolder,
}: UseFilePointerDragOptions) {
  const [dragState, setDragState] = useState<PointerDragState | null>(null);
  const [dropTargetFolderId, setDropTargetFolderId] = useState<string | null | undefined>(
    undefined
  );

  const pendingRef = useRef<{
    startX: number;
    startY: number;
    item: UnifiedFileItem;
  } | null>(null);

  const activeDragRef = useRef<PointerDragState | null>(null);
  const dropTargetRef = useRef<string | null | undefined>(undefined);
  const justFinishedDragRef = useRef(false);
  const springTimerRef = useRef<number | null>(null);

  const selectedKeysRef = useRef(selectedKeys);
  selectedKeysRef.current = selectedKeys;

  const clearSpringTimer = useCallback(() => {
    if (springTimerRef.current !== null) {
      window.clearTimeout(springTimerRef.current);
      springTimerRef.current = null;
    }
  }, []);

  const cleanupDrag = useCallback(() => {
    clearSpringTimer();
    pendingRef.current = null;
    activeDragRef.current = null;
    dropTargetRef.current = undefined;
    setDragState(null);
    setDropTargetFolderId(undefined);
    document.body.classList.remove("is-tomo-file-dragging");
    onDragKeysEnd();
  }, [clearSpringTimer, onDragKeysEnd]);

  const handleRowPointerDown = useCallback(
    (item: UnifiedFileItem, e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0 || renamingKey === item.key) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, button, a, .file-row-actions")) return;

      pendingRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        item,
      };
    },
    [renamingKey]
  );

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const pending = pendingRef.current;
      let current = activeDragRef.current;

      if (!current) {
        if (!pending) return;
        const dist = Math.hypot(e.clientX - pending.startX, e.clientY - pending.startY);
        if (dist < 6) return;

        const sel = selectedKeysRef.current;
        const keys =
          sel.has(pending.item.key) && sel.size > 0
            ? Array.from(sel)
            : [pending.item.key];
        const label =
          keys.length === 1 ? pending.item.title : `Di chuyển ${keys.length} mục`;

        onDragKeysStart(keys);
        current = { keys, label, x: e.clientX, y: e.clientY };
        activeDragRef.current = current;
        document.body.classList.add("is-tomo-file-dragging");
        setDragState(current);
      } else {
        current = { ...current, x: e.clientX, y: e.clientY };
        activeDragRef.current = current;
        setDragState(current);
      }

      // Auto-scroll .dashboard-main near top/bottom edges
      const scroller = document.querySelector<HTMLElement>(".dashboard-main");
      if (scroller) {
        const rect = scroller.getBoundingClientRect();
        const edge = 48;
        if (e.clientY < rect.top + edge) scroller.scrollTop -= 12;
        else if (e.clientY > rect.bottom - edge) scroller.scrollTop += 12;
      }

      // Hit-test drop target under cursor
      const hitEl = document.elementFromPoint(e.clientX, e.clientY);
      const dropEl = hitEl?.closest<HTMLElement>("[data-drop-folder-id]");
      let nextTarget: string | null | undefined = undefined;

      if (dropEl) {
        const rawId = dropEl.dataset.dropFolderId;
        const candidateId = rawId === ROOT_DROP_ID ? null : rawId ?? null;
        if (canDropToFolder(current.keys, candidateId)) {
          nextTarget = candidateId;
        }
      }

      if (dropTargetRef.current !== nextTarget) {
        dropTargetRef.current = nextTarget;
        setDropTargetFolderId(nextTarget);
        clearSpringTimer();

        if (typeof nextTarget === "string") {
          const folderToOpen = nextTarget;
          springTimerRef.current = window.setTimeout(() => {
            if (activeDragRef.current && dropTargetRef.current === folderToOpen) {
              onSpringOpenFolder(folderToOpen);
            }
          }, 750);
        }
      }
    };

    const handlePointerUp = () => {
      const current = activeDragRef.current;
      const target = dropTargetRef.current;

      if (current) {
        justFinishedDragRef.current = true;
        window.setTimeout(() => {
          justFinishedDragRef.current = false;
        }, 60);

        if (target !== undefined) {
          onDropItemsToFolder(current.keys, target);
        }
        cleanupDrag();
      } else {
        pendingRef.current = null;
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && activeDragRef.current) {
        cleanupDrag();
      }
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerUp);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerUp);
      window.removeEventListener("keydown", handleKeyDown);
      clearSpringTimer();
      document.body.classList.remove("is-tomo-file-dragging");
    };
  }, [
    canDropToFolder,
    clearSpringTimer,
    cleanupDrag,
    onDragKeysStart,
    onDropItemsToFolder,
    onSpringOpenFolder,
  ]);

  return {
    dragState,
    dropTargetFolderId,
    justFinishedDragRef,
    handleRowPointerDown,
  };
}
