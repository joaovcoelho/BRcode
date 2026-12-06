/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/// <reference types="node" />

export {};

// The vendor TS does not load under the RN Jest preset: the modules features.ts needs are faked.
jest.mock('../../../vendor/vscode/src/vs/base/common/uri', () => ({
  URI: {revive: (u: unknown) => u, parse: (raw: string) => ({scheme: 'file', path: raw, toString: () => raw})},
}));
jest.mock('../../../vendor/vscode/src/vs/base/common/cancellation', () => ({CancellationToken: {None: {}}}));
jest.mock('../../../vendor/vscode/src/vs/editor/common/languageSelector', () => ({score: () => 0}));
jest.mock('../../../vendor/vscode/src/vs/workbench/api/common/extHost.protocol', () => ({
  ExtHostContext: {ExtHostLanguageFeatures: 'lf', ExtHostDocumentsAndEditors: 'docs', ExtHostExtensionService: 'svc', ExtHostDocuments: 'docs'},
}));

// The encoded buffer is faked as the object decode would return.
jest.mock('../../../vendor/vscode/src/vs/editor/common/services/semanticTokensDto', () => ({
  decodeSemanticTokensDto: (buffer: unknown) => buffer,
}));

type Features = {
  featureHandlers: (emit: (msg: Record<string, unknown>) => void) => Record<string, (...args: any[]) => unknown>;
  isFeatureRequest: (name: string) => boolean;
  isMirrored: (raw: string) => boolean;
  provide: (
    rpc: unknown,
    name: string,
    args: Record<string, unknown>,
    applyEdit?: (edit: unknown) => Promise<boolean>,
    runCommand?: (id: string, args: unknown[]) => Promise<unknown>,
  ) => Promise<unknown>;
};

const P = 'MainThreadLanguageFeatures.';
const TS = [{language: 'typescript', scheme: 'file'}];
const range = {startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 4};
// The faked URI.revive returns its argument, so a location uri carries its own toString.
const here = {toString: () => 'file:///w/a.ts'};
const elsewhere = {toString: () => 'file:///w/b.ts'};

function setup() {
  let features!: Features;
  jest.isolateModules(() => {
    features = require('../features') as Features;
  });
  const emit = jest.fn();
  const handlers = features.featureHandlers(emit);
  const lf: Record<string, jest.Mock> = {
    $provideDocumentFormattingEdits: jest.fn(async () => [{range, text: 'fmt'}]),
    $provideDocumentRangeFormattingEdits: jest.fn(async () => [{range, text: 'rng'}]),
    $provideOnTypeFormattingEdits: jest.fn(async () => [{range, text: 'typed'}]),
    $provideRenameEdits: jest.fn(async () => ({edits: [{resource: {path: 'b.ts'}, textEdit: {range, text: 'next'}}]})),
    $resolveRenameLocation: jest.fn(async () => ({range, text: 'old'})),
    $provideSignatureHelp: jest.fn(async () => ({id: 7, signatures: [{label: 'f(a)', parameters: []}], activeSignature: 0, activeParameter: 0})),
    $releaseSignatureHelp: jest.fn(),
    $provideCodeActions: jest.fn(async () => ({
      cacheId: 3,
      actions: [
        {cacheId: [3, 0], title: 'Fix it', kind: 'quickfix', isPreferred: true, diagnostics: [{message: 'bad'}], edit: {edits: [{resource: {path: 'a.ts'}}]}},
        {cacheId: [3, 1], title: 'Extract', kind: 'refactor.extract', disabled: 'nothing selected'},
        {title: 'Old command', command: {id: 'ext.old', title: 'Old command', arguments: ['x']}},
      ],
    })),
    $resolveCodeAction: jest.fn(async () => ({edit: {edits: ['resolved']}, command: {id: 'ext.after', title: 'After'}})),
    $releaseCodeActions: jest.fn(),
    $provideReferences: jest.fn(async () => [
      {uri: here, range},
      {uri: elsewhere, range},
    ]),
    $provideDocumentHighlights: jest.fn(async () => [{range, kind: 2}]),
    $provideDocumentSymbols: jest.fn(async () => [
      {name: 'Outer', detail: '', kind: 4, tags: [], range, selectionRange: range, children: [{name: 'inner', detail: 'x', kind: 5, tags: [1], range, selectionRange: range}]},
    ]),
    $provideFoldingRanges: jest.fn(async () => [{start: 3, end: 7, kind: {value: 'comment'}}, {start: 9, end: 12}]),
    $provideDocumentLinks: jest.fn(async () => ({
      cacheId: 4,
      links: [{range, url: {toString: (): string => 'https://example.com'}}, {range, url: 'https://plain.example'}, {range}],
    })),
    $releaseDocumentLinks: jest.fn(),
    $provideInlayHints: jest.fn(async () => ({
      cacheId: 5,
      hints: [
        {label: ': number', position: {lineNumber: 1, column: 4}, kind: 1, paddingLeft: true, cacheId: [5, 0]},
        {label: [{label: 'a'}, {label: 'b', command: {id: 'ext.hint', title: 'x'}}], position: {lineNumber: 1, column: 2}, tooltip: 'tip', cacheId: [5, 1]},
      ],
    })),
    $releaseInlayHints: jest.fn(),
    $provideCodeLenses: jest.fn(async () => ({
      cacheId: 6,
      lenses: [
        {cacheId: [6, 0], range, command: {id: 'ext.refs', title: '2 references', arguments: ['a']}},
        {cacheId: [6, 1], range},
      ],
    })),
    $resolveCodeLens: jest.fn(async () => ({cacheId: [6, 1], range, command: {id: 'ext.run', title: 'Run', arguments: [7]}})),
    $releaseCodeLenses: jest.fn(),
    $provideSelectionRanges: jest.fn(async () => [[{range}, {range: {...range, endColumn: 9}}]]),
    $provideInlineCompletions: jest.fn(async () => ({
      pid: 8,
      languageId: 'typescript',
      items: [
        {pid: 8, idx: 0, insertText: 'ghost()', range, command: {id: 'ext.accepted', title: '', arguments: ['a']}},
        {pid: 8, idx: 1, insertText: {snippet: 'for (${1})'}},
        {pid: 8, idx: 2, insertText: undefined},
      ],
    })),
    $freeInlineCompletionsList: jest.fn(),
    $provideDocumentSemanticTokens: jest.fn(async () => ({id: 3, type: 'full', data: new Uint32Array([0, 0, 3, 1, 0, 1, 2, 4, 2, 1])})),
    $releaseDocumentSemanticTokens: jest.fn(),
    $provideWorkspaceSymbols: jest.fn(async () => ({
      cacheId: 9,
      symbols: [{cacheId: 1, name: 'Widget', containerName: 'ui', kind: 4, tags: [], location: {uri: elsewhere, range: {...range, startLineNumber: 12}}}],
    })),
    $releaseWorkspaceSymbols: jest.fn(),
  };
  const stub = new Proxy({}, {get: () => jest.fn()});
  const rpc = {getProxy: (id: string) => (id === 'lf' ? lf : stub)};
  const ask = (
    name: string,
    args: Record<string, unknown> = {},
    applyEdit?: (edit: unknown) => Promise<boolean>,
    runCommand?: (id: string, args: unknown[]) => Promise<unknown>,
  ) => features.provide(rpc, name, {uri: 'file:///w/a.ts', line: 1, column: 2, text: 'abc', versionId: 1, ...args}, applyEdit, runCommand);
  return {features, handlers, emit, lf, ask};
}

