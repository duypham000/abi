import { lazy, Suspense } from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import "katex/dist/katex.min.css";
import { ProtectedRoute } from "@/presentation/components/ProtectedRoute";
import { Loading } from "@/presentation/components/ui/Loading/Loading";
import { isMobile } from "@/infrastructure/platform";
import { useConnectivityManager } from "@/presentation/hooks/useConnectivityManager";

// Lazy-load top-level shells and standalone route pages so lightweight popups
// (`search-overlay`, `doc-popup-*`, `panel-popup-*`) and initial `main` boot
// do not eagerly parse unrelated feature bundles (BlockNote, Settings, AgyAccounts, etc.).
const WorkspaceShell = lazy(() =>
  import("@/presentation/layout/WorkspaceShell").then((m) => ({ default: m.WorkspaceShell }))
);
const MobileShell = lazy(() =>
  import("@/presentation/layout/MobileShell").then((m) => ({ default: m.MobileShell }))
);
const DocEditorPage = lazy(() => import("@/presentation/features/docs/pages/DocEditorPage"));
const DocPopupPage = lazy(() => import("@/presentation/features/docs/pages/DocPopupPage"));
const DocDraftPopupPage = lazy(
  () => import("@/presentation/features/docs/pages/DocPopupPage/DocDraftPopupPage")
);
const SearchOverlayPage = lazy(() => import("@/presentation/features/search/pages/SearchOverlayPage"));
const FileListPage = lazy(() => import("@/presentation/features/files/pages/FileListPage/FileListPage"));
const TrashPage = lazy(() => import("@/presentation/features/files/pages/TrashPage/TrashPage"));
const PanelPopupPage = lazy(() => import("@/presentation/features/panels/pages/PanelPopupPage/PanelPopupPage"));
const SettingsPage = lazy(() => import("@/presentation/features/settings/pages/SettingsPage/SettingsPage"));
const GeneralSection = lazy(() => import("@/presentation/features/settings/sections/GeneralSection"));
const AccountSection = lazy(() => import("@/presentation/features/settings/sections/AccountSection"));
const ShortcutSection = lazy(() => import("@/presentation/features/settings/sections/ShortcutSection"));
const AboutSection = lazy(() => import("@/presentation/features/settings/sections/AboutSection"));
const SearchSection = lazy(() => import("@/presentation/features/settings/sections/SearchSection"));
const GithubSection = lazy(() => import("@/presentation/features/settings/sections/GithubSection"));
const AgyAccountsSection = lazy(() => import("@/presentation/features/settings/sections/AgyAccountsSection"));
const ApiKeysSection = lazy(() => import("@/presentation/features/settings/sections/ApiKeysSection"));

function App() {
  useConnectivityManager();
  const mobile = isMobile();

  return (
    <BrowserRouter>
      <Suspense fallback={<Loading variant="fullscreen" />}>
        <Routes>
          <Route element={<ProtectedRoute />}>
            <Route path="/files" element={<FileListPage />} />
            <Route path="/trash" element={<TrashPage />} />
            <Route path="/docs" element={<FileListPage />} />
            <Route path="/canvas" element={<FileListPage />} />
            <Route path="/search" element={<SearchOverlayPage />} />
            <Route path="/docs/draft/:localId" element={<DocDraftPopupPage />} />
            <Route path="/docs/:id" element={<DocEditorPage />} />
            <Route path="/doc-popup/draft/:localId" element={<DocDraftPopupPage />} />
            <Route path="/doc-popup/:id" element={<DocPopupPage />} />
            <Route path="/panel-popup/:panelType" element={<PanelPopupPage />} />
            <Route path="/settings" element={<SettingsPage />}>
              <Route index element={<Navigate to="/settings/general" replace />} />
              <Route path="general" element={<GeneralSection />} />
              <Route path="account" element={<AccountSection />} />
              <Route path="agy-accounts" element={<AgyAccountsSection />} />
              <Route path="api-keys" element={<ApiKeysSection />} />
              <Route path="github" element={<GithubSection />} />
              <Route path="shortcut" element={<ShortcutSection />} />
              <Route path="search" element={<SearchSection />} />
              <Route path="about" element={<AboutSection />} />
            </Route>
            <Route path="/*" element={mobile ? <MobileShell /> : <WorkspaceShell />} />
          </Route>
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}

export default App;
