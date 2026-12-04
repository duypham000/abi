/**
 * GoldenLayoutHost — exports panel registry utilities used by WorkspaceShell.
 *
 * WorkspaceShell owns the GoldenLayoutContext.Provider so that ActivityBar
 * (a sibling of the GL host div) is inside the provider tree.
 */
import { useCallback, lazy, Suspense, type RefObject, type ReactPortal } from "react";
import type { ContentItem, ComponentItem } from "golden-layout";
import { LayoutManager } from "golden-layout";
import type { GoldenLayout } from "golden-layout";
import type { OpenPanelOptions } from "./GoldenLayoutContext";
import type { ComponentMap } from "./useGoldenLayoutSetup";
import { PANEL_TITLES, PANEL_TYPES, type PanelState, type PanelType } from "./panelRegistry";
import { ensureTabIconAndTooltip } from "./useGLExtensions";
import { useAgentStore } from "@/presentation/features/agent/store/agentStore";

// ── Lazy-loaded panel pages ───────────────────────────────────────────────
const DashboardPage = lazy(() => import("@/presentation/features/dashboard/pages/DashboardPage"));
const FileListPage = lazy(() => import("@/presentation/features/files/pages/FileListPage/FileListPage"));
const TrashPage = lazy(() => import("@/presentation/features/files/pages/TrashPage/TrashPage"));
const DocEditorPage = lazy(() => import("@/presentation/features/docs/pages/DocEditorPage"));
const DocSyncMergePage = lazy(() => import("@/presentation/features/docs/pages/DocSyncMergePage/DocSyncMergePage"));
const CanvasEditorPage = lazy(() => import("@/presentation/features/canvas/pages/CanvasEditorPage"));
const SettingsPage = lazy(() => import("@/presentation/features/settings/pages/SettingsPage/SettingsPage"));
const SearchOverlayPage = lazy(() => import("@/presentation/features/search/pages/SearchOverlayPage"));
const TranslatePage = lazy(() => import("@/presentation/features/translate/pages/TranslatePage"));
const AgentPanelPage = lazy(() => import("@/presentation/features/agent/pages/AgentPanelPage"));
const AgentPlanPage = lazy(() => import("@/presentation/features/agent/pages/AgentPlanPage"));
const WorkflowPanelPage = lazy(() => import("@/presentation/features/agent/pages/WorkflowPanelPage"));
const SeriesDetailPanel = lazy(() =>
  import("@/presentation/features/series/pages/SeriesDetailPanel").then((m) => ({ default: m.SeriesDetailPanel }))
);

function PanelSuspense({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<div className="gl-panel-loading">Loading…</div>}>
      {children}
    </Suspense>
  );
}

// ── Component map: panel type → renderer ─────────────────────────────────
export const componentMap: ComponentMap = {
  [PANEL_TYPES.DASHBOARD]: () => <PanelSuspense><DashboardPage panelMode /></PanelSuspense>,
  [PANEL_TYPES.FILES_LIST]: () => <PanelSuspense><FileListPage panelMode /></PanelSuspense>,
  [PANEL_TYPES.TRASH]: () => <PanelSuspense><TrashPage panelMode /></PanelSuspense>,
  [PANEL_TYPES.DOCS_LIST]: () => <PanelSuspense><FileListPage panelMode /></PanelSuspense>,
  [PANEL_TYPES.DOC_EDITOR]: (state) => <PanelSuspense><DocEditorPage panelMode docIdProp={state.id as number | undefined} /></PanelSuspense>,
  [PANEL_TYPES.DOC_SYNC_MERGE]: (state) => <PanelSuspense><DocSyncMergePage panelMode docIdProp={state.id as number | undefined} /></PanelSuspense>,
  [PANEL_TYPES.CANVAS_LIST]: () => <PanelSuspense><FileListPage panelMode /></PanelSuspense>,
  [PANEL_TYPES.CANVAS_EDITOR]: (state) => <PanelSuspense><CanvasEditorPage panelMode canvasIdProp={state.id as number | undefined} /></PanelSuspense>,
  [PANEL_TYPES.SETTINGS]: (state) => <PanelSuspense><SettingsPage panelMode initialSection={state.section as string | undefined} /></PanelSuspense>,
  [PANEL_TYPES.SEARCH]: () => <PanelSuspense><SearchOverlayPage panelMode /></PanelSuspense>,
  [PANEL_TYPES.TRANSLATE]: () => <PanelSuspense><TranslatePage panelMode /></PanelSuspense>,
  [PANEL_TYPES.AGENT]: () => (
    <PanelSuspense>
      <AgentPanelPage
        panelMode
        presentationMode="tab"
        onDockRight={() => useAgentStore.getState().setDockOpen(true)}
      />
    </PanelSuspense>
  ),
  [PANEL_TYPES.AGENT_PLAN]: (state) => (
    <PanelSuspense>
      <AgentPlanPage
        panelMode
        planIdProp={state.id as string | undefined}
        initialEditOpen={Boolean(state.openEdit)}
      />
    </PanelSuspense>
  ),
  [PANEL_TYPES.WORKFLOW]: () => (
    <PanelSuspense>
      <WorkflowPanelPage panelMode />
    </PanelSuspense>
  ),
  [PANEL_TYPES.SERIES_DETAIL]: (state) => <PanelSuspense><SeriesDetailPanel panelMode seriesIdProp={state.id as number | undefined} /></PanelSuspense>,
};