const lastProviders = (emit: jest.Mock) => emit.mock.calls.at(-1)?.[0];

describe('provider registration', () => {
  test('each kind announces the full list with its languages and trigger characters', () => {
    const {handlers, emit} = setup();
    handlers[`${P}$registerDocumentFormattingSupport`](1, TS, {}, 'x');
    handlers[`${P}$registerRangeFormattingSupport`](2, [{pattern: '**/*.x'}], {}, 'x', false);
    handlers[`${P}$registerOnTypeFormattingSupport`](3, TS, [';', '}'], {});
    handlers[`${P}$registerRenameSupport`](4, TS, true);
    handlers[`${P}$registerSignatureHelpProvider`](5, TS, {triggerCharacters: ['('], retriggerCharacters: [',']});
    expect(lastProviders(emit)).toEqual({
      type: 'providers',
      items: [
        {handle: 1, kind: 'formatDocument', languages: ['typescript']},
        {handle: 2, kind: 'formatRange', languages: ['*']},
        {handle: 3, kind: 'formatOnType', languages: ['typescript'], triggers: [';', '}']},
        {handle: 4, kind: 'rename', languages: ['typescript']},
        {handle: 5, kind: 'signatureHelp', languages: ['typescript'], triggers: ['('], retriggers: [',']},
      ],
    });
  });

  test('unregister drops the provider from the list; other kinds stay silent', () => {
    const {handlers, emit} = setup();
    handlers[`${P}$registerHoverProvider`](9, TS);
    expect(emit).not.toHaveBeenCalled();
    handlers[`${P}$registerRenameSupport`](4, TS, false);
    handlers[`${P}$unregister`](4);
    expect(lastProviders(emit)).toEqual({type: 'providers', items: []});
    handlers[`${P}$unregister`](9);
    expect(emit).toHaveBeenCalledTimes(2);
  });

  test('the new requests are feature requests', () => {
    const {features} = setup();
    for (const name of ['provideDocumentFormattingEdits', 'provideDocumentRangeFormattingEdits', 'provideOnTypeFormattingEdits', 'provideRenameEdits', 'resolveRenameLocation', 'provideSignatureHelp', 'provideCodeActions', 'applyCodeAction', 'releaseCodeActions', 'provideReferences', 'provideDocumentHighlights', 'provideDocumentSymbols', 'provideFoldingRanges', 'provideDocumentLinks', 'provideInlayHints', 'provideCodeLenses', 'resolveCodeLens', 'runCodeLens', 'releaseCodeLenses', 'provideSelectionRanges', 'provideInlineCompletions', 'runInlineCompletion', 'releaseInlineCompletions', 'provideDocumentSemanticTokens']) {
      expect(features.isFeatureRequest(name)).toBe(true);
    }
  });
});

describe('formatting', () => {
  test('document formatting asks the provider with the Monaco options and answers its edits', async () => {
    const {handlers, lf, ask} = setup();
    handlers[`${P}$registerDocumentFormattingSupport`](1, TS);
    await expect(ask('provideDocumentFormattingEdits', {handle: 1, options: {tabSize: 2, insertSpaces: false}})).resolves.toEqual([{range, text: 'fmt'}]);
    expect(lf.$provideDocumentFormattingEdits.mock.calls[0].slice(0, 3)).toEqual([1, expect.anything(), {tabSize: 2, insertSpaces: false}]);
  });

  test('range formatting passes the range through', async () => {
    const {handlers, lf, ask} = setup();
    handlers[`${P}$registerRangeFormattingSupport`](2, TS, {}, 'x', false);
    await expect(ask('provideDocumentRangeFormattingEdits', {handle: 2, range, options: {tabSize: 4, insertSpaces: true}})).resolves.toEqual([{range, text: 'rng'}]);
    expect(lf.$provideDocumentRangeFormattingEdits.mock.calls[0][2]).toBe(range);
  });

  test('on-type formatting passes the 1-based position and the typed character', async () => {
    const {handlers, lf, ask} = setup();
    handlers[`${P}$registerOnTypeFormattingSupport`](3, TS, [';']);
    await expect(ask('provideOnTypeFormattingEdits', {handle: 3, ch: ';', options: {tabSize: 4, insertSpaces: true}})).resolves.toEqual([{range, text: 'typed'}]);
    expect(lf.$provideOnTypeFormattingEdits.mock.calls[0].slice(2, 4)).toEqual([{lineNumber: 1, column: 2}, ';']);
  });

  test('formatting falls back to default options and answers null for an unknown, unregistered or other-kind handle', async () => {
    const {handlers, lf, ask} = setup();
    handlers[`${P}$registerDocumentFormattingSupport`](1, TS);
    await ask('provideDocumentFormattingEdits', {handle: 1});
    expect(lf.$provideDocumentFormattingEdits.mock.calls[0][2]).toEqual({tabSize: 4, insertSpaces: true});
    await expect(ask('provideDocumentFormattingEdits', {handle: 99})).resolves.toBeNull();
    await expect(ask('provideDocumentRangeFormattingEdits', {handle: 1, range})).resolves.toBeNull();
    await expect(ask('provideDocumentFormattingEdits', {})).resolves.toBeNull();
    handlers[`${P}$unregister`](1);
    await expect(ask('provideDocumentFormattingEdits', {handle: 1})).resolves.toBeNull();
  });

  test('a throwing formatter answers null', async () => {
    const {handlers, lf, ask} = setup();
    handlers[`${P}$registerDocumentFormattingSupport`](1, TS);
    lf.$provideDocumentFormattingEdits.mockRejectedValue(new Error('boom'));
    await expect(ask('provideDocumentFormattingEdits', {handle: 1})).resolves.toBeNull();
  });
});

