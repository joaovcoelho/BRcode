/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {expectHouse} from '../testing/expectHouse';
import {Text} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import {HtmlPreview, SCRIPT_NOTE, SCRIPT_WARNING} from '../HtmlPreview';
import {useEditorTabs} from '../useEditorTabs';

const mockReload = jest.fn();
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));
jest.mock('react-native-webview', () => {
  const React = jest.requireActual('react');
  return {
    WebView: React.forwardRef((_props: object, ref: React.Ref<object>) => {
      React.useImperativeHandle(ref, () => ({reload: mockReload}));
      return null;
    }),
  };
});
const mockNative = {registerPage: jest.fn(), unregisterPage: jest.fn(), pageStamp: jest.fn(() => '')};
jest.mock('../../../specs/NativeBRCoreApp', () => ({
  __esModule: true,
  default: {
    registerPage: (...args: unknown[]) => mockNative.registerPage(...args),
    unregisterPage: (...args: unknown[]) => mockNative.unregisterPage(...args),
    pageStamp: () => mockNative.pageStamp(),
  },
}));
const mockOpenExternal = jest.fn(async (_url: string) => {});
jest.mock('../../host/app', () => ({openExternal: (url: string) => mockOpenExternal(url)}));
const mockRead = jest.fn();
jest.mock('../../host/files', () => ({read: (uri: string) => mockRead(uri)}));
jest.mock('../../host/workspace', () => ({
  toFileUri: (uri: string) => uri.replace('saf:/ws', 'file:///data/ws'),
  getWorkspaceIdentity: () => ({posixRoot: 'file:///data/ws', folders: [{name: 'project'}]}),
}));
let mounted: ReactTestRenderer.ReactTestRenderer[] = [];
let mockTrusted = true;
const mockTrust = jest.fn(async (_on: boolean) => {
  mockTrusted = true;
});
jest.mock('../../host/extHost', () => ({
  isWorkspaceTrusted: (root: string) => mockTrusted && root === 'file:///data/ws',
  setWorkspaceTrust: (on: boolean) => mockTrust(on),
  onExtHostStatus: () => () => {},
}));
let mockStored: unknown = null;
jest.mock('../../host/configuration', () => ({
  ...jest.requireActual('../../host/configuration'),
  storageGet: () => mockStored,
  storageSet: async (_key: string, value: unknown) => {
    mockStored = value;
  },
}));

const act = ReactTestRenderer.act;
const CHART = '<h1>Build</h1><script>draw()</script>';

const TWICE = {uri: 'saf:/ws/twice.html', name: 'twice.html'};

async function render(html: string, uri = 'saf:/ws/dash/my report.html', tab = {uri, name: 'my report.html'}) {
  mockRead.mockResolvedValue({text: html});
  const props = {onOpenLink: jest.fn(), onStuck: jest.fn()};
  let tree!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = ReactTestRenderer.create(<HtmlPreview tab={tab} group={0} {...props} />);
  });
  mounted.push(tree);
  const page = () => tree.root.findAllByProps({testID: 'html-page'})[0].props;
  const texts = () => tree.root.findAllByType(Text).map(t => [t.props.children].flat().join('')).join('\n');
  const tap = (label: string) => act(async () => tree.root.findAllByProps({accessibilityLabel: label}).find(n => n.props.onPress)!.props.onPress());
  return {tree, page, texts, tap, ...props};
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockNative.pageStamp.mockReturnValue('');
  mockStored = null;
  mockTrusted = true;
  useEditorTabs.setState({dirty: {}});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  act(() => mounted.forEach(tree => tree.unmount()));
  mounted = [];
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test('US3-AC1: a page that was never allowed runs nothing and says so', async () => {
  const {tree, page, texts} = await render(CHART);
  expect(page().javaScriptEnabled).toBe(false);
  expect(page().onMessage).toBeUndefined();
  expect(mockNative.registerPage).toHaveBeenCalledWith(expect.stringMatching(/^p[0-9a-f]{32}\.brcode\.invalid$/), '/data/ws', 'dash/my report.html', CHART, false);
  expect(page().source.uri).toMatch(/^https:\/\/p[0-9a-f]{32}\.brcode\.invalid\/dash\/my%20report\.html$/);
  expect(texts()).toContain('Scripts are off in this page.\nAllow...');
  expect(console.warn).toHaveBeenCalledWith('BRcode: scripts are off in dash/my report.html. The user can allow them in BRcode: tap "Allow..." above the page.');
  act(() => tree.unmount());
  expect(mockNative.unregisterPage).toHaveBeenCalledTimes(1);
});

