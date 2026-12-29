/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import vm from 'vm';
import {Text} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import {useEditorTabs} from '../useEditorTabs';
import {formatSize, ImagePreview, isPicture, picturePage, zoomPicture} from '../ImagePreview';

const mockInject = jest.fn();
jest.mock('react-native-webview', () => {
  const React = jest.requireActual('react');
  return {
    WebView: React.forwardRef((_props: object, ref: React.Ref<object>) => {
      React.useImperativeHandle(ref, () => ({injectJavaScript: mockInject}));
      return null;
    }),
  };
});
const mockStat = jest.fn();
jest.mock('../../../specs/NativeBRCoreFS', () => ({__esModule: true, default: {mirrorStat: (...args: unknown[]) => mockStat(...args)}}));
jest.mock('../../host/workspace', () => ({toFileUri: (uri: string) => uri.replace('saf:/ws', 'file:///data/ws')}));
jest.mock('../../host/workingCopy', () => ({syncOpened: jest.fn(async () => {})}));

const act = ReactTestRenderer.act;
const TAB = {uri: 'saf:/ws/my shot#1.png', name: 'my shot#1.png'};

async function render(onInfo = jest.fn()) {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = ReactTestRenderer.create(<ImagePreview tab={TAB} group={0} onInfo={onInfo} />);
  });
  const send = (message: object) =>
    act(() => tree.root.findAllByProps({testID: 'image-page'})[0].props.onMessage({nativeEvent: {data: JSON.stringify(message)}}));
  const message = () => tree.root.findAllByType(Text).map(t => t.props.children).join('');
  return {tree, send, message, onInfo};
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
});
afterEach(() => jest.useRealTimers());

test('pictures are the types VS Code opens as pictures; svg stays text', () => {
  expect(['a.png', 'b.JPG', 'c.webp', 'd.ico', 'e.avif'].every(isPicture)).toBe(true);
  expect(['a.svg', 'b.ts', 'png', 'c.png.txt'].some(isPicture)).toBe(false);
  expect([500, 4096, 3 * 1024 * 1024].map(formatSize)).toEqual(['500B', '4.00KB', '3.00MB']);
});

test('the app\'s copy is shown, reported to the status bar, and drawn again when it changes', async () => {
  mockStat.mockResolvedValue({size: 2048, mtime: 5});
  const {tree, send, onInfo} = await render();
  expect(mockStat).toHaveBeenCalledWith('/data/ws', 'my shot#1.png');
  send({ready: true});
  expect(mockInject).toHaveBeenLastCalledWith('load("file:///data/ws/my%20shot%231.png?5-2048");true;');
  send({w: 1920, h: 1080});
  expect(onInfo).toHaveBeenLastCalledWith({pixels: '1920x1080', size: '2.00KB'});
  await act(async () => jest.advanceTimersByTime(1000));
  expect(mockInject).toHaveBeenCalledTimes(1);
  mockStat.mockResolvedValue({size: 2050, mtime: 9});
  await act(async () => jest.advanceTimersByTime(1000));
  expect(mockInject).toHaveBeenLastCalledWith('load("file:///data/ws/my%20shot%231.png?9-2050");true;');
  expect(zoomPicture(1)).toBe(true);
  expect(mockInject).toHaveBeenLastCalledWith('step(1);true;');
  act(() => tree.unmount());
  expect(zoomPicture(1)).toBe(false);
  expect(onInfo).toHaveBeenLastCalledWith(null);
});

test('US1-AC3: an SVG shows its unsaved text', async () => {
  mockStat.mockResolvedValue({size: 60, mtime: 1});
  const {tree, send} = await render();
  send({ready: true});
  await act(async () => useEditorTabs.setState({dirty: {[TAB.uri]: {text: '<svg fill="blue"/>'}}} as never));
  expect(mockInject).toHaveBeenLastCalledWith('load("data:image/svg+xml;charset=utf-8,%3Csvg%20fill%3D%22blue%22%2F%3E");true;');
  await act(async () => useEditorTabs.setState({dirty: {}}));
  expect(mockInject.mock.calls.at(-1)[0]).toContain('load("file:///data/ws/');
  act(() => tree.unmount());
});

test('a picture that cannot be shown says why', async () => {
  mockStat.mockResolvedValue(null);
  const missing = await render();
  expect(missing.message()).toBe('This file is not copied into BRcode, so it cannot be previewed.');
  act(() => missing.tree.unmount());
  mockStat.mockResolvedValue({size: 30 * 1024 * 1024, mtime: 1});
  const large = await render();
  large.send({ready: true});
  expect(large.message()).toBe('The image is too large to preview (limit 25 MB).');
  expect(mockInject).not.toHaveBeenCalled();
  act(() => large.tree.unmount());
  mockStat.mockResolvedValue({size: 5, mtime: 1});
  const broken = await render();
  broken.send({ready: true});
  broken.send({broken: true});
  expect(broken.message()).toBe('An error occurred while loading the image.');
  act(() => broken.tree.unmount());
});

test('the page fits the whole picture, zooms by fingers and by double tap, and stops at 10% and 2000%', async () => {
  const html = picturePage(false);
  expect(html).toMatch(/default-src 'none'; img-src file: data:; script-src 'nonce-\w+'/);
  const on: Record<string, (e: object) => void> = {};
  const view = {clientWidth: 400, clientHeight: 800, scrollLeft: 0, scrollTop: 0, scrollTo: () => {}, addEventListener: (type: string, run: (e: object) => void) => (on[type] = run)};
  const img = {style: {} as Record<string, string>, getBoundingClientRect: () => ({left: 0, top: 0, width: parseFloat(img.style.width) || 1, height: parseFloat(img.style.height) || 1})};
  const page = vm.createContext({
    document: {getElementById: (id: string) => (id === 'v' ? view : img)},
    window: {ReactNativeWebView: {postMessage: () => {}}},
    Image: class {
      naturalWidth = 1000;
      naturalHeight = 500;
      decode = () => Promise.resolve();
    },
    addEventListener: () => {},
    Date,
  });
  vm.runInContext(/<script nonce="\w+">([\s\S]*)<\/script>/.exec(html)![1], page);
  await vm.runInContext('load("x"), Promise.resolve().then(function(){})', page);
  const width = () => Math.round(parseFloat(img.style.width));
  expect(width()).toBe(400);
  const touch = (...points: number[]) => points.map(x => ({clientX: x, clientY: 100}));
  const tap = () => {
    on.touchstart({touches: touch(200)});
    on.touchend({touches: [], changedTouches: touch(200)});
  };
  tap();
  tap();
  expect(width()).toBe(800);
  tap();
  tap();
  expect(width()).toBe(400);
  const pinch = (before: number, after: number) => {
    on.touchstart({touches: touch(100, 100 + before)});
    on.touchmove({touches: touch(100, 100 + after), preventDefault: () => {}});
    on.touchend({touches: [], changedTouches: touch(100)});
  };
  pinch(50, 100);
  expect(width()).toBe(800);
  pinch(1, 1000);
  expect(width()).toBe(20000);
  pinch(1000, 1);
  expect(width()).toBe(100);
  vm.runInContext('step(1)', page);
  expect(width()).toBe(200);
});