describe('rename', () => {
  test('the edit goes through the bulk edit service and Monaco is left nothing to apply', async () => {
    const {handlers, lf, ask} = setup();
    const applyEdit = jest.fn(async () => true);
    handlers[`${P}$registerRenameSupport`](4, TS, true);
    await expect(ask('provideRenameEdits', {handle: 4, newName: 'next'}, applyEdit)).resolves.toEqual({edits: []});
    expect(lf.$provideRenameEdits.mock.calls[0].slice(0, 4)[2]).toEqual({lineNumber: 1, column: 2});
    expect(lf.$provideRenameEdits.mock.calls[0][3]).toBe('next');
    expect(applyEdit).toHaveBeenCalledWith({edits: [{resource: {path: 'b.ts'}, textEdit: {range, text: 'next'}}]});
  });

  test('a rename the service cannot apply, or a provider rejection, reaches Monaco as a reason', async () => {
    const {handlers, lf, ask} = setup();
    handlers[`${P}$registerRenameSupport`](4, TS, false);
    await expect(ask('provideRenameEdits', {handle: 4, newName: 'n'}, jest.fn(async () => false))).resolves.toEqual({
      edits: [],
      rejectReason: 'The rename could not be applied.',
    });
    await expect(ask('provideRenameEdits', {handle: 4, newName: 'n'}, jest.fn(async () => Promise.reject(new Error('disk'))))).resolves.toEqual({
      edits: [],
      rejectReason: 'The rename could not be applied.',
    });
    lf.$provideRenameEdits.mockResolvedValue({edits: undefined, rejectReason: 'not a symbol'});
    const applyEdit = jest.fn();
    await expect(ask('provideRenameEdits', {handle: 4, newName: 'n'}, applyEdit)).resolves.toEqual({edits: [], rejectReason: 'not a symbol'});
    expect(applyEdit).not.toHaveBeenCalled();
    lf.$provideRenameEdits.mockResolvedValue(undefined);
    await expect(ask('provideRenameEdits', {handle: 4, newName: 'n'}, applyEdit)).resolves.toBeNull();
  });

  test('the rename location is asked only of a provider that resolves it', async () => {
    const {handlers, lf, ask} = setup();
    handlers[`${P}$registerRenameSupport`](4, TS, true);
    handlers[`${P}$registerRenameSupport`](5, TS, false);
    await expect(ask('resolveRenameLocation', {handle: 4})).resolves.toEqual({range, text: 'old'});
    await expect(ask('resolveRenameLocation', {handle: 5})).resolves.toBeNull();
    expect(lf.$resolveRenameLocation).toHaveBeenCalledTimes(1);
  });
});

describe('signature help', () => {
  const invoke = {triggerKind: 1, isRetrigger: false};

  test('the help goes back without its cache id', async () => {
    const {handlers, lf, ask} = setup();
    handlers[`${P}$registerSignatureHelpProvider`](5, TS, {triggerCharacters: ['('], retriggerCharacters: [',']});
    await expect(ask('provideSignatureHelp', {handle: 5, context: invoke})).resolves.toEqual({
      signatures: [{label: 'f(a)', parameters: []}],
      activeSignature: 0,
      activeParameter: 0,
    });
    expect(lf.$provideSignatureHelp.mock.calls[0][3]).toEqual({triggerKind: 1, triggerCharacter: undefined, isRetrigger: false, activeSignatureHelp: undefined});
  });

  test('a retrigger passes the previous help as the active one and releases it', async () => {
    const {handlers, lf, ask} = setup();
    handlers[`${P}$registerSignatureHelpProvider`](5, TS, {triggerCharacters: ['('], retriggerCharacters: [',']});
    await ask('provideSignatureHelp', {handle: 5, context: invoke});
    lf.$provideSignatureHelp.mockResolvedValue({id: 8, signatures: [], activeSignature: 0, activeParameter: 1});
    await ask('provideSignatureHelp', {handle: 5, context: {triggerKind: 2, triggerCharacter: ',', isRetrigger: true}});
    expect(lf.$provideSignatureHelp.mock.calls[1][3].activeSignatureHelp).toMatchObject({id: 7});
    expect(lf.$releaseSignatureHelp).toHaveBeenCalledWith(5, 7);
  });

  test('no help answers null and releases the last one; a handle of another kind is not asked', async () => {
    const {handlers, lf, ask} = setup();
    handlers[`${P}$registerSignatureHelpProvider`](5, TS, {triggerCharacters: [], retriggerCharacters: []});
    handlers[`${P}$registerRenameSupport`](4, TS, false);
    await ask('provideSignatureHelp', {handle: 5, context: invoke});
    lf.$provideSignatureHelp.mockResolvedValue(undefined);
    await expect(ask('provideSignatureHelp', {handle: 5, context: invoke})).resolves.toBeNull();
    expect(lf.$releaseSignatureHelp).toHaveBeenCalledWith(5, 7);
    await expect(ask('provideSignatureHelp', {handle: 4, context: invoke})).resolves.toBeNull();
    expect(lf.$provideSignatureHelp).toHaveBeenCalledTimes(2);
  });
});