// ── Walk GL content tree to find ComponentItems ───────────────────────────
export function walkComponents(item: ContentItem, cb: (comp: ComponentItem) => void) {
  if (item.isComponent) {
    cb(item as ComponentItem);
    return;
  }
  item.contentItems.forEach((child) => walkComponents(child, cb));
}

// ── Hook: creates the openPanel callback bound to the GL instance ─────────
export function useOpenPanel(layout: GoldenLayout | null) {
  return useCallback(
    (type: PanelType, state: PanelState = {}, options: OpenPanelOptions = {}) => {
      if (!layout) return;
      const title = options.title ?? PANEL_TITLES[type];

      if (options.singleton !== false && layout.rootItem) {
        const existingId = state.id;
        let found: ComponentItem | null = null;
        walkComponents(layout.rootItem, (comp) => {
          if (found) return;
          const sameType = (comp.componentType as string) === type;
          const cs = comp.toConfig().componentState as Record<string, unknown> | undefined;
          const requiresId =
            type === PANEL_TYPES.DOC_EDITOR ||
            type === PANEL_TYPES.DOC_SYNC_MERGE ||
            type === PANEL_TYPES.CANVAS_EDITOR ||
            type === PANEL_TYPES.SERIES_DETAIL ||
            type === PANEL_TYPES.AGENT_PLAN;
          const sameId =
            existingId == null
              ? !requiresId
              : cs?.id === existingId || (cs?.id != null && String(cs.id) === String(existingId));
          if (sameType && sameId) found = comp;
        });
        if (found) { layout.focusComponent(found); return; }
      }

      const selectors: LayoutManager.LocationSelector[] = [
        { typeId: 1 as LayoutManager.LocationSelector.TypeId },
        { typeId: 2 as LayoutManager.LocationSelector.TypeId },
        { typeId: 6 as LayoutManager.LocationSelector.TypeId },
        { typeId: 7 as LayoutManager.LocationSelector.TypeId },
      ];

      let created: ComponentItem | undefined;
      try {
        created = layout.newComponentAtLocation(
          type,
          state as Record<string, unknown>,
          title,
          selectors
        );
      } catch {
        created = layout.newComponent(type, state as Record<string, unknown>, title);
      }
      if (created) {
        try {
          layout.focusComponent(created);
        } catch {
          // ignore focus error
        }
      }
    },
    [layout]
  );
}

export function useUpdatePanelTitle(layout: GoldenLayout | null) {
  return useCallback(
    (type: PanelType, stateMatch: PanelState, newTitle: string) => {
      if (!layout || !layout.rootItem) return;
      const targetId = stateMatch.id;
      let changed = false;
      walkComponents(layout.rootItem, (comp) => {
        const sameType = (comp.componentType as string) === type;
        if (!sameType) return;
        const cs = comp.toConfig().componentState as Record<string, unknown> | undefined;
        const sameId =
          targetId == null ||
          cs?.id === targetId ||
          (cs?.id != null && String(cs.id) === String(targetId));
        if (!sameId) return;

        const resolvedTitle = newTitle || PANEL_TITLES[type] || "Untitled";
        if (comp.title !== resolvedTitle) {
          comp.setTitle(resolvedTitle);
          changed = true;
        }
        const tab = (comp.container as unknown as { tab?: { element: HTMLElement; titleElement: HTMLElement } })?.tab;
        if (tab?.titleElement && tab?.element) {
          ensureTabIconAndTooltip(tab, type, resolvedTitle);
        }
      });

      if (changed) {
        try {
          localStorage.setItem("tomo-gl-layout", JSON.stringify(layout.saveLayout()));
        } catch {
          /* ignore storage errors */
        }
      }
    },
    [layout]
  );
}

export function GoldenLayoutHostDiv({ hostRef, portals }: { hostRef: RefObject<HTMLDivElement | null>; portals: ReactPortal[] }) {
  return (
    <>
      <div
        ref={hostRef}
        className="gl-host"
        style={{ position: "relative", width: "100%", height: "100%", overflow: "hidden" }}
      />
      {portals}
    </>
  );
}
