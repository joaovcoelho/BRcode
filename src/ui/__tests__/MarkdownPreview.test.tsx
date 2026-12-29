/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import vm from 'vm';
import {Animated} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import {openExternal} from '../../host/app';
import {read} from '../../host/files';
import {chromeTokens} from '../../host/themes';
import {MarkdownPreview, previewPage, usePreviewButton} from '../MarkdownPreview';
import {useEditorTabs} from '../useEditorTabs';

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
jest.mock('../../host/app', () => ({openExternal: jest.fn(async () => {})}));
jest.mock('../../host/files', () => ({read: jest.fn(async () => ({text: '# Saved'}))}));
jest.mock('../../host/workspace', () => ({
  getWorkspaceIdentity: () => ({posixRoot: 'file:///data/ws'}),
  toFileUri: (uri: string) => uri.replace('saf:/ws', 'file:///data/ws'),
}));

const act = ReactTestRenderer.act;
const TAB = {uri: 'saf:/ws/docs/README.md', name: 'README.md'};
const LOOK = {tokens: chromeTokens(), fontPx: 14, light: false};

async function render(onOpenLink = jest.fn()) {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = ReactTestRenderer.create(<MarkdownPreview tab={TAB} group={0} onOpenLink={onOpenLink} />);
  });
  const props = () => tree.root.findAllByProps({testID: 'markdown-page'})[0].props;
  const send = (message: object) => act(() => props().onMessage({nativeEvent: {data: JSON.stringify(message)}}));
  return {tree, props, send, onOpenLink};
}

beforeEach(() => {
  jest.clearAllMocks();
  act(() => useEditorTabs.getState().restore('ws', {tabs: [TAB], dirty: {}} as never, []));
});

test('the page may run only its own script and load no http picture', () => {
  const html = previewPage({text: 'a </script>', file: '/data/ws/README.md', root: '/data/ws', scrollY: 7}, LOOK);
  const nonce = /<script nonce="(\w+)">/.exec(html)![1];
  expect(html).toContain(`default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; img-src https: data: file:;`);
  expect(html).not.toMatch(/http:|unsafe-inline/);
  expect(html).toContain('a \\u003c/script>');
  expect(html).toContain('scrollTo(0,7)');
});

test('without the drawing script the page shows the notice and the raw text', () => {
  const html = previewPage({text: '# Title', file: '/f.md', root: '', scrollY: 0}, LOOK);
  const script = /<script nonce="\w+">([\s\S]*?)<\/script>/.exec(html)![1];
  let shown: {textContent: string}[] = [];
  vm.runInNewContext(script, {
    document: {createElement: () => ({textContent: ''}), body: {replaceChildren: (...nodes: typeof shown) => (shown = nodes)}},
    scrollTo: () => {},
    addEventListener: () => {},
  });
  expect(shown.map(n => n.textContent)).toEqual(['Markdown renderer unavailable; showing the raw text.', '# Title']);
});

test('it shows the unsaved text, follows it in the same page, and keeps it after a save', async () => {
  act(() => useEditorTabs.getState().setText(TAB.uri, '# Unsaved'));
  const {props} = await render();
  const page = props().source.html;
  expect(page).toContain('show("# Unsaved")');
  expect(read).not.toHaveBeenCalled();
  await act(async () => useEditorTabs.getState().setText(TAB.uri, '# Unsaved 2'));
  expect(mockInject).toHaveBeenLastCalledWith('show("# Unsaved 2");true;');
  jest.mocked(read).mockResolvedValueOnce({text: '# Unsaved 2'} as never);
  await act(async () => useEditorTabs.getState().saved(TAB.uri));
  expect(mockInject).toHaveBeenCalledTimes(1);
  expect(props().source.html).toBe(page);
});

test('it comes back where it was left while the tab stays open', async () => {
  const first = await render();
  expect(first.props().source.html).toContain('scrollTo(0,0)');
  first.send({scrollY: 420});
  act(() => first.tree.unmount());
  expect((await render()).props().source.html).toContain('scrollTo(0,420)');
});

test('the button slides in, keeps its word on the way out, and takes no touch while it is away', () => {
  jest.useFakeTimers();
  const timing = jest.spyOn(Animated, 'timing');
  const onPress = jest.fn();
  let inset = -1;
  function Bar({on}: {on: boolean | null}) {
    const slot = usePreviewButton(on, onPress);
    inset = slot.inset;
    return slot.button;
  }
  let tree!: ReactTestRenderer.ReactTestRenderer;
  act(() => {
    tree = ReactTestRenderer.create(<Bar on={null} />);
  });
  const slot = () => tree.root.find(n => n.props.onLayout && n.props.pointerEvents !== undefined).props;
  act(() => slot().onLayout({nativeEvent: {layout: {width: 63.4}}}));
  expect(slot().pointerEvents).toBe('none');
  expect(inset).toBe(0);
  act(() => tree.update(<Bar on />));
  expect(slot().pointerEvents).toBe('auto');
  expect(inset).toBe(64);
  expect(timing).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({toValue: 1, duration: 180, useNativeDriver: true}));
  act(() => tree.update(<Bar on={null} />));
  expect(timing).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({toValue: 0}));
  expect(tree.root.findAllByProps({accessibilityLabel: 'Open Source File'}).length).toBeGreaterThan(0);
  act(() => tree.unmount());
  jest.useRealTimers();
});

test('links go to the browser or to the app, and the page itself never moves', async () => {
  const {props, send, onOpenLink} = await render();
  send({link: 'https://example.com'});
  expect(openExternal).toHaveBeenCalledWith('https://example.com');
  send({link: 'file:///data/ws/docs/setup.md'});
  expect(onOpenLink.mock.calls).toEqual([['file:///data/ws/docs/setup.md']]);
  send({link: 'intent://x#Intent;end'});
  expect(openExternal).toHaveBeenCalledTimes(1);
  expect(onOpenLink).toHaveBeenCalledTimes(1);
  expect(props().onShouldStartLoadWithRequest({url: 'https://example.com'})).toBe(false);
});