describe('code actions', () => {
  const META = {providedKinds: ['quickfix', 'refactor']};
  const codeContext = {only: 'quickfix', trigger: 1};

  test('registering announces the provider with the kinds it provides', () => {
    const {handlers, emit} = setup();
    handlers[`${P}$registerCodeActionSupport`](6, TS, META, 'Ext', 'pub.ext', true);
    handlers[`${P}$registerCodeActionSupport`](7, TS, {}, 'Ext', 'pub.ext', false);
    expect(lastProviders(emit).items).toEqual([
      {handle: 6, kind: 'codeAction', languages: ['typescript'], kinds: ['quickfix', 'refactor']},
      {handle: 7, kind: 'codeAction', languages: ['typescript']},
    ]);
  });

  test('providing passes the range and context and answers Monaco-shaped actions without edits or commands', async () => {
    const {handlers, lf, ask} = setup();
    handlers[`${P}$registerCodeActionSupport`](6, TS, META, 'Ext', 'pub.ext', true);
    const result = (await ask('provideCodeActions', {handle: 6, range, codeContext})) as {cacheId: number; actions: Record<string, unknown>[]};
    expect(lf.$provideCodeActions.mock.calls[0].slice(0, 5)).toEqual([6, expect.anything(), range, codeContext, expect.anything()]);
    expect(result).toEqual({
      cacheId: 3,
      actions: [
        {cacheId: [3, 0], title: 'Fix it', kind: 'quickfix', isPreferred: true, diagnostics: [{message: 'bad'}]},
        {cacheId: [3, 1], title: 'Extract', kind: 'refactor.extract', disabled: 'nothing selected'},
        {title: 'Old command'},
      ],
    });
  });

  test('a failing, empty or other-kind provider answers null', async () => {
    const {handlers, lf, ask} = setup();
    handlers[`${P}$registerCodeActionSupport`](6, TS, META, 'Ext', 'pub.ext', false);
    handlers[`${P}$registerRenameSupport`](4, TS, false);
    lf.$provideCodeActions.mockRejectedValueOnce(new Error('boom'));
    await expect(ask('provideCodeActions', {handle: 6, range, codeContext})).resolves.toBeNull();
    lf.$provideCodeActions.mockResolvedValueOnce(undefined);
    await expect(ask('provideCodeActions', {handle: 6, range, codeContext})).resolves.toBeNull();
    await expect(ask('provideCodeActions', {handle: 4, range, codeContext})).resolves.toBeNull();
    expect(lf.$provideCodeActions).toHaveBeenCalledTimes(2);
  });

  test('applying resolves an action without an edit, then applies the edit, then runs the command', async () => {
    const {handlers, lf, ask} = setup();
    const order: string[] = [];
    lf.$resolveCodeAction.mockImplementation(async () => {
      order.push('resolve');
      return {edit: {edits: ['resolved']}, command: {id: 'ext.after', title: 'After', arguments: [1]}};
    });
    const applyEdit = jest.fn(async () => (order.push('edit'), true));
    const runCommand = jest.fn(async () => order.push('command'));
    handlers[`${P}$registerCodeActionSupport`](6, TS, META, 'Ext', 'pub.ext', true);
    await ask('provideCodeActions', {handle: 6, range, codeContext});
    await expect(ask('applyCodeAction', {handle: 6, cacheId: 3, index: 1}, applyEdit, runCommand)).resolves.toBe(true);
    expect(order).toEqual(['resolve', 'edit', 'command']);
    expect(lf.$resolveCodeAction.mock.calls[0].slice(0, 2)).toEqual([6, [3, 1]]);
    expect(applyEdit).toHaveBeenCalledWith({edits: ['resolved']});
    expect(runCommand).toHaveBeenCalledWith('ext.after', [1]);
  });

  test('an action that already has its edit is not resolved; an old-style command runs with its arguments', async () => {
    const {handlers, lf, ask} = setup();
    const applyEdit = jest.fn(async () => true);
    const runCommand = jest.fn(async () => undefined);
    handlers[`${P}$registerCodeActionSupport`](6, TS, META, 'Ext', 'pub.ext', true);
    await ask('provideCodeActions', {handle: 6, range, codeContext});
    await expect(ask('applyCodeAction', {handle: 6, cacheId: 3, index: 0}, applyEdit, runCommand)).resolves.toBe(true);
    expect(applyEdit).toHaveBeenCalledWith({edits: [{resource: {path: 'a.ts'}}]});
    expect(runCommand).not.toHaveBeenCalled();
    await expect(ask('applyCodeAction', {handle: 6, cacheId: 3, index: 2}, applyEdit, runCommand)).resolves.toBe(true);
    expect(runCommand).toHaveBeenCalledWith('ext.old', ['x']);
    expect(lf.$resolveCodeAction).not.toHaveBeenCalled();
  });

  test('a failed edit skips the command; a failed command or an unknown action answers false', async () => {
    const {handlers, ask} = setup();
    const runCommand = jest.fn(async () => Promise.reject(new Error('boom')));
    handlers[`${P}$registerCodeActionSupport`](6, TS, META, 'Ext', 'pub.ext', false);
    await ask('provideCodeActions', {handle: 6, range, codeContext});
    await expect(ask('applyCodeAction', {handle: 6, cacheId: 3, index: 0}, jest.fn(async () => false), runCommand)).resolves.toBe(false);
    await expect(ask('applyCodeAction', {handle: 6, cacheId: 3, index: 2}, undefined, runCommand)).resolves.toBe(false);
    expect(runCommand).toHaveBeenCalledTimes(1);
    await expect(ask('applyCodeAction', {handle: 6, cacheId: 3, index: 9})).resolves.toBe(false);
  });

  test('releasing frees the host cache and forgets the list', async () => {
    const {handlers, lf, ask} = setup();
    handlers[`${P}$registerCodeActionSupport`](6, TS, META, 'Ext', 'pub.ext', false);
    await ask('provideCodeActions', {handle: 6, range, codeContext});
    await expect(ask('releaseCodeActions', {handle: 6, cacheId: 3})).resolves.toBeNull();
    expect(lf.$releaseCodeActions).toHaveBeenCalledWith(6, 3);
    await expect(ask('applyCodeAction', {handle: 6, cacheId: 3, index: 0})).resolves.toBe(false);
  });
});

