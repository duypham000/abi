import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDispatch } from "react-redux";
import { canvasApi, useGetCanvasByIdQuery, useCreateCanvasMutation, useUpdateCanvasMutation } from "@/infrastructure/api/canvasApi";
import { setPageTitle } from "@/presentation/store/appSlice";
import type { AppDispatch } from "@/presentation/store";
import {
  parseCanvasMetadata,
  serializeCanvasMetadata,
  type CanvasDto,
  type CanvasMetadata,
  type CanvasScene,
} from "@/core/interfaces/canvas";
import { generateLowResCanvasThumbnail, setCachedCanvasThumbnail } from "../utils/canvasThumbnail";

export type SaveStatus = "idle" | "saving" | "success" | "error";

const SUCCESS_RESET_DELAY = 500;
const SCENE_DEBOUNCE_MS = 1500;
const TITLE_DEBOUNCE_MS = 600;

export const EMPTY_SCENE: CanvasScene = {
  elements: [],
  appState: {},
  files: {},
};

export function sanitizeAppState(
  appState: Record<string, unknown> | null | undefined
): Record<string, unknown> {
  if (!appState) return {};
  const { collaborators: _collaborators, ...rest } = appState as Record<string, unknown>;
  return rest;
}

function parseScene(raw: string | null | undefined): CanvasScene {
  if (!raw) return EMPTY_SCENE;
  try {
    const parsed = JSON.parse(raw) as CanvasScene;
    return {
      elements: parsed.elements ?? [],
      appState: sanitizeAppState(parsed.appState),
      files: parsed.files ?? {},
    };
  } catch {
    return EMPTY_SCENE;
  }
}

