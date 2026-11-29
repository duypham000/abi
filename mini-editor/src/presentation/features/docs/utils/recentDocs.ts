/**
 * Recently-opened docs, persisted to localStorage.
 * Shared by DocsPanel (sidebar) and the global Command Palette quick-open.
 */
export const RECENT_KEY = "tomo:recent-docs";
export const RECENT_DOCS_CHANGED_EVENT = "tomo:recent-docs-changed";
export const MAX_RECENT = 5;

export interface RecentEntry {
  id: number;
  title: string;
}

function notifyRecentChanged() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(RECENT_DOCS_CHANGED_EVENT));
  }
}

export function getRecent(): RecentEntry[] {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
  } catch {
    return [];
  }
}

export function addRecent(entry: RecentEntry) {
  const prev = getRecent().filter((r) => r.id !== entry.id);
  localStorage.setItem(RECENT_KEY, JSON.stringify([entry, ...prev].slice(0, MAX_RECENT)));
  notifyRecentChanged();
}

export function updateRecentTitle(id: number, title: string) {
  const list = getRecent();
  const resolvedTitle = title || "Untitled";
  const idx = list.findIndex((r) => r.id === id);
  if (idx === -1) {
    localStorage.setItem(
      RECENT_KEY,
      JSON.stringify([{ id, title: resolvedTitle }, ...list].slice(0, MAX_RECENT))
    );
  } else {
    if (list[idx].title === resolvedTitle) return;
    list[idx] = { ...list[idx], title: resolvedTitle };
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  }
  notifyRecentChanged();
}

export function removeRecent(id: number) {
  const prev = getRecent();
  const next = prev.filter((r) => r.id !== id);
  if (next.length === prev.length) return;
  localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  notifyRecentChanged();
}
