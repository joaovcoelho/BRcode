/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {StyleSheet, Text, View} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import {nativeRefused} from '../../host/nativeNotice';
import {showMessage} from '../../host/messages';
import {authConsent} from '../../host/auth';
import {inputBox, quickPick, useExtensionPrompts} from '../../host/quickInput';
import {chromeTokens} from '../../host/themes';
import {cancelRequests, usePanels, type ExtensionRequest} from '../../services/panels';
import {AttentionCard} from '../ExtensionDetail';
import {Icon} from '../Icon';
import {Pressable} from '../Pressable';

jest.mock('react-native-webview', () => ({WebView: () => null}));
jest.mock('react-native/Libraries/Components/ToastAndroid/ToastAndroid', () => ({__esModule: true, default: {LONG: 1, show: jest.fn()}}));

const tokens = chromeTokens();
const tick = () => new Promise(resolve => setImmediate(resolve));
const act = (run: () => unknown) =>
  ReactTestRenderer.act(async () => {
    await run();
    await tick();
  });

let tree: ReactTestRenderer.ReactTestRenderer;
const render = async (answerInPlace = true) => {
  await act(() => {
    tree = ReactTestRenderer.create(<AttentionCard testID="list" answerInPlace={answerInPlace} />);
  });
};
const pressables = () => tree.root.findAllByType(Pressable);
const labels = () => pressables().map(p => p.props.accessibilityLabel);
const press = (label: string) => act(() => pressables().find(p => p.props.accessibilityLabel === label)!.props.onPress());
const texts = () => tree.root.findAllByType(Text).filter(t => t.props.importantForAccessibility !== 'no').map(t => [t.props.children].flat().join(''));
const icons = () => tree.root.findAllByType(Icon).filter(i => i.props.name !== 'close').map(i => [i.props.name, i.props.color]);
const waiting = () => usePanels.getState().waiting;

const CODEX = 'Codex – OpenAI’s coding agent';
const REFUSED = 'Tried to start a program that the Google Play edition cannot run.';
const notices = () =>
  act(() => {
    void nativeRefused({id: `codex.${Math.random()}`, name: CODEX});
    void nativeRefused({id: `kilo.${Math.random()}`, name: 'Kilo Code'});
    void nativeRefused({id: `agy.${Math.random()}`, name: 'Antigravity'});
  });

beforeEach(() => {
  usePanels.setState({open: 0, waiting: [], chipHidden: false, direct: {until: 0}});
  useExtensionPrompts.setState({prompt: undefined, progress: {}});
});
afterEach(() => act(() => tree.unmount()));

test('US4-AC1: three notices are three entries, a line between them, warning icon, name once, no View button', async () => {
  await notices();
  await render();
  expect(icons()).toEqual(Array(3).fill(['warning', tokens.warn]));
  expect(texts()).toEqual(['Needs your attention', CODEX, REFUSED, 'Kilo Code', REFUSED, 'Antigravity', REFUSED]);
  const lines = tree.root
    .findAllByType(View)
    .map(v => StyleSheet.flatten(v.props.style)?.borderTopWidth)
    .filter(width => width !== undefined);
  expect(lines).toHaveLength(2);
  expect(labels()).toHaveLength(6);
});

test('US4-AC2: a tap on an entry opens the same message window and removes the entry', async () => {
  await notices();
  await render();
  await press(`View ${CODEX}, Warning: ${REFUSED}`);
  expect(useExtensionPrompts.getState().prompt).toMatchObject({kind: 'message', extensionName: CODEX, reason: REFUSED});
  expect(waiting()).toHaveLength(2);
  expect(texts()).not.toContain(CODEX);
});

test('US4-AC3: Clear Notification shows nothing, gives a message no answer, and the last one takes the card', async () => {
  let answer: Promise<number | undefined>;
  await act(() => {
    answer = showMessage({extensionId: 'a.b', extensionName: 'Ext', severity: 2, message: 'Broke', items: [{title: 'Retry', handle: 7}]});
  });
  await render();
  await press('Clear Notification, Ext');
  await expect(answer!).resolves.toBeUndefined();
  expect(useExtensionPrompts.getState().prompt).toBeUndefined();
  expect(waiting()).toHaveLength(0);
  expect(tree.toJSON()).toBeNull();
});