describe('references and document highlights', () => {
  test('registering announces both kinds with their languages', () => {
    const {handlers, emit} = setup();
    handlers[`${P}$registerReferenceSupport`](8, TS);
    handlers[`${P}$registerDocumentHighlightProvider`](9, TS);
    expect(lastProviders(emit).items).toEqual([
      {handle: 8, kind: 'references', languages: ['typescript']},
      {handle: 9, kind: 'documentHighlight', languages: ['typescript']},
    ]);
  });

  test('references pass the position and declaration flag and keep only locations in the document', async () => {
    const {handlers, lf, ask} = setup();
    handlers[`${P}$registerReferenceSupport`](8, TS);
    await expect(ask('provideReferences', {handle: 8, includeDeclaration: false})).resolves.toEqual([{range}]);
    expect(lf.$provideReferences.mock.calls[0].slice(2, 4)).toEqual([{lineNumber: 1, column: 2}, {includeDeclaration: false}]);
    await ask('provideReferences', {handle: 8});
    expect(lf.$provideReferences.mock.calls[1][3]).toEqual({includeDeclaration: true});
  });

  test('highlights answer ranges and kinds', async () => {
    const {handlers, lf, ask} = setup();
    handlers[`${P}$registerDocumentHighlightProvider`](9, TS);
    await expect(ask('provideDocumentHighlights', {handle: 9})).resolves.toEqual([{range, kind: 2}]);
    expect(lf.$provideDocumentHighlights.mock.calls[0][2]).toEqual({lineNumber: 1, column: 2});
  });

  test('a failing, empty or other-kind provider answers nothing', async () => {
    const {handlers, lf, ask} = setup();
    handlers[`${P}$registerReferenceSupport`](8, TS);
    handlers[`${P}$registerDocumentHighlightProvider`](9, TS);
    lf.$provideReferences.mockRejectedValueOnce(new Error('boom'));
    await expect(ask('provideReferences', {handle: 8})).resolves.toEqual([]);
    lf.$provideDocumentHighlights.mockResolvedValueOnce(undefined);
    await expect(ask('provideDocumentHighlights', {handle: 9})).resolves.toEqual([]);
    await expect(ask('provideReferences', {handle: 9})).resolves.toBeNull();
    await expect(ask('provideDocumentHighlights', {handle: 8})).resolves.toBeNull();
    await expect(ask('provideReferences', {})).resolves.toBeNull();
  });
});

describe('document symbols', () => {
  test('registering announces the kind with its languages', () => {
    const {handlers, emit} = setup();
    handlers[`${P}$registerDocumentSymbolProvider`](10, TS, 'Ext');
    expect(lastProviders(emit).items).toEqual([{handle: 10, kind: 'documentSymbol', languages: ['typescript']}]);
  });

  test('the symbol tree is answered as the extension host built it', async () => {
    const {handlers, lf, ask} = setup();
    handlers[`${P}$registerDocumentSymbolProvider`](10, TS, 'Ext');
    const tree = (await ask('provideDocumentSymbols', {handle: 10})) as {name: string; children: {name: string; tags: number[]}[]}[];
    expect(tree).toHaveLength(1);
    expect(tree[0]).toMatchObject({name: 'Outer', kind: 4, range, selectionRange: range});
    expect(tree[0].children[0]).toMatchObject({name: 'inner', detail: 'x', tags: [1]});
    expect(lf.$provideDocumentSymbols.mock.calls[0][0]).toBe(10);
  });

  test('a failing, empty or other-kind provider answers nothing', async () => {
    const {handlers, lf, ask} = setup();
    handlers[`${P}$registerDocumentSymbolProvider`](10, TS, 'Ext');
    handlers[`${P}$registerFoldingRangeProvider`](11, TS, 'x.y', undefined);
    lf.$provideDocumentSymbols.mockRejectedValueOnce(new Error('boom'));
    await expect(ask('provideDocumentSymbols', {handle: 10})).resolves.toEqual([]);
    lf.$provideDocumentSymbols.mockResolvedValueOnce(undefined);
    await expect(ask('provideDocumentSymbols', {handle: 10})).resolves.toEqual([]);
    await expect(ask('provideDocumentSymbols', {handle: 11})).resolves.toBeNull();
  });
});

describe('folding ranges', () => {
  test('registering announces the kind, ignoring the extension id and event handle', () => {
    const {handlers, emit} = setup();
    handlers[`${P}$registerFoldingRangeProvider`](11, TS, 'x.y', 5);
    expect(lastProviders(emit).items).toEqual([{handle: 11, kind: 'foldingRange', languages: ['typescript']}]);
  });

  test('the extension host lines are already 1-based and pass through unchanged, with the kind as its value', async () => {
    const {handlers, lf, ask} = setup();
    handlers[`${P}$registerFoldingRangeProvider`](11, TS, 'x.y', undefined);
    await expect(ask('provideFoldingRanges', {handle: 11})).resolves.toEqual([{start: 3, end: 7, kind: 'comment'}, {start: 9, end: 12}]);
    expect(lf.$provideFoldingRanges.mock.calls[0][2]).toEqual({});
  });

  // null keeps Monaco's indentation folding; [] would remove it.
  test('a failing, empty or other-kind provider answers null', async () => {
    const {handlers, lf, ask} = setup();
    handlers[`${P}$registerFoldingRangeProvider`](11, TS, 'x.y', undefined);
    handlers[`${P}$registerDocumentSymbolProvider`](10, TS, 'Ext');
    lf.$provideFoldingRanges.mockRejectedValueOnce(new Error('boom'));
    await expect(ask('provideFoldingRanges', {handle: 11})).resolves.toBeNull();
    lf.$provideFoldingRanges.mockResolvedValueOnce(undefined);
    await expect(ask('provideFoldingRanges', {handle: 11})).resolves.toBeNull();
    await expect(ask('provideFoldingRanges', {handle: 10})).resolves.toBeNull();
  });
});

