import { isMainWindow, isWindowActive } from "@/infrastructure/tauri/windowLifecycle";
import { useAgentStore } from "./store/agentStore";

let agentPanelPromise: Promise<unknown> | null = null;
let workflowPanelPromise: Promise<unknown> | null = null;
let inspectorDrawerPromise: Promise<unknown> | null = null;
let agentPlanPagePromise: Promise<unknown> | null = null;

/**
 * Idempotently preloads the Agent chat panel chunk (`AgentPanelPage`).
 */
export function preloadAgentPanel(): Promise<unknown> {
  if (!agentPanelPromise) {
    agentPanelPromise = import("./pages/AgentPanelPage").catch((err) => {
      agentPanelPromise = null;
      return Promise.reject(err);
    });
  }
  return agentPanelPromise.catch(() => undefined);
}

/**
 * Idempotently preloads the standalone Workflow tab chunk (`WorkflowPanelPage`
 * + `@xyflow/react`). Only triggered on explicit Workflow intent (hover/focus/open).
 */
export function preloadWorkflowPanel(): Promise<unknown> {
  if (!workflowPanelPromise) {
    workflowPanelPromise = import("./pages/WorkflowPanelPage").catch((err) => {
      workflowPanelPromise = null;
      return Promise.reject(err);
    });
  }
  return workflowPanelPromise.catch(() => undefined);
}

/**
 * Idempotently preloads the Agent Inspector drawer chunk (`AgentInspectorDrawer`).
 */
export function preloadAgentInspector(): Promise<unknown> {
  if (!inspectorDrawerPromise) {
    inspectorDrawerPromise = import("./components/AgentInspectorDrawer").catch((err) => {
      inspectorDrawerPromise = null;
      return Promise.reject(err);
    });
  }
  return inspectorDrawerPromise.catch(() => undefined);
}

/**
 * Idempotently preloads the Agent Plan / Walkthrough review page (`AgentPlanPage`).
 */
export function preloadAgentPlanPage(): Promise<unknown> {
  if (!agentPlanPagePromise) {
    agentPlanPagePromise = import("./pages/AgentPlanPage").catch((err) => {
      agentPlanPagePromise = null;
      return Promise.reject(err);
    });
  }
  return agentPlanPagePromise.catch(() => undefined);
}

/**
 * Backwards-compatible alias that now only warms the active secondary tab
 * (`AgentInspectorDrawer`; dead `AgentArtifactPane` has been removed).
 */
export function preloadAgentSecondaryTabs(): Promise<unknown> {
  return preloadAgentInspector();
}

export type AgentWarmTarget = "panel" | "workflow" | "inspector" | "plan";

/**
 * Intent-driven Agent warmer: loads only the requested UI chunk, hydrates
 * `agentStore` from SQLite if needed, and runs TTL-gated SWR metadata refresh
 * (0 network calls if cache is still fresh).
 */
export function warmAgentIntent(target: AgentWarmTarget): Promise<unknown> {
  const tasks: Promise<unknown>[] = [];

  if (target === "panel") {
    tasks.push(preloadAgentPanel());
  } else if (target === "workflow") {
    tasks.push(preloadWorkflowPanel());
  } else if (target === "inspector") {
    tasks.push(preloadAgentInspector());
  } else if (target === "plan") {
    tasks.push(preloadAgentPlanPage());
  }

  tasks.push(
    useAgentStore
      .getState()
      .hydrate()
      .then(() => {
        if (target === "panel" || target === "inspector") {
          const store = useAgentStore.getState();
          if (!store.isRefreshingMeta) {
            return store.refreshBackendMeta({ force: false }).catch(() => false);
          }
        }
        return undefined;
      })
      .catch(() => undefined)
  );

  return Promise.allSettled(tasks);
}

interface IdleCapableWindow {
  requestIdleCallback?: (
    callback: () => void,
    options?: { timeout?: number }
  ) => number;
  cancelIdleCallback?: (handle: number) => void;
}

function runWhenIdle(
  callback: () => void,
  delayMs: number,
  idleTimeoutMs = 2000
): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }

  let delayTimer: number | null = null;
  let idleHandle: number | null = null;
  let fallbackTimer: number | null = null;
  const idleWin = window as unknown as IdleCapableWindow;

  delayTimer = window.setTimeout(() => {
    delayTimer = null;
    if (typeof idleWin.requestIdleCallback === "function") {
      idleHandle = idleWin.requestIdleCallback(
        () => {
          idleHandle = null;
          callback();
        },
        { timeout: idleTimeoutMs }
      );
    } else {
      fallbackTimer = window.setTimeout(() => {
        fallbackTimer = null;
        callback();
      }, 150);
    }
  }, delayMs);

  return () => {
    if (delayTimer !== null) {
      window.clearTimeout(delayTimer);
      delayTimer = null;
    }
    if (
      idleHandle !== null &&
      typeof idleWin.cancelIdleCallback === "function"
    ) {
      idleWin.cancelIdleCallback(idleHandle);
      idleHandle = null;
    }
    if (fallbackTimer !== null) {
      window.clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
  };
}

/**
 * Staggered background idle preloader for Agent chunks on the main window.
 * Warms `AgentPanelPage` → `AgentInspectorDrawer` → `WorkflowPanelPage`
 * sequentially when the browser is idle and the main window is visible,
 * so opening Agent feels instant without blocking first paint or firing in popups.
 */
export function scheduleBackgroundAgentPreload(): () => void {
  if (typeof window === "undefined" || !isMainWindow()) {
    return () => {};
  }

  let cancelled = false;
  let cancelStage: (() => void) | null = null;

  cancelStage = runWhenIdle(() => {
    if (cancelled || !isWindowActive()) return;
    void preloadAgentPanel().finally(() => {
      if (cancelled) return;
      cancelStage = runWhenIdle(() => {
        if (cancelled || !isWindowActive()) return;
        void preloadAgentInspector().finally(() => {
          if (cancelled) return;
          cancelStage = runWhenIdle(() => {
            if (cancelled || !isWindowActive()) return;
            void preloadWorkflowPanel();
          }, 1800);
        });
      }, 1500);
    });
  }, 1200);

  return () => {
    cancelled = true;
    cancelStage?.();
    cancelStage = null;
  };
}
