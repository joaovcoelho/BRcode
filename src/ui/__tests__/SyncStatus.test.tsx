/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import React from 'react';
import ReactTestRenderer from 'react-test-renderer';

let mockStatus: {posixRoot: string; policy: string; conflicts: string[]} = {
  posixRoot: 'file:///ws',
  policy: 'mirror',
  conflicts: [],
};
const mockListeners = new Set<() => void>();

jest.mock('../../host/mirror', () => ({
  cancelSync: jest.fn(),
  syncWorkspace: jest.fn(),
  getMirrorStatus: () => mockStatus,
  subscribeMirror: (fn: () => void) => {
    mockListeners.add(fn);
    return () => mockListeners.delete(fn);
  },
}));
jest.mock('../../host/workspace', () => ({getWorkspaceIdentity: () => ({id: 'ws'})}));
jest.mock('../overlays/SafeModal', () => ({SafeModal: () => null}));

import {SyncConflictToast} from '../SyncStatus';

const emit = (conflicts: string[]) =>
  ReactTestRenderer.act(() => {
    mockStatus = {...mockStatus, conflicts};
    mockListeners.forEach(fn => fn());
  });

test('the conflict toast still clears after its timeout when a later sync empties conflicts (#27)', async () => {
  jest.useFakeTimers();
  let root: ReactTestRenderer.ReactTestRenderer | undefined;
  await ReactTestRenderer.act(() => {
    root = ReactTestRenderer.create(<SyncConflictToast onOpen={() => {}} />);
  });
  await emit(['src/a.ts.brcode-conflict']);
  expect(JSON.stringify(root?.toJSON())).toContain('a.ts.brcode-conflict');
  await emit([]); // the next save's syncFile reports no conflicts
  await ReactTestRenderer.act(() => {
    jest.advanceTimersByTime(8000);
  });
  expect(root?.toJSON()).toBeNull();
  jest.useRealTimers();
});