describe('document links', () => {
  test('registering announces the kind, ignoring the resolve flag', () => {
    const {handlers, emit} = setup();
    handlers[`${P}$registerDocumentLinkProvider`](12, TS, true);
    expect(lastProviders(emit).items).toEqual([{handle: 12, kind: 'documentLink', languages: ['typescript']}]);
  });

  test('links answer range and url string, drop links without a url and release the cache', async () => {
    const {handlers, lf, ask} = setup();
    handlers[`${P}$registerDocumentLinkProvider`](12, TS, true);
    await expect(ask('provideDocumentLinks', {handle: 12})).resolves.toEqual([
      {range, url: 'https://example.com'},
      {range, url: 'https://plain.example'},
    ]);
    expect(lf.$releaseDocumentLinks).toHaveBeenCalledWith(12, 4);
  });

  test('file and command links are dropped: the editor page cannot open them', async () => {
    const {handlers, lf, ask} = setup();
    handlers[`${P}$registerDocumentLinkProvider`](12, TS, false);
    lf.$provideDocumentLinks.mockResolvedValueOnce({links: [{range, url: 'file:///w/b.ts'}, {range, url: 'command:ext.run'}, {range, url: 'mailto:a@b.example'}]});
    await expect(ask('provideDocumentLinks', {handle: 12})).resolves.toEqual([{range, url: 'mailto:a@b.example'}]);
  });

  test('a list without a cache id releases nothing; a failing, empty or other-kind provider answers nothing', async () => {
    const {handlers, lf, ask} = setup();
    handlers[`${P}$registerDocumentLinkProvider`](12, TS, false);
    handlers[`${P}$registerFoldingRangeProvider`](11, TS, 'x.y', undefined);
    lf.$provideDocumentLinks.mockResolvedValueOnce({links: [{range, url: 'https://a.example'}]});
    await expect(ask('provideDocumentLinks', {handle: 12})).resolves.toEqual([{range, url: 'https://a.example'}]);
    expect(lf.$releaseDocumentLinks).not.toHaveBeenCalled();
    lf.$provideDocumentLinks.mockRejectedValueOnce(new Error('boom'));
    await expect(ask('provideDocumentLinks', {handle: 12})).resolves.toEqual([]);
    lf.$provideDocumentLinks.mockResolvedValueOnce(undefined);
    await expect(ask('provideDocumentLinks', {handle: 12})).resolves.toEqual([]);
    await expect(ask('provideDocumentLinks', {handle: 11})).resolves.toBeNull();
  });
});

describe('inlay hints', () => {
  test('registering announces the kind, ignoring the resolve flag and display name', () => {
    const {handlers, emit} = setup();
    handlers[`${P}$registerInlayHintsProvider`](13, TS, true, undefined, 'Ext');
    expect(lastProviders(emit).items).toEqual([{handle: 13, kind: 'inlayHint', languages: ['typescript']}]);
  });

  test('hints answer the label as one string with position and flags, and release the cache', async () => {
    const {handlers, lf, ask} = setup();
    handlers[`${P}$registerInlayHintsProvider`](13, TS, false, undefined, undefined);
    const wanted = {startLineNumber: 1, startColumn: 1, endLineNumber: 9, endColumn: 1};
    await expect(ask('provideInlayHints', {handle: 13, range: wanted})).resolves.toEqual([
      {label: ': number', position: {lineNumber: 1, column: 4}, kind: 1, paddingLeft: true},
      {label: 'ab', position: {lineNumber: 1, column: 2}, tooltip: 'tip'},
    ]);
    expect(lf.$provideInlayHints.mock.calls[0][2]).toBe(wanted);
    expect(lf.$releaseInlayHints).toHaveBeenCalledWith(13, 5);
  });

  test('a failing, empty or other-kind provider answers nothing', async () => {
    const {handlers, lf, ask} = setup();
    handlers[`${P}$registerInlayHintsProvider`](13, TS, false, undefined, undefined);
    handlers[`${P}$registerDocumentLinkProvider`](12, TS, false);
    lf.$provideInlayHints.mockRejectedValueOnce(new Error('boom'));
    await expect(ask('provideInlayHints', {handle: 13})).resolves.toEqual([]);
    lf.$provideInlayHints.mockResolvedValueOnce(undefined);
    await expect(ask('provideInlayHints', {handle: 13})).resolves.toEqual([]);
    await expect(ask('provideInlayHints', {handle: 12})).resolves.toBeNull();
  });
});