test('the same file in both groups keeps its page until the last one closes', async () => {
  const first = await render('<h1>Notes</h1>', TWICE.uri, TWICE);
  const second = await render('<h1>Notes</h1>', TWICE.uri, TWICE);
  act(() => first.tree.unmount());
  expect(mockNative.unregisterPage).not.toHaveBeenCalled();
  act(() => second.tree.unmount());
  expect(mockNative.unregisterPage).toHaveBeenCalledTimes(1);
});

test('US3-AC2, AC6, AC7: only "Allow" lets it run, and "Revoke" stops it', async () => {
  const {tree, page, texts, tap} = await render(CHART);
  await tap('Allow...');
  expect(texts()).toContain('Allow scripts in my report.html?');
  expect(texts()).toContain(SCRIPT_WARNING);
  expect(texts()).toContain(SCRIPT_NOTE);
  expectHouse(tree, 'Cancel'); // US4-AC2
  expectHouse(tree, 'Allow');
  await tap('Cancel');
  expect(mockStored).toBeNull();
  expect(page().javaScriptEnabled).toBe(false);
  await tap('Allow...');
  await tap('Allow');
  expect(page().javaScriptEnabled).toBe(true);
  expect(texts()).toContain('Scripts are allowed for this page.\nRevoke');
  await tap('Revoke');
  expect(page().javaScriptEnabled).toBe(false);
  expect(mockStored).toEqual({});
});

test('US3-AC8: a restricted folder offers its trust, not the question', async () => {
  mockTrusted = false;
  const {page, texts, tap} = await render(CHART);
  expect(texts()).toContain('Scripts are off because this folder is in restricted mode.\nTrust this folder');
  expect(texts()).not.toContain('Allow...');
  await tap('Trust this folder');
  expect(mockTrust).toHaveBeenCalledWith(true);
  expect(texts()).toContain('Scripts are off in this page.');
  expect(page().javaScriptEnabled).toBe(false);
});

test('a page without scripts has no bar, and a file outside the folder no page', async () => {
  expect((await render('<h1>Notes</h1>')).tree.root.findAllByProps({testID: 'page-scripts-bar'})).toHaveLength(0);
  const outside = await render(CHART, 'file:///sdcard/x.html');
  expect(outside.texts()).toBe('Only a file of the opened folder can be previewed.');
  expect(outside.tree.root.findAllByProps({testID: 'html-page'})).toHaveLength(0);
});

test('US2-AC2, AC3: unsaved text shows, and a used file that changed loads the page again', async () => {
  const {page} = await render('<h1>Old</h1>');
  await act(async () => {
    useEditorTabs.setState({dirty: {'saf:/ws/dash/my report.html': {text: '<h1>New part</h1>'}} as never});
  });
  await act(async () => jest.advanceTimersByTime(300));
  expect(mockNative.registerPage).toHaveBeenLastCalledWith(expect.any(String), '/data/ws', 'dash/my report.html', '<h1>New part</h1>', false);
  expect(mockReload).toHaveBeenCalledTimes(1);
  mockNative.pageStamp.mockReturnValue('/data/ws/a.css:1:5');
  await act(async () => jest.advanceTimersByTime(1000));
  mockNative.pageStamp.mockReturnValue('/data/ws/a.css:1:5|/data/ws/b.png:1:9');
  await act(async () => jest.advanceTimersByTime(1000));
  expect(mockReload).toHaveBeenCalledTimes(1);
  mockNative.pageStamp.mockReturnValue('/data/ws/a.css:2:6|/data/ws/b.png:1:9');
  await act(async () => jest.advanceTimersByTime(1000));
  expect(mockReload).toHaveBeenCalledTimes(2);
  expect(page().source.uri).toContain('/dash/my%20report.html');
});

test('US2-AC4, US3-AC11: a tapped link opens a file or the browser, and nothing else', async () => {
  const {page, onOpenLink, onStuck} = await render('<h1>Links</h1>');
  const origin = page().source.uri.split('/dash')[0];
  const go = (url: string) => page().onShouldStartLoadWithRequest({url});
  expect([`${origin}/about%20us.html#end`, 'https://example.com/a', 'tel:123', 'intent://x', `${origin}/%zz`, `${origin}/..%2F..%2Fx`, `${origin}/.env`, 'file:///data/ws/a'].map(go)).toEqual(Array(8).fill(false));
  expect(onOpenLink.mock.calls).toEqual([['file:///data/ws/about us.html']]);
  expect(mockOpenExternal.mock.calls).toEqual([['https://example.com/a']]);
  expect(page().originWhitelist).toEqual(['*']);
  page().onRenderProcessGone();
  expect(onStuck).toHaveBeenCalledTimes(1);
});
