/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {create} from 'zustand';
import type {WorkspaceIdentity} from '../core/workspace';

export type WorkspaceState = {
  workspaceUri: string | null;
  identity: WorkspaceIdentity | null;
  expanded: Record<string, boolean>;
  selectedUri: string | null;
  dirty: boolean;
  setWorkspaceUri: (uri: string | null) => void;
  setIdentity: (identity: WorkspaceIdentity | null) => void;
  setExpanded: (uri: string, open: boolean) => void;
  collapseExpanded: () => void;
  setSelectedUri: (uri: string | null) => void;
  setDirty: (dirty: boolean) => void;
  reset: () => void;
};

export const useWorkspaceStore = create<WorkspaceState>(set => ({
  workspaceUri: null,
  identity: null,
  expanded: {},
  selectedUri: null,
  dirty: false,
  setWorkspaceUri: uri => set({workspaceUri: uri}),
  setIdentity: identity => set({identity}),
  setExpanded: (uri, open) =>
    set(state =>
      state.expanded[uri] === open ? state : {expanded: {...state.expanded, [uri]: open}},
    ),
  collapseExpanded: () =>
    set(state => (Object.keys(state.expanded).length === 0 ? state : {expanded: {}})),
  setSelectedUri: uri => set({selectedUri: uri}),
  setDirty: dirty => set({dirty}),
  reset: () =>
    set({
      workspaceUri: null,
      identity: null,
      expanded: {},
      selectedUri: null,
      dirty: false,
    }),
}));