describe('code lenses', () => {
  test('registering announces the kind, ignoring the event handle', () => {
    const {handlers, emit} = setup();
    handlers[`${P}$registerCodeLensSupport`](14, TS, undefined);
    expect(lastProviders(emit).items).toEqual([{handle: 14, kind: 'codeLens', languages: ['typescript']}]);
  });

  test('the list answers titles and places only, never the command', async () => {
    const {handlers, ask} = setup();
    handlers[`${P}$registerCodeLensSupport`](14, TS, undefined);
    await expect(ask('provideCodeLenses', {handle: 14})).resolves.toEqual({
      cacheId: 6,
      lenses: [{range, index: 0, title: '2 references'}, {range, index: 1}],
    });
  });

  test('a lens without a command is resolved once and answers its title', async () => {
    const {handlers, lf, ask} = setup();
    handlers[`${P}$registerCodeLensSupport`](14, TS, undefined);
    await ask('provideCodeLenses', {handle: 14});
    await expect(ask('resolveCodeLens', {handle: 14, cacheId: 6, index: 1})).resolves.toEqual({title: 'Run'});
    await expect(ask('resolveCodeLens', {handle: 14, cacheId: 6, index: 1})).resolves.toEqual({title: 'Run'});
    await expect(ask('resolveCodeLens', {handle: 14, cacheId: 6, index: 0})).resolves.toEqual({title: '2 references'});
    expect(lf.$resolveCodeLens).toHaveBeenCalledTimes(1);
  });

  test('a lens the provider cannot resolve answers nothing', async () => {
    const {handlers, lf, ask} = setup();
    handlers[`${P}$registerCodeLensSupport`](14, TS, undefined);
    await ask('provideCodeLenses', {handle: 14});
    lf.$resolveCodeLens.mockResolvedValueOnce(undefined);
    await expect(ask('resolveCodeLens', {handle: 14, cacheId: 6, index: 1})).resolves.toBeNull();
    await expect(ask('resolveCodeLens', {handle: 14, cacheId: 6, index: 9})).resolves.toBeNull();
  });

  test('running a lens runs its extension command with its arguments', async () => {
    const {handlers, ask} = setup();
    handlers[`${P}$registerCodeLensSupport`](14, TS, undefined);
    await ask('provideCodeLenses', {handle: 14});
    const runCommand = jest.fn(async () => undefined);
    await expect(ask('runCodeLens', {handle: 14, cacheId: 6, index: 0}, undefined, runCommand)).resolves.toBe(true);
    expect(runCommand).toHaveBeenCalledWith('ext.refs', ['a']);
    runCommand.mockRejectedValueOnce(new Error('boom'));
    await expect(ask('runCodeLens', {handle: 14, cacheId: 6, index: 0}, undefined, runCommand)).resolves.toBe(false);
    await expect(ask('runCodeLens', {handle: 14, cacheId: 6, index: 1}, undefined, runCommand)).resolves.toBe(false);
    await expect(ask('runCodeLens', {handle: 14, cacheId: 6, index: 0})).resolves.toBe(false);
  });

  test('release forgets the list and tells the extension host; a failing or other-kind provider answers nothing', async () => {
    const {handlers, lf, ask} = setup();
    handlers[`${P}$registerCodeLensSupport`](14, TS, undefined);
    handlers[`${P}$registerDocumentLinkProvider`](12, TS, false);
    await ask('provideCodeLenses', {handle: 14});
    await expect(ask('releaseCodeLenses', {handle: 14, cacheId: 6})).resolves.toBeNull();
    expect(lf.$releaseCodeLenses).toHaveBeenCalledWith(14, 6);
    await expect(ask('runCodeLens', {handle: 14, cacheId: 6, index: 0}, undefined, jest.fn())).resolves.toBeNull();
    lf.$provideCodeLenses.mockRejectedValueOnce(new Error('boom'));
    await expect(ask('provideCodeLenses', {handle: 14})).resolves.toBeNull();
    await expect(ask('provideCodeLenses', {handle: 12})).resolves.toBeNull();
  });

  test('release neither needs nor syncs the buffer it carries, which may be the next file', async () => {
    const {features, handlers, lf, ask} = setup();
    handlers[`${P}$registerCodeLensSupport`](14, TS, undefined);
    await ask('provideCodeLenses', {handle: 14});
    await ask('releaseCodeLenses', {handle: 14, cacheId: 6, uri: 'file:///w/next.ts', text: 'next file text'});
    expect(features.isMirrored('file:///w/next.ts')).toBe(false);
    await ask('releaseCodeLenses', {handle: 14, cacheId: 7, uri: undefined});
    expect(lf.$releaseCodeLenses).toHaveBeenLastCalledWith(14, 7);
  });
});

describe('inline completions', () => {
  test('registering announces the kind, ignoring the metadata', () => {
    const {handlers, emit} = setup();
    handlers[`${P}$registerInlineCompletionsSupport`](16, TS, true, 'pub.ext', '1.0.0', undefined, [], 'Ext', undefined, []);
    expect(lastProviders(emit).items).toEqual([{handle: 16, kind: 'inlineCompletion', languages: ['typescript']}]);
  });

  test('the list answers text, range and a command flag only, and the context reaches the provider', async () => {
    const {handlers, lf, ask} = setup();
    handlers[`${P}$registerInlineCompletionsSupport`](16, TS, true, 'pub.ext', '1.0.0', undefined, [], 'Ext', undefined, []);
    const selectedSuggestionInfo = {range, text: 'ghost'};
    await expect(ask('provideInlineCompletions', {handle: 16, inline: {triggerKind: 1, selectedSuggestionInfo}})).resolves.toEqual({
      pid: 8,
      items: [
        {insertText: 'ghost()', index: 0, range, hasCommand: true},
        {insertText: {snippet: 'for (${1})'}, index: 1},
      ],
    });
    expect(lf.$provideInlineCompletions.mock.calls[0][3]).toMatchObject({triggerKind: 1, selectedSuggestionInfo, includeInlineCompletions: true, includeInlineEdits: false});
  });

  test('accepting an item runs its extension command with its arguments', async () => {
    const {handlers, ask} = setup();
    handlers[`${P}$registerInlineCompletionsSupport`](16, TS, true, 'pub.ext', '1.0.0', undefined, [], 'Ext', undefined, []);
    await ask('provideInlineCompletions', {handle: 16});
    const runCommand = jest.fn(async () => undefined);
    await expect(ask('runInlineCompletion', {handle: 16, pid: 8, index: 0}, undefined, runCommand)).resolves.toBe(true);
    expect(runCommand).toHaveBeenCalledWith('ext.accepted', ['a']);
    runCommand.mockRejectedValueOnce(new Error('boom'));
    await expect(ask('runInlineCompletion', {handle: 16, pid: 8, index: 0}, undefined, runCommand)).resolves.toBe(false);
    await expect(ask('runInlineCompletion', {handle: 16, pid: 8, index: 1}, undefined, runCommand)).resolves.toBe(false);
    await expect(ask('runInlineCompletion', {handle: 16, pid: 8, index: 0})).resolves.toBe(false);
  });

  test('release forgets the list and tells the extension host why; a failing or other-kind provider answers nothing', async () => {
    const {features, handlers, lf, ask} = setup();
    handlers[`${P}$registerInlineCompletionsSupport`](16, TS, true, 'pub.ext', '1.0.0', undefined, [], 'Ext', undefined, []);
    handlers[`${P}$registerDocumentLinkProvider`](12, TS, false);
    await ask('provideInlineCompletions', {handle: 16});
    await expect(ask('releaseInlineCompletions', {handle: 16, pid: 8, reason: {kind: 'notTaken'}})).resolves.toBeNull();
    expect(lf.$freeInlineCompletionsList).toHaveBeenCalledWith(16, 8, {kind: 'notTaken'});
    // Monaco drops the list while it loads the next file: that file's buffer is not synced, and no buffer is needed.
    await ask('releaseInlineCompletions', {handle: 16, pid: 9, reason: {kind: 'notTaken'}, uri: 'file:///w/next.ts', text: 'next'});
    expect(features.isMirrored('file:///w/next.ts')).toBe(false);
    await ask('releaseInlineCompletions', {handle: 16, pid: 10, reason: {kind: 'notTaken'}, uri: undefined});
    expect(lf.$freeInlineCompletionsList).toHaveBeenLastCalledWith(16, 10, {kind: 'notTaken'});
    await expect(ask('runInlineCompletion', {handle: 16, pid: 8, index: 0}, undefined, jest.fn())).resolves.toBe(false);
    lf.$provideInlineCompletions.mockRejectedValueOnce(new Error('boom'));
    await expect(ask('provideInlineCompletions', {handle: 16})).resolves.toBeNull();
    lf.$provideInlineCompletions.mockResolvedValueOnce(undefined);
    await expect(ask('provideInlineCompletions', {handle: 16})).resolves.toBeNull();
    await expect(ask('provideInlineCompletions', {handle: 12})).resolves.toBeNull();
  });
});

