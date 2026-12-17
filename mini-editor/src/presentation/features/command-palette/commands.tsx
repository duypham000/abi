import type { ReactNode } from "react";
import {
  LayoutDashboardIcon,
  FileTextIcon,
  FrameIcon,
  SettingsIcon,
  SearchIcon,
  Languages,
  MicIcon,
  FilePlusIcon,
  RotateCcwIcon,
  SquareSplitHorizontalIcon,
  SquareSplitVerticalIcon,
  PanelLeftIcon,
  PanelBottomIcon,
  SlidersHorizontalIcon,
  UserIcon,
  KeyboardIcon,
  InfoIcon,
  SparklesIcon,
  MessageSquarePlusIcon,
  WorkflowIcon,
} from "lucide-react";
import type { AppDispatch } from "@/presentation/store";
import { toggleSidebar, togglePanel } from "@/presentation/store/appSlice";
import { useAgentStore } from "@/presentation/features/agent/store/agentStore";
import {
  PANEL_TYPES,
  PANEL_TITLES,
  type PanelType,
  type PanelState,
} from "@/presentation/layout/golden/panelRegistry";
import type { OpenPanelOptions } from "@/presentation/layout/golden/GoldenLayoutContext";

export interface CommandContext {
  openPanel: (type: PanelType, state?: PanelState, options?: OpenPanelOptions) => void;
  resetLayout: () => void;
  splitPanel: (direction: "row" | "column") => void;
  dispatch: AppDispatch;
}

export interface Command {
  id: string;
  title: string;
  category: string;
  keywords?: string;
  icon?: ReactNode;
  run: (ctx: CommandContext) => void | Promise<void>;
}

const ICON = 16;

const FEATURE_PANELS: { type: PanelType; icon: ReactNode }[] = [
  { type: PANEL_TYPES.DASHBOARD,   icon: <LayoutDashboardIcon size={ICON} /> },
  { type: PANEL_TYPES.DOCS_LIST,   icon: <FileTextIcon size={ICON} /> },
  { type: PANEL_TYPES.CANVAS_LIST, icon: <FrameIcon size={ICON} /> },
  { type: PANEL_TYPES.AGENT,       icon: <SparklesIcon size={ICON} /> },
  { type: PANEL_TYPES.WORKFLOW,    icon: <WorkflowIcon size={ICON} /> },
  { type: PANEL_TYPES.TRANSLATE,   icon: <Languages size={ICON} /> },
  { type: PANEL_TYPES.STT,         icon: <MicIcon size={ICON} /> },
  { type: PANEL_TYPES.SEARCH,      icon: <SearchIcon size={ICON} /> },
  { type: PANEL_TYPES.SETTINGS,    icon: <SettingsIcon size={ICON} /> },
];

const SETTINGS_SECTIONS: { section: string; label: string; icon: ReactNode }[] = [
  { section: "general",  label: "General",  icon: <SlidersHorizontalIcon size={ICON} /> },
  { section: "account",  label: "Account",  icon: <UserIcon size={ICON} /> },
  { section: "shortcut", label: "Shortcut", icon: <KeyboardIcon size={ICON} /> },
  { section: "about",    label: "About",    icon: <InfoIcon size={ICON} /> },
];

async function createNewDoc(ctx: CommandContext) {
  try {
    const { docsApi } = await import("@/infrastructure/api/docsApi");
    const { addRecent } = await import("@/presentation/features/docs/utils/recentDocs");
    const doc = await ctx
      .dispatch(
        docsApi.endpoints.createDoc.initiate({
          title: "Untitled",
          content: null,
          metadata: null,
          lastSync: null,
          status: 0,
        })
      )
      .unwrap();
    if (doc?.id) {
      addRecent({ id: doc.id, title: doc.title || "Untitled" });
      ctx.openPanel(PANEL_TYPES.DOC_EDITOR, { id: doc.id }, { title: doc.title || "Untitled", singleton: true });
    }
  } catch (err) {
    console.error("[Command Palette New Doc] failed:", err);
  }
}

