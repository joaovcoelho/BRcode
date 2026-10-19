/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 *
 * Fixture extension for the vendor extension host (src/sidecar/__tests__/languageFeatures.test.ts).
 *
 * plaintext: completion "<version>|<line text before the cursor>", hover, definition at 1:1.
 * fixture language: completion throws, hover never answers.
 * Diagnostics: a warning on line 3 of <workspace>/a.txt. Output channel "fixture": "hi".
 */

function activate(context) {
  const vscode = require('vscode');
  const plain = {language: 'plaintext'};
  const broken = {language: 'fixture'};
  const out = vscode.window.createOutputChannel('fixture');
  out.appendLine('hi');
  const diags = vscode.languages.createDiagnosticCollection('fixture');
  const root = vscode.workspace.workspaceFolders[0].uri;
  diags.set(vscode.Uri.joinPath(root, 'a.txt'), [
    new vscode.Diagnostic(new vscode.Range(2, 0, 2, 7), 'unexpected token', vscode.DiagnosticSeverity.Warning),
  ]);
  context.subscriptions.push(
    out,
    diags,
    vscode.languages.registerCompletionItemProvider(plain, {
      provideCompletionItems(document, position) {
        const before = document.lineAt(position.line).text.slice(0, position.character);
        const item = new vscode.CompletionItem(`${document.version}|${before}`);
        console.log(`brcode-lang: completion ${item.label}`);
        item.insertText = 'hello';
        return [item];
      },
    }, '.'),
    vscode.languages.registerHoverProvider(plain, {
      provideHover() {
        return new vscode.Hover('**hello** from fixture');
      },
    }),
    vscode.languages.registerDefinitionProvider(plain, {
      provideDefinition(document) {
        return new vscode.Location(document.uri, new vscode.Position(0, 0));
      },
    }),
    vscode.languages.registerCompletionItemProvider(broken, {
      provideCompletionItems() {
        throw new Error('fixture provider failed');
      },
    }),
    vscode.languages.registerHoverProvider(broken, {
      provideHover() {
        return new Promise(() => {});
      },
    }),
  );
}

function deactivate() {}

module.exports = {activate, deactivate};
