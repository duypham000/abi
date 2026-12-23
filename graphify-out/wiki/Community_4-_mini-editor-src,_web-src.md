# Community 4: mini-editor/src, web/src

> 166 nodes · cohesion 0.03

## Key Concepts

- **presentation/features/docs/pages/DocEditorPage/DocEditorPage.tsx** (109 connections) — `mini-editor/src/presentation/features/docs/pages/DocEditorPage/DocEditorPage.tsx`
- **FileListPage.tsx** (92 connections) — `mini-editor/src/presentation/features/files/pages/FileListPage/FileListPage.tsx`
- **ref_antd** (70 connections)
- **TrashPage.tsx** (56 connections) — `mini-editor/src/presentation/features/files/pages/TrashPage/TrashPage.tsx`
- **presentation/features/docs/pages/DocsPage/DocsPage.tsx** (46 connections) — `mini-editor/src/presentation/features/docs/pages/DocsPage/DocsPage.tsx`
- **mini-editor/src/core/interfaces/docs.ts** (43 connections) — `mini-editor/src/core/interfaces/docs.ts`
- **DocPopupPage.tsx** (42 connections) — `mini-editor/src/presentation/features/docs/pages/DocPopupPage/DocPopupPage.tsx`
- **DocDto** (34 connections) — `mini-editor/src/core/interfaces/docs.ts`
- **presentation/features/canvas/pages/CanvasListPage/CanvasListPage.tsx** (32 connections) — `mini-editor/src/presentation/features/canvas/pages/CanvasListPage/CanvasListPage.tsx`
- **ref_ant_design_icons** (29 connections)
- **DocPopupPage()** (28 connections) — `mini-editor/src/presentation/features/docs/pages/DocPopupPage/DocPopupPage.tsx`
- **FileListPage()** (28 connections) — `mini-editor/src/presentation/features/files/pages/FileListPage/FileListPage.tsx`
- **DeleteScope** (25 connections) — `mini-editor/src/infrastructure/api/docsApi.ts`
- **presentation/features/docs/pages/DocEditorPage/components/DocEditorToolbar/DocEditorToolbar.tsx** (25 connections) — `mini-editor/src/presentation/features/docs/pages/DocEditorPage/components/DocEditorToolbar/DocEditorToolbar.tsx`
- **files/types.ts** (22 connections) — `mini-editor/src/presentation/features/files/types.ts`
- **Sidebar()** (21 connections) — `mini-editor/src/presentation/features/dashboard/components/Sidebar/Sidebar.tsx`
- **parseDocMetadata()** (20 connections) — `mini-editor/src/core/interfaces/docs.ts`
- **presentation/features/docs/pages/DocEditorPage/components/DocRightPanel/DocRightPanel.tsx** (19 connections) — `mini-editor/src/presentation/features/docs/pages/DocEditorPage/components/DocRightPanel/DocRightPanel.tsx`
- **useTrashCleanup.ts** (17 connections) — `mini-editor/src/presentation/features/files/hooks/useTrashCleanup.ts`
- **confirmDeleteWithScope()** (15 connections) — `mini-editor/src/presentation/components/ui/ConfirmDeleteModal/confirmDeleteModal.tsx`
- **TrashPage()** (15 connections) — `mini-editor/src/presentation/features/files/pages/TrashPage/TrashPage.tsx`
- **presentation/features/docs/importers/markdownZipImporter.ts** (14 connections) — `mini-editor/src/presentation/features/docs/importers/markdownZipImporter.ts`
- **presentation/features/docs/importers/notionZipImporter.ts** (14 connections) — `mini-editor/src/presentation/features/docs/importers/notionZipImporter.ts`
- **presentation/features/docs/pages/DocEditorPage/components/ImportModal/ImportModal.tsx** (14 connections) — `mini-editor/src/presentation/features/docs/pages/DocEditorPage/components/ImportModal/ImportModal.tsx`
- **ImportModal()** (14 connections) — `mini-editor/src/presentation/features/docs/pages/DocEditorPage/components/ImportModal/ImportModal.tsx`
- *... and 141 more nodes in this community*

## Relationships

- [Community 39: mini-editor/src](Community_39-_mini-editor-src.md) (48 shared connections)
- [Community 24: mini-editor/src](Community_24-_mini-editor-src.md) (43 shared connections)
- [Community 6: mini-editor/src](Community_6-_mini-editor-src.md) (40 shared connections)
- [Community 16: mini-editor/src](Community_16-_mini-editor-src.md) (39 shared connections)
- [Community 20: mini-editor/src](Community_20-_mini-editor-src.md) (38 shared connections)
- [Community 54: mini-editor/src](Community_54-_mini-editor-src.md) (34 shared connections)
- [Community 23: mini-editor/src](Community_23-_mini-editor-src.md) (29 shared connections)
- [Community 18: mini-editor/src, @tauri-apps/api](Community_18-_mini-editor-src,_@tauri-apps-api.md) (28 shared connections)
- [Community 67: mini-editor/src](Community_67-_mini-editor-src.md) (25 shared connections)
- [Community 27: mini-editor/src](Community_27-_mini-editor-src.md) (24 shared connections)
- [Community 40: mini-editor/src](Community_40-_mini-editor-src.md) (19 shared connections)
- [Community 89: mini-editor/src](Community_89-_mini-editor-src.md) (17 shared connections)

## Source Files

- `fflate`
- `mini-editor/src/core/interfaces/docs.ts`
- `mini-editor/src/infrastructure/agent/workspace/miniEditorWorkspaceBridge.ts`
- `mini-editor/src/infrastructure/api/docsApi.ts`
- `mini-editor/src/infrastructure/tauri/folderService.ts`
- `mini-editor/src/presentation/components/AppBar/index.ts`
- `mini-editor/src/presentation/components/BlockNote/useBlockNoteEditor.ts`
- `mini-editor/src/presentation/components/ui/ConfirmDeleteModal/confirmDeleteModal.tsx`
- `mini-editor/src/presentation/features/canvas/components/CanvasList/CanvasList.tsx`
- `mini-editor/src/presentation/features/canvas/hooks/useCanvas.ts`
- `mini-editor/src/presentation/features/canvas/hooks/useCanvasEditor.ts`
- `mini-editor/src/presentation/features/canvas/pages/CanvasEditorPage/components/EmbeddedDocFrame.tsx`
- `mini-editor/src/presentation/features/canvas/pages/CanvasListPage/CanvasListPage.tsx`
- `mini-editor/src/presentation/features/canvas/pages/CanvasListPage/index.ts`
- `mini-editor/src/presentation/features/dashboard/components/Sidebar/Sidebar.tsx`
- `mini-editor/src/presentation/features/dashboard/components/Sidebar/index.ts`
- `mini-editor/src/presentation/features/dashboard/pages/DashboardPage/DashboardPage.tsx`
- `mini-editor/src/presentation/features/docs/components/DocCard/DocCard.tsx`
- `mini-editor/src/presentation/features/docs/hooks/useDocEditor.ts`
- `mini-editor/src/presentation/features/docs/hooks/useDocs.ts`

## Audit Trail

- EXTRACTED: 962 (100%)
- INFERRED: 3 (0%)
- AMBIGUOUS: 0 (0%)

---

*Part of the graphify knowledge wiki. See [index](index.md) to navigate.*