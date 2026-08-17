/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {create} from 'zustand';

export type WorkspaceState = {
  workspaceUri: string | null;
  expanded: Record<string, boolean>;
  selectedUri: string | null;
  dirty: boolean;
  setWorkspaceUri: (uri: string | null) => void;
  setExpanded: (uri: string, open: boolean) => void;
  setSelectedUri: (uri: string | null) => void;
  setDirty: (dirty: boolean) => void;
  reset: () => void;
};

export const useWorkspaceStore = create<WorkspaceState>(set => ({
  workspaceUri: null,
  expanded: {},
  selectedUri: null,
  dirty: false,
  setWorkspaceUri: uri => set({workspaceUri: uri}),
  setExpanded: (uri, open) =>
    set(state => ({expanded: {...state.expanded, [uri]: open}})),
  setSelectedUri: uri => set({selectedUri: uri}),
  setDirty: dirty => set({dirty}),
  reset: () =>
    set({workspaceUri: null, expanded: {}, selectedUri: null, dirty: false}),
}));