test('US4-AC3: Clear Notification on a choice, a text box and a sign-in answers as a dismissed window does', async () => {
  const pick = jest.fn();
  const input = jest.fn();
  let consent: Promise<boolean>;
  await act(() => {
    void quickPick({id: 71, extensionId: 'p.p', extensionName: 'Pick', items: [{handle: 1, label: 'One'}]}, pick);
    void inputBox({id: 72, extensionId: 'i.i', extensionName: 'Input'}, input);
    consent = authConsent({provider: 'GitHub', extensionName: 'Auth', extensionId: 's.s'});
  });
  await render();
  for (const name of ['Pick', 'Input', 'Auth']) {
    await press(`Clear Notification, ${name}`);
  }
  expect(pick.mock.calls).toEqual([[71, {event: 'hide'}]]);
  expect(input.mock.calls).toEqual([[72, {event: 'hide'}]]);
  await expect(consent!).resolves.toBe(false);
  expect(useExtensionPrompts.getState().prompt).toBeUndefined();
  expect(tree.toJSON()).toBeNull();
});

test('US4-AC4: an error shows its icon and buttons on the Agent page; a button answers, and the entry has no tap', async () => {
  let answer: Promise<number | undefined>;
  await act(() => {
    answer = showMessage({extensionId: 'pub.ai', extensionName: 'AI Helper', severity: 3, message: 'Build failed', items: [{title: 'Retry', handle: 7}, {title: 'Open Log', handle: 8}]});
  });
  await render();
  expect(icons()).toEqual([['error', tokens.error]]);
  expect(texts()).toEqual(['Needs your attention', 'AI Helper', 'Build failed', 'Retry', 'Open Log']);
  expect(labels().sort()).toEqual(['Clear Notification, AI Helper', 'Open Log, AI Helper', 'Retry, AI Helper']);
  await press('Retry, AI Helper');
  await expect(answer!).resolves.toBe(7);
  expect(waiting()).toHaveLength(0);
});

test('US4-AC4: on the Extensions pages the same entry has no buttons and opens the message', async () => {
  await act(() => {
    void showMessage({extensionId: 'pub.ai', extensionName: 'AI Helper', severity: 3, message: 'Build failed', items: [{title: 'Retry', handle: 7}]});
  });
  await render(false);
  expect(texts()).not.toContain('Retry');
  await press('View AI Helper, Error: Build failed');
  expect(useExtensionPrompts.getState().prompt).toMatchObject({items: [{title: 'Retry', handle: 7}]});
});

test('US4-AC5: a sign-in, a choice and a text request show an info icon and their kind, and open on a tap', async () => {
  const kinds: [ExtensionRequest['kind'], string, string][] = [
    ['signin', 'Sign in with GitHub', 'Sign in: Sign in with GitHub'],
    ['pick', 'Branch', 'Choose an option: Branch'],
    ['text', 'Token', 'Enter text: Token'],
  ];
  const show = kinds.map(() => jest.fn());
  usePanels.setState({waiting: kinds.map(([kind, reason], i) => ({id: i, at: Date.now(), show: show[i], request: {extensionName: 'AI Helper', kind, reason}}))});
  await render();
  expect(icons()).toEqual(Array(3).fill(['info', tokens.info]));
  expect(tokens.info).toMatch(/^#/);
  for (const [i, [, , line]] of kinds.entries()) {
    expect(texts()).toContain(line);
    await press(`Respond to AI Helper, ${line}`);
    expect(show[i]).toHaveBeenCalledWith(true);
  }
});

test('US4-AC7: a withdrawn request leaves the list, the other stays, nothing opens', async () => {
  const sender = jest.fn();
  await act(() => {
    void quickPick({id: 81, extensionId: 'p.p', extensionName: 'Pick', items: []}, sender);
    void showMessage({extensionName: 'Ext', severity: 2, message: 'Stays'});
  });
  await render();
  await act(() => cancelRequests(r => r.cardId === 81));
  expect(texts()).toEqual(['Needs your attention', 'Ext', 'Stays']);
  expect(useExtensionPrompts.getState().prompt).toBeUndefined();
});

test('US4-AC8: a screen reader hears the entry and its Clear Notification button', async () => {
  await act(() => void nativeRefused({id: 'spoken.codex', name: CODEX}));
  await render();
  expect(labels()).toEqual([`View ${CODEX}, Warning: ${REFUSED}`, `Clear Notification, ${CODEX}`]);
});
