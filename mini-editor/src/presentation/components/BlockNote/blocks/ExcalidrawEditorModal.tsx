import { useCallback, useRef, useState, useEffect } from "react";
import { Modal, Button, Input, Spin } from "antd";
import { Excalidraw } from "@excalidraw/excalidraw";
import "@excalidraw/excalidraw/index.css";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import {
  useGetCanvasByIdQuery,
  useCreateCanvasMutation,
  useUpdateCanvasMutation,
} from "@/infrastructure/api/canvasApi";
import { parseCanvasMetadata, serializeCanvasMetadata } from "@/core/interfaces/canvas";
import type { CanvasScene } from "@/core/interfaces/canvas";
import { generateLowResCanvasThumbnail } from "@/presentation/features/canvas/utils/canvasThumbnail";
import { DRAFT_PREFIX } from "./excalidraw-block";

const EMPTY_SCENE: CanvasScene = { elements: [], appState: {}, files: {} };

function parseScene(raw: string | null | undefined): CanvasScene {
  if (!raw) return EMPTY_SCENE;
  try {
    const p = JSON.parse(raw) as CanvasScene;
    return { elements: p.elements ?? [], appState: p.appState ?? {}, files: p.files ?? {} };
  } catch {
    return EMPTY_SCENE;
  }
}

async function generateThumbnail(api: ExcalidrawImperativeAPI): Promise<string | null> {
  return generateLowResCanvasThumbnail({
    elements: api.getSceneElements(),
    appState: api.getAppState() as Record<string, unknown>,
    files: api.getFiles() as Record<string, unknown>,
  });
}

interface ExcalidrawEditorModalProps {
  canvasId: string;
  isOpen: boolean;
  onClose: () => void;
  /** Called after save with (realCanvasId, thumbnailBase64) */
  onSaved: (realCanvasId: string, thumbnail: string) => void;
}

export function ExcalidrawEditorModal({
  canvasId,
  isOpen,
  onClose,
  onSaved,
}: ExcalidrawEditorModalProps) {
  const [resolvedCanvasId, setResolvedCanvasId] = useState(canvasId);
  const resolvedIdRef = useRef(canvasId);
  const savingRef = useRef(false);
  useEffect(() => {
    setResolvedCanvasId(canvasId);
    resolvedIdRef.current = canvasId;
  }, [canvasId]);

  const isDraft = resolvedCanvasId.startsWith(DRAFT_PREFIX);
  const realId = isDraft ? undefined : Number(resolvedCanvasId);

  const { data: canvasData, isLoading: isLoadingCanvas } = useGetCanvasByIdQuery(realId!, {
    skip: !realId,
  });
  const [createCanvas] = useCreateCanvasMutation();
  const [updateCanvas] = useUpdateCanvasMutation();

  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null);
  const [title, setTitle] = useState("Untitled Canvas");
  const [isSaving, setIsSaving] = useState(false);

  // Sync title from loaded canvas
  useEffect(() => {
    if (canvasData?.title) setTitle(canvasData.title);
  }, [canvasData?.title]);

  const initialScene = canvasData ? parseScene(canvasData.scene) : EMPTY_SCENE;

  const handleSave = useCallback(async () => {
    const api = apiRef.current;
    if (!api || savingRef.current) return;

    savingRef.current = true;
    setIsSaving(true);
    try {
      const elements = api.getSceneElements();
      const appState = api.getAppState() as Record<string, unknown>;
      const { collaborators: _, ...cleanAppState } = appState as Record<string, unknown> & { collaborators?: unknown };
      const files = api.getFiles() as Record<string, unknown>;
      const scene: CanvasScene = { elements, appState: cleanAppState, files };

      const thumbnail = await generateThumbnail(api);
      const existingMeta = parseCanvasMetadata(canvasData?.metadata ?? null);
      const newMeta = serializeCanvasMetadata({
        ...existingMeta,
        thumbnail: thumbnail || existingMeta.thumbnail,
      });

      let savedId: string;
      const currentResolved = resolvedIdRef.current;
      const currentlyDraft = currentResolved.startsWith(DRAFT_PREFIX);

      if (currentlyDraft) {
        const result = await createCanvas({
          title,
          scene: JSON.stringify(scene),
          metadata: newMeta,
          lastSync: new Date().toISOString(),
          status: 1,
        }).unwrap();
        savedId = String(result.id);
        resolvedIdRef.current = savedId;
        setResolvedCanvasId(savedId);
      } else {
        const currentRealId = Number(currentResolved);
        await updateCanvas({
          id: currentRealId,
          body: {
            title,
            scene: JSON.stringify(scene),
            metadata: newMeta,
            lastSync: new Date().toISOString(),
            status: canvasData?.status ?? 1,
          },
        }).unwrap();
        savedId = String(currentRealId);
      }

      onSaved(savedId, thumbnail ?? "");
      onClose();
    } catch (e) {
      console.error("[ExcalidrawModal] save failed", e);
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  }, [canvasData, createCanvas, updateCanvas, title, onSaved, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      const isCtrlOrMeta = e.ctrlKey || e.metaKey;
      const isKeyS = e.key === "s" || e.key === "S" || e.code === "KeyS";
      if (isCtrlOrMeta && isKeyS) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        handleSave();
      }
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [isOpen, handleSave]);

  return (
    <Modal
      open={isOpen}
      onCancel={onClose}
      width="92vw"
      style={{ top: 20, maxWidth: 1400 }}
      styles={{ body: { padding: 0, height: "80vh", display: "flex", flexDirection: "column" } }}
      title={
        <Input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          variant="borderless"
          style={{ fontWeight: 600, fontSize: 16, padding: "0 4px" }}
          placeholder="Tên canvas"
        />
      }
      footer={
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <Button onClick={onClose}>Hủy</Button>
          <Button type="primary" loading={isSaving} onClick={handleSave}>
            Lưu & Đóng
          </Button>
        </div>
      }
      destroyOnHidden
    >
      {!realId || !isLoadingCanvas ? (
        <div style={{ flex: 1, position: "relative", overflow: "hidden" }}>
          {isOpen && (
            <Excalidraw
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              excalidrawAPI={(api: ExcalidrawImperativeAPI) => { apiRef.current = api; }}
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              initialData={realId ? (initialScene as any) : undefined}
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              theme={"light" as any}
            />
          )}
        </div>
      ) : (
        <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <Spin size="large" />
        </div>
      )}
    </Modal>
  );
}
