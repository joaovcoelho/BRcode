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
let mockTheme: string | undefined;
jest.mock('../../host/configuration', () => ({
  ...jest.requireActual('../../host/configuration'),
  getConfiguration: (key: string) => {
    if (key === 'window.autoDetectColorScheme') {
      return false;
    }
    return key === 'workbench.colorTheme' ? mockTheme : undefined;
  },
}));

import {StyleSheet, Text, type StyleProp, type TextStyle, type ViewStyle} from 'react-native';
import {chromeTokens} from '../../host/themes';
import {refreshChrome} from '../shell/useChrome';
import {SyncConflictToast, SyncStatus} from '../SyncStatus';

const LIGHT_TOKENS = chromeTokens('Light 2026');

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

test('in a light theme the status item and the conflict toast use the light tokens', async () => {
  jest.useFakeTimers();
  mockTheme = 'Light 2026';
  ReactTestRenderer.act(() => refreshChrome());
  let root!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(() => {
    root = ReactTestRenderer.create(
      <>
        <SyncStatus />
        <SyncConflictToast onOpen={() => {}} />
      </>,
    );
  });
  await emit(['src/a.ts.brcode-conflict']);
  const style = (node: {props: {style?: StyleProp<ViewStyle & TextStyle>}}) => StyleSheet.flatten(node.props.style)!;
  const texts = root.root.findAllByType(Text);
  expect(style(texts.find(t => t.props.children === 'Synced')!).color).toBe(LIGHT_TOKENS.statusFg);
  const toastText = texts.find(t => String(t.props.children).includes('Changed outside BRcode'))!;
  expect(style(toastText).color).toBe(LIGHT_TOKENS.fg);
  const toast = root.root.findAll(n => n.props?.accessibilityLabel?.startsWith('Sync conflict'))[0];
  expect(style(toast).backgroundColor).toBe(LIGHT_TOKENS.toastBg);
  expect(style(toast).borderLeftColor).toBe(LIGHT_TOKENS.warn);
  // Every mounted toast (this test's and the previous test's) clears inside act, not after the run.
  ReactTestRenderer.act(() => jest.runOnlyPendingTimers());
  ReactTestRenderer.act(() => root.unmount());
  jest.useRealTimers();
  mockTheme = undefined;
  ReactTestRenderer.act(() => refreshChrome());
});
