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

type Features = {
  featureHandlers: (emit: (msg: Record<string, unknown>) => void) => Record<string, (...args: any[]) => unknown>;
  isFeatureRequest: (name: string) => boolean;
  provide: (rpc: unknown, name: string, args: Record<string, unknown>, applyEdit?: (edit: unknown) => Promise<boolean>) => Promise<unknown>;
};

const P = 'MainThreadLanguageFeatures.';
const TS = [{language: 'typescript', scheme: 'file'}];
const range = {startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 4};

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
  };
  const stub = new Proxy({}, {get: () => jest.fn()});
  const rpc = {getProxy: (id: string) => (id === 'lf' ? lf : stub)};
  const ask = (name: string, args: Record<string, unknown> = {}, applyEdit?: (edit: unknown) => Promise<boolean>) =>
    features.provide(rpc, name, {uri: 'file:///w/a.ts', line: 1, column: 2, text: 'abc', versionId: 1, ...args}, applyEdit);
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
    for (const name of ['provideDocumentFormattingEdits', 'provideDocumentRangeFormattingEdits', 'provideOnTypeFormattingEdits', 'provideRenameEdits', 'resolveRenameLocation', 'provideSignatureHelp']) {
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
