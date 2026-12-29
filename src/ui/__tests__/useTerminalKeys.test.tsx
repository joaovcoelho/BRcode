/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import ReactTestRenderer from 'react-test-renderer';

const mockWrite = jest.fn((_id: string, _bytes: string) => Promise.resolve());
jest.mock('../../host/pty', () => ({write: (id: string, bytes: string) => mockWrite(id, bytes), kill: jest.fn()}));
jest.mock('../../host/browserLink', () => ({openInBrowser: jest.fn()}));
jest.mock('../../host/workspace', () => ({getWorkspaceIdentity: jest.fn()}));
jest.mock('../../host/configuration', () => ({getConfiguration: jest.fn(), onConfigurationChange: () => () => undefined}));
jest.mock('../../host/mirror', () => ({syncPosix: jest.fn()}));
jest.mock('../../host/files', () => ({FileError: class extends Error {}}));
jest.mock('../../host/terminals', () => ({
  ...jest.requireActual('../../host/terminals'),
  get: (id: number) => (id === 1 ? {id: 1, ptyId: 's1', name: 'sh', cwd: '/'} : undefined),
}));

import {getKeyboardState, releaseArmed, tapModifier} from '../keyboard/controller';
import {useTerminal} from '../shell/useTerminal';

const {act} = ReactTestRenderer;
let api: ReturnType<typeof useTerminal>;
let tree: ReactTestRenderer.ReactTestRenderer;

function Harness() {
  api = useTerminal({
    width: 400,
    panelHeight: 200,
    panelHeightRef: {current: {height: 200}},
    panelOpen: false,
    panelTab: 'terminal',
    workspaceUri: null,
    probe: jest.fn() as never,
    setStatus: jest.fn(),
    setError: jest.fn(),
  });
  return null;
}

const props = () => api.panelProps;
const key = (k: string, mods: ('ctrl' | 'alt' | 'shift')[] = [], text?: boolean) =>
  act(() => props().onTermKey!({key: k, mods, text}));

beforeEach(() => {
  jest.clearAllMocks();
  act(() => {
    tree = ReactTestRenderer.create(<Harness />);
  });
  act(() => api.attach(1));
});

afterEach(() => {
  act(() => {
    releaseArmed();
    tree.unmount();
  });
});

test('a key stroke writes its bytes; a text stroke joins the typed line, which Tab hands to the shell', () => {
  key('ArrowUp');
  expect(mockWrite).toHaveBeenLastCalledWith('s1', '\x1b[A');
  key('l', [], true);
  key('Tab', [], true); // a snippet, not the Tab key
  key('s', ['shift'], true);
  expect(props().termCmd).toBe('lTabS');
  expect(mockWrite).toHaveBeenCalledTimes(1);
  key('Tab');
  expect(mockWrite).toHaveBeenLastCalledWith('s1', 'lTabS\t');
  expect(props().termCmd).toBe('');
});

test('armed Ctrl turns the next typed character into a control byte, once', () => {
  act(() => tapModifier('ctrl'));
  act(() => props().onTermCmd!('c'));
  expect(mockWrite).toHaveBeenLastCalledWith('s1', '\x03');
  expect(getKeyboardState().modifiers.ctrl).toBe('off');
  act(() => props().onTermCmd!('c'));
  expect(props().termCmd).toBe('c');
});

test('locked Ctrl and Shift reach the native terminal as bits 1 and 4', () => {
  for (const mod of ['ctrl', 'shift'] as const) {
    act(() => tapModifier(mod));
    act(() => tapModifier(mod));
  }
  expect(props().termLockedMods).toBe(5);
  act(() => {
    tapModifier('ctrl');
    tapModifier('shift');
  });
});
