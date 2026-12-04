import { useEffect, useMemo, useState } from "react";
import { Input, Modal } from "antd";
import { Folder, FolderOpen, Home } from "lucide-react";
import type { FolderDto } from "@/infrastructure/tauri/folderService";

export type FolderModalMode =
  | { type: "create"; parentId: string | null; parentLabel: string }
  | { type: "rename"; folder: FolderDto }
  | {
      type: "move";
      title: string;
      initialTargetId: string | null;
      disabledFolderIds: Set<string>;
      onConfirmMove: (targetFolderId: string | null) => Promise<void> | void;
    };

interface FolderModalProps {
  mode: FolderModalMode | null;
  activeFolders: FolderDto[];
  onClose: () => void;
  onCreateFolder: (name: string, parentId: string | null) => Promise<void> | void;
  onRenameFolder: (id: string, name: string) => Promise<void> | void;
}

interface FlatTreeOption {
  folder: FolderDto;
  depth: number;
}

export function FolderModal({
  mode,
  activeFolders,
  onClose,
  onCreateFolder,
  onRenameFolder,
}: FolderModalProps) {
  const [name, setName] = useState("");
  const [selectedTargetId, setSelectedTargetId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!mode) return;
    if (mode.type === "create") {
      setName("");
    } else if (mode.type === "rename") {
      setName(mode.folder.name);
    } else if (mode.type === "move") {
      setSelectedTargetId(mode.initialTargetId);
    }
  }, [mode]);

  const treeOptions = useMemo<FlatTreeOption[]>(() => {
    const byParent = new Map<string | null, FolderDto[]>();
    const activeIds = new Set(activeFolders.map((f) => f.id));
    for (const f of activeFolders) {
      const pid = f.parentId && activeIds.has(f.parentId) ? f.parentId : null;
      const list = byParent.get(pid) ?? [];
      list.push(f);
      byParent.set(pid, list);
    }
    for (const list of byParent.values()) {
      list.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
    }

    const result: FlatTreeOption[] = [];
    const visit = (parentId: string | null, depth: number) => {
      for (const f of byParent.get(parentId) ?? []) {
        result.push({ folder: f, depth });
        visit(f.id, depth + 1);
      }
    };
    visit(null, 0);
    return result;
  }, [activeFolders]);

  const handleOk = async () => {
    if (!mode) return;
    setSubmitting(true);
    try {
      if (mode.type === "create") {
        await onCreateFolder(name.trim() || "Untitled Folder", mode.parentId);
      } else if (mode.type === "rename") {
        await onRenameFolder(mode.folder.id, name.trim() || mode.folder.name);
      } else if (mode.type === "move") {
        await mode.onConfirmMove(selectedTargetId);
      }
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  const title =
    mode?.type === "create"
      ? `Tạo thư mục mới (${mode.parentLabel})`
      : mode?.type === "rename"
        ? "Đổi tên thư mục"
        : mode?.type === "move"
          ? mode.title
          : "";

  return (
    <Modal
      open={Boolean(mode)}
      title={title}
      onCancel={onClose}
      onOk={handleOk}
      confirmLoading={submitting}
      okText={mode?.type === "move" ? "Di chuyển" : mode?.type === "rename" ? "Lưu" : "Tạo"}
      cancelText="Huỷ"
      destroyOnClose
    >
      {mode && (mode.type === "create" || mode.type === "rename") && (
        <Input
          autoFocus
          placeholder="Nhập tên thư mục…"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onPressEnter={() => void handleOk()}
        />
      )}

      {mode?.type === "move" && (
        <div
          style={{
            maxHeight: 320,
            overflowY: "auto",
            border: "1px solid var(--border-color, #e4e4e7)",
            borderRadius: 8,
            padding: 6,
            display: "flex",
            flexDirection: "column",
            gap: 2,
          }}
        >
          <button
            type="button"
            onClick={() => setSelectedTargetId(null)}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              padding: "7px 10px",
              borderRadius: 6,
              border: "none",
              textAlign: "left",
              cursor: "pointer",
              background: selectedTargetId === null ? "rgba(108, 108, 255, 0.14)" : "transparent",
              color: selectedTargetId === null ? "#6c6cff" : "inherit",
              fontWeight: selectedTargetId === null ? 600 : 500,
              fontSize: "0.8125rem",
            }}
          >
            <Home size={15} />
            <span>Root (Thư mục gốc)</span>
          </button>

          {treeOptions.map(({ folder, depth }) => {
            const disabled = mode.disabledFolderIds.has(folder.id);
            const active = selectedTargetId === folder.id;
            return (
              <button
                key={folder.id}
                type="button"
                disabled={disabled}
                onClick={() => setSelectedTargetId(folder.id)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  padding: "7px 10px",
                  paddingLeft: `${10 + (depth + 1) * 16}px`,
                  borderRadius: 6,
                  border: "none",
                  textAlign: "left",
                  cursor: disabled ? "not-allowed" : "pointer",
                  opacity: disabled ? 0.45 : 1,
                  background: active ? "rgba(108, 108, 255, 0.14)" : "transparent",
                  color: active ? "#6c6cff" : "inherit",
                  fontWeight: active ? 600 : 400,
                  fontSize: "0.8125rem",
                }}
              >
                {active ? <FolderOpen size={15} /> : <Folder size={15} />}
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {folder.name}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </Modal>
  );
}
