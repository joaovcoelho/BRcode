/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 *
 * Fixture EH extension. Loaded by eh-bootstrap on the Node sidecar, not Hermes.
 *
 * Completions: insertText "hello"
 * Hover: "**hello** from fixture"
 * Definition: line 1 of the current buffer
 * Format: replace document with "formatted\n"
 * Diagnostics: unexpected token at line 3
 * Output: "hello from fixture"
 */

function activate(context) {
  const vscode = require('vscode');
  const sel = {scheme: 'file', language: 'fixture'};
  const out = vscode.window.createOutputChannel('fixture');
  out.appendLine('hello from fixture');
  const diags = vscode.languages.createDiagnosticCollection('fixture');
  diags.set(
    vscode.Uri.parse('file:///tmp/a.fixture'),
    [
      new vscode.Diagnostic(
        new vscode.Range(new vscode.Position(2, 0), new vscode.Position(2, 7)),
        'unexpected token',
      ),
    ],
  );
  context.subscriptions.push(
    vscode.languages.registerCompletionItemProvider(sel, {
      provideCompletionItems() {
        const item = new vscode.CompletionItem('hello');
        item.insertText = 'hello';
        return [item];
      },
    }),
    vscode.languages.registerHoverProvider(sel, {
      provideHover() {
        return new vscode.Hover('**hello** from fixture');
      },
    }),
    vscode.languages.registerDefinitionProvider(sel, {
      provideDefinition(document) {
        return new vscode.Location(document.uri, new vscode.Position(0, 0));
      },
    }),
    vscode.languages.registerDocumentFormattingEditProvider(sel, {
      provideDocumentFormattingEdits(document) {
        const last = document.lineAt(document.lineCount - 1).range.end;
        return [
          vscode.TextEdit.replace(new vscode.Range(new vscode.Position(0, 0), last), 'formatted\n'),
        ];
      },
    }),
  );
}

function deactivate() {}

module.exports = {activate, deactivate};