describe('semantic tokens', () => {
  const legend = {tokenTypes: ['variable', 'function'], tokenModifiers: ['declaration']};

  test('registering announces the kind with the legend', () => {
    const {handlers, emit} = setup();
    handlers[`${P}$registerDocumentSemanticTokensProvider`](17, TS, legend, undefined);
    expect(lastProviders(emit).items).toEqual([{handle: 17, kind: 'semanticTokens', languages: ['typescript'], legend}]);
  });

  test('the full result answers its numbers and the host result id is released', async () => {
    const {handlers, lf, ask} = setup();
    handlers[`${P}$registerDocumentSemanticTokensProvider`](17, TS, legend, undefined);
    await expect(ask('provideDocumentSemanticTokens', {handle: 17})).resolves.toEqual({data: [0, 0, 3, 1, 0, 1, 2, 4, 2, 1]});
    expect(lf.$provideDocumentSemanticTokens.mock.calls[0][2]).toBe(0);
    expect(lf.$releaseDocumentSemanticTokens).toHaveBeenCalledWith(17, 3);
  });

  test('a delta, a failing, an empty or an other-kind provider answers nothing', async () => {
    const {handlers, lf, ask} = setup();
    handlers[`${P}$registerDocumentSemanticTokensProvider`](17, TS, legend, undefined);
    handlers[`${P}$registerDocumentLinkProvider`](12, TS, false);
    lf.$provideDocumentSemanticTokens.mockResolvedValueOnce({id: 4, type: 'delta', deltas: []});
    await expect(ask('provideDocumentSemanticTokens', {handle: 17})).resolves.toBeNull();
    lf.$provideDocumentSemanticTokens.mockRejectedValueOnce(new Error('boom'));
    await expect(ask('provideDocumentSemanticTokens', {handle: 17})).resolves.toBeNull();
    lf.$provideDocumentSemanticTokens.mockResolvedValueOnce(null);
    await expect(ask('provideDocumentSemanticTokens', {handle: 17})).resolves.toBeNull();
    await expect(ask('provideDocumentSemanticTokens', {handle: 12})).resolves.toBeNull();
  });
});

describe('selection ranges', () => {
  test('registering announces the kind', () => {
    const {handlers, emit} = setup();
    handlers[`${P}$registerSelectionRangeProvider`](15, TS);
    expect(lastProviders(emit).items).toEqual([{handle: 15, kind: 'selectionRange', languages: ['typescript']}]);
  });

  test('the positions go to the provider and its ranges answer as built', async () => {
    const {handlers, lf, ask} = setup();
    handlers[`${P}$registerSelectionRangeProvider`](15, TS);
    const positions = [{lineNumber: 1, column: 2}];
    await expect(ask('provideSelectionRanges', {handle: 15, positions})).resolves.toEqual([[{range}, {range: {...range, endColumn: 9}}]]);
    expect(lf.$provideSelectionRanges.mock.calls[0][2]).toBe(positions);
  });

  test('a failing, empty or other-kind provider answers nothing', async () => {
    const {handlers, lf, ask} = setup();
    handlers[`${P}$registerSelectionRangeProvider`](15, TS);
    handlers[`${P}$registerDocumentLinkProvider`](12, TS, false);
    lf.$provideSelectionRanges.mockRejectedValueOnce(new Error('boom'));
    await expect(ask('provideSelectionRanges', {handle: 15, positions: []})).resolves.toEqual([]);
    lf.$provideSelectionRanges.mockResolvedValueOnce(undefined);
    await expect(ask('provideSelectionRanges', {handle: 15})).resolves.toEqual([]);
    await expect(ask('provideSelectionRanges', {handle: 12})).resolves.toBeNull();
  });
});

describe('workspace symbols', () => {
  test('every registered navigate provider is asked and its symbols answer as name, container, uri and line', async () => {
    const {handlers, lf, ask} = setup();
    handlers[`${P}$registerNavigateTypeSupport`](20, {});
    await expect(ask('provideWorkspaceSymbols', {query: 'wid', uri: undefined})).resolves.toEqual([
      {name: 'Widget', containerName: 'ui', uri: 'file:///w/b.ts', line: 12},
    ]);
    expect(lf.$provideWorkspaceSymbols.mock.calls[0].slice(0, 2)).toEqual([20, 'wid']);
    expect(lf.$releaseWorkspaceSymbols).toHaveBeenCalledWith(20, 9);
  });

  test('no provider answers an empty list', async () => {
    const {ask} = setup();
    await expect(ask('provideWorkspaceSymbols', {query: 'wid'})).resolves.toEqual([]);
  });
});
