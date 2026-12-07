/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useCallback, useState} from 'react';
import type {ViewRow} from '../WebviewViewsPane';

export type OpenViewsState = {views: ViewRow[]; activeId: string | null};

export const NO_OPEN_VIEWS: OpenViewsState = {views: [], activeId: null};

/** Opening a view that is already open only activates its tab. */
export function openViewIn(state: OpenViewsState, view: ViewRow): OpenViewsState {
  const known = state.views.some(v => v.viewType === view.viewType);
  return {views: known ? state.views : [...state.views, view], activeId: view.viewType};
}

export function closeViewIn(state: OpenViewsState, viewType: string): OpenViewsState {
  return {
    views: state.views.filter(v => v.viewType !== viewType),
    activeId: state.activeId === viewType ? null : state.activeId,
  };
}

export function selectViewIn(state: OpenViewsState, viewType: string | null): OpenViewsState {
  return {...state, activeId: viewType};
}

/** Webview-view tabs: a list kept apart from the uri-keyed file tabs, like webview panels. */
export function useOpenViews() {
  const [state, setState] = useState(NO_OPEN_VIEWS);
  const open = useCallback((view: ViewRow) => setState(s => openViewIn(s, view)), []);
  const close = useCallback((viewType: string) => setState(s => closeViewIn(s, viewType)), []);
  const select = useCallback((viewType: string | null) => setState(s => selectViewIn(s, viewType)), []);
  return {views: state.views, activeId: state.activeId, open, close, select};
}