export function useCanvasEditor(id: number, autoSave = true) {
  const dispatch = useDispatch<AppDispatch>();
  const isValidId = Number.isFinite(id) && id > 0;
  const { data, isLoading, isFetching, isError } = useGetCanvasByIdQuery(id, { skip: !isValidId });
  const [updateCanvas] = useUpdateCanvasMutation();
  const [createCanvas] = useCreateCanvasMutation();

  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const [liveTitle, setLiveTitle] = useState<string | null>(null);
  const [liveMetadata, setLiveMetadata] = useState<string | null>(null);

  const rawCanvas = data ?? null;
  const canvas = useMemo<CanvasDto | null>(() => {
    if (!rawCanvas) return null;
    if (liveTitle === null && liveMetadata === null) return rawCanvas;
    return {
      ...rawCanvas,
      ...(liveTitle !== null ? { title: liveTitle } : {}),
      ...(liveMetadata !== null ? { metadata: liveMetadata } : {}),
    };
  }, [rawCanvas, liveTitle, liveMetadata]);

  const notFound = !isValidId || (!isLoading && isError && !rawCanvas);
  const lastSavedRef = useRef<string>("");
  const lastSavedTitleRef = useRef<string>("Untitled Canvas");
  const lastSavedMetaRef = useRef<string | null>(null);
  const latestSceneRef = useRef<CanvasScene>(EMPTY_SCENE);
  const latestTitleRef = useRef<string>("Untitled Canvas");
  const latestMetaRef = useRef<string | null>(null);
  const autoSaveRef = useRef(autoSave);
  autoSaveRef.current = autoSave;
  const sceneTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const titleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const successTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Stabilize initialScene per canvasId so auto-save RTK refetches do not recreate
  // initialScene or reset Yjs collaboration / Excalidraw state.
  const initializedForIdRef = useRef<number | null>(null);
  const initialSceneRef = useRef<CanvasScene | null>(null);

  if (!isValidId) {
    initializedForIdRef.current = null;
    initialSceneRef.current = null;
  } else if (initializedForIdRef.current !== id) {
    if (rawCanvas && Number(rawCanvas.id) === id) {
      const parsed = parseScene(rawCanvas.scene);
      const initialTitle = rawCanvas.title || "Untitled Canvas";
      const initialMeta = rawCanvas.metadata ?? null;
      initializedForIdRef.current = id;
      initialSceneRef.current = parsed;
      latestSceneRef.current = parsed;
      lastSavedRef.current = rawCanvas.scene ?? "";
      latestTitleRef.current = initialTitle;
      lastSavedTitleRef.current = initialTitle;
      latestMetaRef.current = initialMeta;
      lastSavedMetaRef.current = initialMeta;
    } else {
      initializedForIdRef.current = null;
      initialSceneRef.current = null;
    }
  }

  useEffect(() => {
    setLiveTitle(null);
    setLiveMetadata(null);
    if (sceneTimerRef.current) {
      clearTimeout(sceneTimerRef.current);
      sceneTimerRef.current = null;
    }
    if (titleTimerRef.current) {
      clearTimeout(titleTimerRef.current);
      titleTimerRef.current = null;
    }
  }, [id]);

  const initialScene = initialSceneRef.current;

  useEffect(() => {
    if (!canvas) return;
    dispatch(setPageTitle(canvas.title || "Untitled Canvas"));
  }, [dispatch, canvas?.title]);

  const performSave = useCallback(
    async (sceneToSave: CanvasScene, explicit = false) => {
      if (!rawCanvas) return;
      const serialized = JSON.stringify(sceneToSave);
      const targetTitle = (latestTitleRef.current ?? rawCanvas.title ?? "").trim() || "Untitled Canvas";
      const targetMeta = latestMetaRef.current ?? rawCanvas.metadata ?? null;

      const sceneChanged = serialized !== lastSavedRef.current;
      const titleChanged = targetTitle !== lastSavedTitleRef.current;
      const metaChanged = targetMeta !== lastSavedMetaRef.current;

      if (!sceneChanged && !titleChanged && !metaChanged) {
        if (explicit) {
          setSaveStatus("success");
          if (successTimerRef.current) clearTimeout(successTimerRef.current);
          successTimerRef.current = setTimeout(() => setSaveStatus("idle"), SUCCESS_RESET_DELAY);
        }
        return;
      }

      setSaveStatus("saving");
      if (successTimerRef.current) {
        clearTimeout(successTimerRef.current);
        successTimerRef.current = null;
      }

      const existingMeta = parseCanvasMetadata(targetMeta);
      let nextThumb = existingMeta.thumbnail;
      if (sceneChanged || !nextThumb) {
        const thumb = await generateLowResCanvasThumbnail(sceneToSave);
        if (thumb) {
          setCachedCanvasThumbnail(id, thumb);
          nextThumb = thumb;
        }
      }
      const nextMetadata = serializeCanvasMetadata({
        ...existingMeta,
        thumbnail: nextThumb,
      });

      const payload = {
        title: targetTitle,
        scene: serialized,
        metadata: nextMetadata,
        lastSync: new Date().toISOString(),
        status: (rawCanvas.status ?? 1) as 0 | 1,
      };

      const result = await updateCanvas({ id, body: payload });

      if ("error" in result) {
        setSaveStatus("error");
      } else {
        lastSavedRef.current = serialized;
        lastSavedTitleRef.current = targetTitle;
        lastSavedMetaRef.current = nextMetadata;
        latestMetaRef.current = nextMetadata;
        setSaveStatus("success");
        successTimerRef.current = setTimeout(() => setSaveStatus("idle"), SUCCESS_RESET_DELAY);
      }
    },
    [rawCanvas, id, updateCanvas]
  );

  const createNewCanvas = useCallback(
    async (title = "Untitled Canvas") => {
      const payload = {
        title,
        scene: JSON.stringify(EMPTY_SCENE),
        metadata: null,
        lastSync: new Date().toISOString(),
        status: 1 as const,
      };
      return await createCanvas(payload).unwrap();
    },
    [createCanvas]
  );

  const handleSceneChange = useCallback(
    (elements: readonly unknown[], appState: Record<string, unknown>, files: Record<string, unknown>) => {
      const newScene: CanvasScene = {
        elements,
        appState: sanitizeAppState(appState),
        files,
      };
      latestSceneRef.current = newScene;
      if (!autoSaveRef.current) return;
      if (sceneTimerRef.current) clearTimeout(sceneTimerRef.current);
      sceneTimerRef.current = setTimeout(() => performSave(latestSceneRef.current), SCENE_DEBOUNCE_MS);
    },
    [performSave]
  );

  const handleTitleChange = useCallback(
    (newTitle: string) => {
      latestTitleRef.current = newTitle;
      setLiveTitle(newTitle);
      dispatch(setPageTitle(newTitle || "Untitled Canvas"));
      if (isValidId) {
        dispatch(
          canvasApi.util.updateQueryData("getCanvasById", id, (draft) => {
            draft.title = newTitle;
          })
        );
      }
      if (!autoSaveRef.current) return;
      if (titleTimerRef.current) clearTimeout(titleTimerRef.current);
      titleTimerRef.current = setTimeout(() => {
        titleTimerRef.current = null;
        void performSave(latestSceneRef.current);
      }, TITLE_DEBOUNCE_MS);
    },
    [dispatch, id, isValidId, performSave]
  );

  const handleMetadataChange = useCallback(
    (nextMeta: CanvasMetadata) => {
      const serialized = serializeCanvasMetadata(nextMeta);
      latestMetaRef.current = serialized;
      setLiveMetadata(serialized);
      if (isValidId) {
        dispatch(
          canvasApi.util.updateQueryData("getCanvasById", id, (draft) => {
            draft.metadata = serialized;
          })
        );
      }
      if (!autoSaveRef.current) return;
      if (titleTimerRef.current) clearTimeout(titleTimerRef.current);
      titleTimerRef.current = setTimeout(() => {
        titleTimerRef.current = null;
        void performSave(latestSceneRef.current);
      }, TITLE_DEBOUNCE_MS);
    },
    [dispatch, id, isValidId, performSave]
  );

  const triggerSave = useCallback(
    async (customScene?: CanvasScene) => {
      if (sceneTimerRef.current) {
        clearTimeout(sceneTimerRef.current);
        sceneTimerRef.current = null;
      }
      if (titleTimerRef.current) {
        clearTimeout(titleTimerRef.current);
        titleTimerRef.current = null;
      }
      const sceneToSave = customScene ?? latestSceneRef.current;
      await performSave(sceneToSave, true);
    },
    [performSave]
  );

  const getLatestScene = useCallback((): CanvasScene => {
    return latestSceneRef.current;
  }, []);

  useEffect(() => {
    return () => {
      if (sceneTimerRef.current) clearTimeout(sceneTimerRef.current);
      if (titleTimerRef.current) clearTimeout(titleTimerRef.current);
      if (successTimerRef.current) clearTimeout(successTimerRef.current);
    };
  }, []);

  return {
    canvas,
    isLoading,
    isFetching,
    notFound,
    saveStatus,
    initialScene,
    handleSceneChange,
    handleTitleChange,
    handleMetadataChange,
    triggerSave,
    getLatestScene,
    createNewCanvas,
  };
}
