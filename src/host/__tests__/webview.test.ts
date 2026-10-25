/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {
  createWebview,
  customEditorHtml,
  disposeWebview,
  matchesCustomEditor,
  postMessage,
  registerWebviews,
  rewriteWebviewHtml,
  takeMessages,
} from '../webview';

describe('G-WV', () => {
  beforeEach(() => {
    registerWebviews();
  });

  test('rewrites remote https and keeps localhost', () => {
    const html = rewriteWebviewHtml(
      '<script src="https://evil.example/x.js"></script><img src="https://localhost/ok.png">',
    );
    expect(html).toContain('src="about:blank"');
    expect(html).not.toContain('evil.example');
    expect(html).toContain('https://localhost/ok.png');
  });

  test('keeps extension resource URLs and still blanks look-alike hosts', () => {
    const html = rewriteWebviewHtml(
      '<script src="https://file+.vscode-resource.vscode-cdn.net/data/ext/a.js"></script>' +
        '<img src="https://vscode-resource.vscode-cdn.net.evil.example/x.png">',
    );
    expect(html).toContain('https://file+.vscode-resource.vscode-cdn.net/data/ext/a.js');
    expect(html).not.toContain('evil.example');
  });

  test('createWebview snapshot and postMessage round-trip', () => {
    const dto = createWebview('Fixture', '<h1>hi</h1><script src="https://cdn.example/a.js">');
    expect(dto).toMatchObject({id: 'wv1', title: 'Fixture'});
    expect(dto.html).toContain('<h1>hi</h1>');
    expect(dto.html).toContain('about:blank');
    expect(postMessage(dto.id, {echo: true})).toEqual({echo: true});
    expect(takeMessages(dto.id)).toEqual([{echo: true}]);
    disposeWebview(dto.id);
    expect(postMessage(dto.id, 1)).toBeUndefined();
  });

  test('custom editor pattern matches fixture file type', () => {
    expect(matchesCustomEditor('note.brwv', ['*.brwv'])).toBe(true);
    expect(matchesCustomEditor('note.ts', ['*.brwv'])).toBe(false);
    expect(customEditorHtml('file:///tmp/note.brwv')).toContain('note.brwv');
  });
});
