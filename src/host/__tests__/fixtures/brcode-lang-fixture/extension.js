/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 *
 * Fixture extension for the vendor extension host (src/sidecar/__tests__/languageFeatures.test.ts).
 *
 * plaintext: completion "<version>|<line text before the cursor>", hover, definition at 1:1.
 * fixture language: completion throws, hover never answers.
 * references and workspace symbols; command fixture.api runs the vscode.execute*Provider commands on a.txt.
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
    vscode.languages.registerReferenceProvider(plain, {
      provideReferences(document) {
        return [new vscode.Location(document.uri, new vscode.Range(0, 0, 0, 3))];
      },
    }),
    vscode.languages.registerWorkspaceSymbolProvider({
      provideWorkspaceSymbols(query) {
        return [new vscode.SymbolInformation(`sym:${query}`, vscode.SymbolKind.Function, 'cont', new vscode.Location(vscode.Uri.joinPath(root, 'a.txt'), new vscode.Range(1, 0, 1, 2)))];
      },
    }),
    vscode.commands.registerCommand('fixture.api', async () => {
      const uri = vscode.Uri.joinPath(root, 'a.txt');
      const at = new vscode.Position(0, 0);
      const run = (name, ...args) => vscode.commands.executeCommand(name, ...args);
      return JSON.parse(JSON.stringify({
        references: await run('vscode.executeReferenceProvider', uri, at),
        symbols: await run('vscode.executeWorkspaceSymbolProvider', 'q'),
        noSymbols: await run('vscode.executeWorkspaceSymbolProvider', ''),
        definitions: await run('vscode.executeDefinitionProvider', uri, at),
        hovers: (await run('vscode.executeHoverProvider', uri, at)).map(h => h.contents.map(c => c.value)),
      }));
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
