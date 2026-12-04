export const PANEL_TYPES = {
  DASHBOARD: "dashboard",
  FILES_LIST: "files-list",
  TRASH: "trash",
  DOCS_LIST: "docs-list",
  DOC_EDITOR: "doc-editor",
  DOC_SYNC_MERGE: "doc-sync-merge",
  CANVAS_LIST: "canvas-list",
  CANVAS_EDITOR: "canvas-editor",
  SERIES_DETAIL: "series-detail",
  SETTINGS: "settings",
  SEARCH: "search",
  TRANSLATE: "translate",
  AGENT: "agent",
  AGENT_PLAN: "agent-plan",
  WORKFLOW: "workflow",
} as const;

export type PanelType = (typeof PANEL_TYPES)[keyof typeof PANEL_TYPES];

export interface PanelState {
  [key: string]: unknown;
}

export const PANEL_TITLES: Record<PanelType, string> = {
  dashboard: "Dashboard",
  "files-list": "Files",
  trash: "Trash",
  "docs-list": "Files",
  "doc-editor": "Document",
  "doc-sync-merge": "Sync Merge",
  "canvas-list": "Files",
  "canvas-editor": "Canvas",
  "series-detail": "Series",
  settings: "Settings",
  search: "Search",
  translate: "Translate",
  agent: "Agent",
  "agent-plan": "Plan",
  workflow: "Workflow",
};
