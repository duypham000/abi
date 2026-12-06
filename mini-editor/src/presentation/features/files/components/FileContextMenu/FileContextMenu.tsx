import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ClipboardPaste,
  Copy,
  ExternalLink,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Frame,
  Pencil,
  Plus,
  Scissors,
  Trash2,
} from "lucide-react";
import type { UnifiedFileItem } from "../../types";
import "./FileContextMenu.scss";

export interface FileContextMenuState {
  x: number;
  y: number;
  targetItem: UnifiedFileItem | null;
}

interface FileContextMenuProps {
  menu: FileContextMenuState | null;
  selectedCount: number;
  hasClipboard: boolean;
  onClose: () => void;
  onOpenItem: (item: UnifiedFileItem) => void;
  onOpenDocPopup?: (docId: number) => void;
  onRenameItem: (item: UnifiedFileItem) => void;
  onCut: () => void;
  onCopy: () => void;
  onPaste: () => void;
  onMove: () => void;
  onTrash: () => void;
  onNewDoc: () => void;
  onNewCanvas: () => void;
  onNewFolder: () => void;
  onSelectAll: () => void;
}

export function FileContextMenu({
  menu,
  selectedCount,
  hasClipboard,
  onClose,
  onOpenItem,
  onOpenDocPopup,
  onRenameItem,
  onCut,
  onCopy,
  onPaste,
  onMove,
  onTrash,
  onNewDoc,
  onNewCanvas,
  onNewFolder,
  onSelectAll,
}: FileContextMenuProps) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: 0, top: 0 });

  useLayoutEffect(() => {
    if (!menu) return;
    const el = menuRef.current;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const mw = el?.offsetWidth ?? 210;
    const mh = el?.offsetHeight ?? 260;
    setPos({
      left: Math.min(menu.x, Math.max(8, vw - mw - 8)),
      top: Math.min(menu.y, Math.max(8, vh - mh - 8)),
    });
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    const onPointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [menu, onClose]);

  if (!menu) return null;

  const { targetItem } = menu;
  const multiLabel = selectedCount > 1 ? ` (${selectedCount})` : "";

  return (
    <div
      ref={menuRef}
      className="file-context-menu"
      style={{ left: pos.left, top: pos.top }}
      role="menu"
      onContextMenu={(e) => e.preventDefault()}
    >
      {targetItem ? (
        <>
          {selectedCount <= 1 && (
            <button
              type="button"
              className="file-context-menu__item"
              onClick={() => {
                onOpenItem(targetItem);
                onClose();
              }}
            >
              <FolderOpen size={14} />
              <span>Mở</span>
              <kbd>Enter</kbd>
            </button>
          )}
          {selectedCount <= 1 && targetItem.kind === "doc" && onOpenDocPopup && (
            <button
              type="button"
              className="file-context-menu__item"
              onClick={() => {
                onOpenDocPopup(targetItem.id);
                onClose();
              }}
            >
              <ExternalLink size={14} />
              <span>Mở cửa sổ mới</span>
            </button>
          )}
          {selectedCount <= 1 && (
            <button
              type="button"
              className="file-context-menu__item"
              onClick={() => {
                onRenameItem(targetItem);
                onClose();
              }}
            >
              <Pencil size={14} />
              <span>Đổi tên</span>
              <kbd>F2</kbd>
            </button>
          )}

          <div className="file-context-menu__divider" />

          <button
            type="button"
            className="file-context-menu__item"
            onClick={() => {
              onCut();
              onClose();
            }}
          >
            <Scissors size={14} />
            <span>Cắt{multiLabel}</span>
            <kbd>Ctrl+X</kbd>
          </button>
          <button
            type="button"
            className="file-context-menu__item"
            onClick={() => {
              onCopy();
              onClose();
            }}
          >
            <Copy size={14} />
            <span>Sao chép{multiLabel}</span>
            <kbd>Ctrl+C</kbd>
          </button>
          <button
            type="button"
            className="file-context-menu__item"
            onClick={() => {
              onMove();
              onClose();
            }}
          >
            <FolderInput size={14} />
            <span>Di chuyển tới…{multiLabel}</span>
          </button>

          <div className="file-context-menu__divider" />

          <button
            type="button"
            className="file-context-menu__item is-danger"
            onClick={() => {
              onTrash();
              onClose();
            }}
          >
            <Trash2 size={14} />
            <span>Chuyển vào thùng rác{multiLabel}</span>
            <kbd>Del</kbd>
          </button>
        </>
      ) : (
        <>
          <button
            type="button"
            className="file-context-menu__item"
            onClick={() => {
              onNewDoc();
              onClose();
            }}
          >
            <Plus size={14} />
            <span>Tạo Doc mới</span>
          </button>
          <button
            type="button"
            className="file-context-menu__item"
            onClick={() => {
              onNewCanvas();
              onClose();
            }}
          >
            <Frame size={14} />
            <span>Tạo Canvas mới</span>
          </button>
          <button
            type="button"
            className="file-context-menu__item"
            onClick={() => {
              onNewFolder();
              onClose();
            }}
          >
            <FolderPlus size={14} />
            <span>Tạo thư mục mới</span>
          </button>

          <div className="file-context-menu__divider" />

          <button
            type="button"
            className="file-context-menu__item"
            disabled={!hasClipboard}
            onClick={() => {
              onPaste();
              onClose();
            }}
          >
            <ClipboardPaste size={14} />
            <span>Dán vào đây</span>
            <kbd>Ctrl+V</kbd>
          </button>
          <button
            type="button"
            className="file-context-menu__item"
            onClick={() => {
              onSelectAll();
              onClose();
            }}
          >
            <span>Chọn tất cả</span>
            <kbd>Ctrl+A</kbd>
          </button>
        </>
      )}
    </div>
  );
}
