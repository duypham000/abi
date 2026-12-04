/**
 * WorkspaceStatusBar — VS Code-style status bar (24 px strip at the bottom).
 * Shows: panel count · saving state indicator · background preload progress · panel toggle button.
 */
import { useEffect, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import {
  PanelBottomIcon,
  SaveIcon,
  GitBranch,
  Loader2,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import {
  togglePanel,
  toggleActiveSidebar,
  selectPreloadProgress,
  selectActivityProgress,
  clearActivity,
} from "@/presentation/store/appSlice";
import type { RootState, AppDispatch } from "@/presentation/store";
import { useGoldenLayout } from "../golden/GoldenLayoutContext";
import { walkComponents } from "../golden/GoldenLayoutHost";
import { useGetGithubUserQuery, useGetGitDiffQuery } from "@/infrastructure/api/githubApi";
import "./WorkspaceStatusBar.scss";

export function WorkspaceStatusBar() {
  const dispatch = useDispatch<AppDispatch>();
  const panelOpen = useSelector((s: RootState) => s.app.panelOpen);
  const activeSidebar = useSelector((s: RootState) => s.app.activeSidebar);
  const preload = useSelector(selectPreloadProgress);
  const activity = useSelector(selectActivityProgress);
  const { layout } = useGoldenLayout();
  const [showDoneBadge, setShowDoneBadge] = useState(false);

  const { data: user } = useGetGithubUserQuery();
  const activeRepoOwner = user?.activeRepoOwner || user?.active_repo_owner || "";
  const activeRepoName = user?.activeRepoName || user?.active_repo_name || "";
  const activeRepoBranch = user?.activeRepoBranch || user?.active_repo_branch || "main";
  const hasGit = user?.connected && !!activeRepoName;
  const { data: diffData } = useGetGitDiffQuery(undefined, { skip: !hasGit });

  useEffect(() => {
    if (!preload.active && preload.lastCompletedAt) {
      setShowDoneBadge(true);
      const timer = window.setTimeout(() => setShowDoneBadge(false), 3000);
      return () => window.clearTimeout(timer);
    }
    if (preload.active) {
      setShowDoneBadge(false);
    }
    return undefined;
  }, [preload.active, preload.lastCompletedAt]);

  useEffect(() => {
    if (!activity.active && (activity.status === "done" || activity.status === "error")) {
      const delay = activity.status === "error" ? 4500 : 3000;
      const timer = window.setTimeout(() => dispatch(clearActivity()), delay);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [activity.active, activity.status, activity.lastCompletedAt, dispatch]);

  let panelCount = 0;
  if (layout?.rootItem) {
    walkComponents(layout.rootItem, () => { panelCount++; });
  }

  const hasSaved = Boolean(localStorage.getItem("tomo-gl-layout"));
  const preloadPct =
    preload.total > 0
      ? Math.min(100, Math.round((preload.completed / preload.total) * 100))
      : 0;

  return (
    <div className="workspace-statusbar" role="status" aria-label="Status bar">
      {/* Left: Git branch + panel count + save state */}
      <div className="wsb-left">
        {hasGit && (
          <button
            className={`wsb-btn${activeSidebar === "git" ? " is-active" : ""}`}
            title={`Git Repository: ${activeRepoOwner}/${activeRepoName} (${activeRepoBranch}) — click to toggle Source Control`}
            onClick={() => dispatch(toggleActiveSidebar("git"))}
          >
            <GitBranch size={11} />
            <span>{activeRepoBranch}</span>
            {diffData && (((diffData.aheadCommits || diffData.ahead_commits) ?? 0) > 0 || ((diffData.behindCommits || diffData.behind_commits) ?? 0) > 0) && (
              <span style={{ fontSize: "10px", opacity: 0.85 }}>
                ↑{(diffData.aheadCommits || diffData.ahead_commits) ?? 0} ↓{(diffData.behindCommits || diffData.behind_commits) ?? 0}
              </span>
            )}
            {diffData && (diffData.files?.length ?? 0) > 0 && (
              <span style={{ fontSize: "10px", fontWeight: 700, color: "#fef08a" }}>
                *{diffData.files?.length}
              </span>
            )}
          </button>
        )}

        <span className="wsb-item" title="Open panels">
          {panelCount} {panelCount === 1 ? "panel" : "panels"}
        </span>
        {hasSaved && (
          <span className="wsb-item wsb-item--muted" title="Layout saved to localStorage">
            <SaveIcon size={10} />
            Layout saved
          </span>
        )}
      </div>

      {/* Right: active operation progress + background preload progress + panel toggle */}
      <div className="wsb-right">
        {activity.active && (
          <span className="wsb-preload wsb-activity" title={activity.label}>
            <Loader2 size={11} className="wsb-spin" />
            <span className="wsb-preload__label">
              {activity.label}
              {activity.total > 0 ? ` (${activity.completed}/${activity.total})` : ""}
            </span>
            <span className="wsb-preload__bar" aria-hidden="true">
              {activity.total > 0 ? (
                <span
                  className="wsb-preload__fill"
                  style={{
                    width: `${Math.min(100, Math.round((activity.completed / activity.total) * 100))}%`,
                  }}
                />
              ) : (
                <span className="wsb-preload__fill wsb-preload__fill--indeterminate" />
              )}
            </span>
          </span>
        )}

        {!activity.active && activity.status === "done" && activity.label && (
          <span className="wsb-item wsb-preload--done" title={activity.label}>
            <CheckCircle2 size={11} />
            {activity.label}
          </span>
        )}

        {!activity.active && activity.status === "error" && activity.label && (
          <span className="wsb-item wsb-activity--error" title={activity.label}>
            <AlertCircle size={11} />
            {activity.label}
          </span>
        )}

        {preload.active && (
          <span
            className="wsb-preload"
            title={`Đang nạp ngầm tài nguyên vào SQLite cache (${preload.completed}/${preload.total})`}
          >
            <Loader2 size={11} className="wsb-spin" />
            <span className="wsb-preload__label">
              Đang nạp: {preload.currentLabel} ({preload.completed}/{preload.total})
            </span>
            <span className="wsb-preload__bar" aria-hidden="true">
              <span
                className="wsb-preload__fill"
                style={{ width: `${preloadPct}%` }}
              />
            </span>
          </span>
        )}

        {!preload.active && showDoneBadge && (
          <span
            className="wsb-item wsb-preload--done"
            title="Tài nguyên đã được đồng bộ và lưu vào SQLite cache"
          >
            <CheckCircle2 size={11} />
            Đã nạp tài nguyên
          </span>
        )}

        <button
          className={`wsb-btn${panelOpen ? " is-active" : ""}`}
          title="Toggle bottom panel"
          onClick={() => dispatch(togglePanel())}
        >
          <PanelBottomIcon size={12} />
          Panel
        </button>
      </div>
    </div>
  );
}
