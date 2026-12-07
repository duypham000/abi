import { useCallback, useEffect, useRef, useState } from "react";

export interface MarqueeRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface UseMarqueeSelectionOptions {
  containerRef: React.RefObject<HTMLElement | null>;
  disabled?: boolean;
  onSelectionChange: (keys: Set<string>, additive: boolean) => void;
}

export function useMarqueeSelection({
  containerRef,
  disabled = false,
  onSelectionChange,
}: UseMarqueeSelectionOptions) {
  const [marqueeRect, setMarqueeRect] = useState<MarqueeRect | null>(null);
  const startPointRef = useRef<{ x: number; y: number; additive: boolean } | null>(null);
  const rafRef = useRef<number | null>(null);

  const computeSelection = useCallback(
    (rect: MarqueeRect, additive: boolean) => {
      const container = containerRef.current;
      if (!container) return;
      const containerBox = container.getBoundingClientRect();
      const absLeft = containerBox.left + rect.left;
      const absTop = containerBox.top + rect.top;
      const absRight = absLeft + rect.width;
      const absBottom = absTop + rect.height;

      const matched = new Set<string>();
      const rows = container.querySelectorAll<HTMLElement>("[data-file-key]");
      rows.forEach((row) => {
        const key = row.dataset.fileKey;
        if (!key) return;
        const r = row.getBoundingClientRect();
        const intersects =
          r.left < absRight &&
          r.right > absLeft &&
          r.top < absBottom &&
          r.bottom > absTop;
        if (intersects) {
          matched.add(key);
        }
      });

      onSelectionChange(matched, additive);
    },
    [containerRef, onSelectionChange]
  );

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (disabled || e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      // Only start marquee when clicking empty area / container background, not on rows, headers, buttons, or inputs
      if (
        target.closest(
          "[data-file-key], .file-explorer-header, button, input, a, .file-context-menu"
        )
      ) {
        return;
      }

      const container = containerRef.current;
      if (!container) return;

      const box = container.getBoundingClientRect();
      startPointRef.current = {
        x: e.clientX - box.left,
        y: e.clientY - box.top,
        additive: e.ctrlKey || e.metaKey,
      };
    },
    [disabled, containerRef]
  );

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const start = startPointRef.current;
      const container = containerRef.current;
      if (!start || !container) return;

      const box = container.getBoundingClientRect();
      const curX = Math.max(0, Math.min(box.width, e.clientX - box.left));
      const curY = Math.max(0, Math.min(box.height, e.clientY - box.top));

      const left = Math.min(start.x, curX);
      const top = Math.min(start.y, curY);
      const width = Math.abs(curX - start.x);
      const height = Math.abs(curY - start.y);

      if (width < 4 && height < 4) return;

      const rect: MarqueeRect = { left, top, width, height };
      setMarqueeRect(rect);

      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(() => {
        computeSelection(rect, start.additive);
      });
    };

    const handlePointerUp = () => {
      if (!startPointRef.current) return;
      startPointRef.current = null;
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      setMarqueeRect(null);
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerUp);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerUp);
    };
  }, [containerRef, computeSelection]);

  return {
    marqueeRect,
    handleMarqueePointerDown: handlePointerDown,
  };
}