async function createNewCanvas(ctx: CommandContext) {
  try {
    const { store } = await import("@/presentation/store");
    const { canvasApi } = await import("@/infrastructure/api/canvasApi");
    const { EMPTY_SCENE } = await import("@/presentation/features/canvas/hooks/useCanvasEditor");
    const canvas = await store
      .dispatch(
        canvasApi.endpoints.createCanvas.initiate({
          title: "Untitled Canvas",
          scene: JSON.stringify(EMPTY_SCENE),
          metadata: null,
          lastSync: null,
          status: 1,
        })
      )
      .unwrap();
    ctx.openPanel(
      PANEL_TYPES.CANVAS_EDITOR,
      { id: canvas.id },
      { title: canvas.title || "Untitled Canvas", singleton: true }
    );
  } catch (err) {
    console.error("[Command Palette New Canvas] failed:", err);
  }
}

export const COMMANDS: Command[] = [
  ...FEATURE_PANELS.map(({ type, icon }) => ({
    id: `open:${type}`,
    title: `Open ${PANEL_TITLES[type]}`,
    category: "Go to",
    keywords: type,
    icon,
    run: (ctx: CommandContext) => ctx.openPanel(type, {}, { singleton: true }),
  })),

  {
    id: "doc:new",
    title: "New Doc",
    category: "Create",
    keywords: "create document add",
    icon: <FilePlusIcon size={ICON} />,
    run: createNewDoc,
  },
  {
    id: "canvas:new",
    title: "New Canvas",
    category: "Create",
    keywords: "create canvas whiteboard draw add",
    icon: <FrameIcon size={ICON} />,
    run: createNewCanvas,
  },

  ...SETTINGS_SECTIONS.map(({ section, label, icon }) => ({
    id: `settings:${section}`,
    title: `Settings: ${label}`,
    category: "Settings",
    keywords: `preferences ${section}`,
    icon,
    run: (ctx: CommandContext) =>
      ctx.openPanel(PANEL_TYPES.SETTINGS, { section }, { singleton: true }),
  })),

  {
    id: "layout:reset",
    title: "Reset Layout",
    category: "Layout",
    keywords: "default restore panels",
    icon: <RotateCcwIcon size={ICON} />,
    run: (ctx) => ctx.resetLayout(),
  },
  {
    id: "layout:split-right",
    title: "Split Right",
    category: "Layout",
    keywords: "row horizontal",
    icon: <SquareSplitHorizontalIcon size={ICON} />,
    run: (ctx) => ctx.splitPanel("row"),
  },
  {
    id: "layout:split-down",
    title: "Split Down",
    category: "Layout",
    keywords: "column vertical",
    icon: <SquareSplitVerticalIcon size={ICON} />,
    run: (ctx) => ctx.splitPanel("column"),
  },
  {
    id: "layout:toggle-sidebar",
    title: "Toggle Sidebar",
    category: "View",
    keywords: "show hide left",
    icon: <PanelLeftIcon size={ICON} />,
    run: (ctx) => ctx.dispatch(toggleSidebar()),
  },
  {
    id: "layout:toggle-panel",
    title: "Toggle Bottom Panel",
    category: "View",
    keywords: "show hide bottom terminal",
    icon: <PanelBottomIcon size={ICON} />,
    run: (ctx) => ctx.dispatch(togglePanel()),
  },
  {
    id: "agent:toggle-dock",
    title: "Toggle AI Agent Dock",
    category: "Agent",
    keywords: "ai assistant chat copilot dock",
    icon: <SparklesIcon size={ICON} />,
    run: () => useAgentStore.getState().toggleDock(),
  },
  {
    id: "agent:new-session",
    title: "New AI Agent Chat",
    category: "Agent",
    keywords: "ai new session chat prompt",
    icon: <MessageSquarePlusIcon size={ICON} />,
    run: () => {
      const store = useAgentStore.getState();
      store.createSession();
      store.setDockOpen(true);
      store.setActiveViewTab("chat");
    },
  },
];
