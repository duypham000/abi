import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { DocRemoteDiff } from "@/core/interfaces/docs";

export type DocPersistenceState = "unsaved" | "saving" | "saved-local" | "synced" | "error";

export interface DocSaveSnapshotState {
  docId: number;
  status: DocPersistenceState;
  isLocalDirty: boolean;
  isRemoteDirty: boolean;
  isSaving: boolean;
  lastSavedLocalAt: string | null;
  lastSyncedRemoteAt: string | null;
  errorMessage: string | null;
}

interface DocsState {
  currentDocId: number | null;
  isDirty: boolean;
  byId: Record<number, DocSaveSnapshotState>;
  syncConflicts: Record<number, DocRemoteDiff>;
}

const initialState: DocsState = {
  currentDocId: null,
  isDirty: false,
  byId: {},
  syncConflicts: {},
};

const docsSlice = createSlice({
  name: "docs",
  initialState,
  reducers: {
    setCurrentDocId(state, action: PayloadAction<number | null>) {
      state.currentDocId = action.payload;
      if (action.payload === null) {
        state.isDirty = false;
      } else {
        const entry = state.byId[action.payload];
        state.isDirty = entry ? entry.isLocalDirty || entry.isRemoteDirty : false;
      }
    },
    setDirty(state, action: PayloadAction<boolean>) {
      state.isDirty = action.payload;
    },
    setDocSaveState(state, action: PayloadAction<DocSaveSnapshotState>) {
      const next = action.payload;
      state.byId[next.docId] = next;
      if (state.currentDocId === next.docId) {
        state.isDirty = next.isLocalDirty || next.isRemoteDirty;
      }
    },
    clearDocSaveState(state, action: PayloadAction<number>) {
      delete state.byId[action.payload];
      if (state.currentDocId === action.payload) {
        state.isDirty = false;
      }
    },
    setDocSyncConflict(state, action: PayloadAction<DocRemoteDiff>) {
      state.syncConflicts[action.payload.docId] = action.payload;
    },
    clearDocSyncConflict(state, action: PayloadAction<number>) {
      delete state.syncConflicts[action.payload];
    },
  },
});

export const {
  setCurrentDocId,
  setDirty,
  setDocSaveState,
  clearDocSaveState,
  setDocSyncConflict,
  clearDocSyncConflict,
} = docsSlice.actions;

export const selectDocSaveState = (state: { docs: DocsState }, docId: number): DocSaveSnapshotState | null =>
  state.docs.byId[docId] ?? null;

export const selectDocSyncConflict = (state: { docs: DocsState }, docId: number): DocRemoteDiff | null =>
  state.docs.syncConflicts[docId] ?? null;

export default docsSlice.reducer;
