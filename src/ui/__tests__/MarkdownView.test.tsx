/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import ReactTestRenderer from 'react-test-renderer';
import {openExternal} from '../../host/app';
import {MarkdownView} from '../MarkdownView';

jest.mock('react-native-webview', () => ({WebView: () => null}));
jest.mock('../../host/app', () => ({openExternal: jest.fn(async () => {})}));

const open = openExternal as jest.Mock;

function render(el: React.ReactElement) {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(el);
  });
  return tree;
}
const props = (tree: ReactTestRenderer.ReactTestRenderer) => tree.root.findByProps({testID: 'markdown-view'}).props;

beforeEach(() => open.mockClear());

test('page carries the CSP, the asset and the escaped markdown', () => {
  const p = props(render(<MarkdownView text={'a </script><b> "q"'} />));
  const nonce = /<script nonce="(\w+)">/.exec(p.source.html)![1];
  expect(p.source.html).toContain(
    `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; img-src data:;`,
  );
  // A file:///path CSP source is invalid in Chromium; the asset tags carry the nonce instead.
  expect(p.source.html).not.toMatch(/-src [^;]*file:/);
  expect(p.source.html).toContain(`<script nonce="${nonce}" src="file:///android_asset/markdown/renderer.js">`);
  expect(p.source.html).toContain(`<link rel="stylesheet" nonce="${nonce}" href="file:///android_asset/markdown/renderer.css">`);
  expect(p.source.html).not.toContain('unsafe-inline');
  expect(p.source.html).toContain('typeof brcodeRender==="function"');
  expect(p.source.html).toContain('brcodeRender("a \\u003c/script>\\u003cb> \\"q\\"")');
  expect(p.source.html).not.toContain('</script><b>');
});

test('allowImages opens img-src to https', () => {
  expect(props(render(<MarkdownView text="x" allowImages />)).source.html).toContain('img-src https: data:;');
});

test('only http, https and mailto links open; every navigation is blocked', () => {
  const should = props(render(<MarkdownView text="x" />)).onShouldStartLoadWithRequest;
  expect(should({url: 'file:///android_asset/'})).toBe(true);
  expect(should({url: 'file:///android_asset/#section'})).toBe(true);
  expect(should({url: 'https://x'})).toBe(false);
  expect(should({url: 'mailto:a@b.c'})).toBe(false);
  expect(open.mock.calls).toEqual([['https://x'], ['mailto:a@b.c']]);
  open.mockClear();
  for (const url of ['javascript:alert(1)', 'file:///etc/passwd', 'intent://x#Intent;end']) {
    expect(should({url})).toBe(false);
  }
  expect(open).not.toHaveBeenCalled();
});

test('height is the measured body height unless fixed', () => {
  const tree = render(<MarkdownView text="x" />);
  ReactTestRenderer.act(() => props(tree).onMessage({nativeEvent: {data: '321.2'}}));
  expect(props(tree).style.height).toBe(322);
  expect(props(render(<MarkdownView text="x" height={200} />)).style.height).toBe(200);
});
