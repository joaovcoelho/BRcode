/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 *
 * Fixture extension for the vendor extension host (src/sidecar/__tests__/webviews.test.ts).
 *
 * View provider "fixture.view": html "<h1>fixture view</h1>", posts {hello: 'view'} once resolved,
 * and answers a received message m with {echo: m}, or with its reversed bytes when it has {bytes}.
 */

function activate(context) {
  const vscode = require('vscode');
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider('fixture.view', {
      resolveWebviewView(view) {
        view.webview.options = {enableScripts: true};
        view.webview.html = '<h1>fixture view</h1>';
        view.webview.onDidReceiveMessage(m => view.webview.postMessage(m.bytes ? {reversed: Uint8Array.from(m.bytes).reverse(), type: m.bytes.constructor.name} : {echo: m}));
        view.webview.postMessage({hello: 'view'});
      },
    }),
  );
}

module.exports = {activate};
