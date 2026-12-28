/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/// <reference types="node" />

export {};

// The vendor TS does not load under the RN Jest preset: fake the uri and the protocol ids.
jest.mock('../../../vendor/vscode/src/vs/base/common/uri', () => {
  class FakeUri {
    scheme: string;
    path: string;
    constructor(scheme: string, path: string) {
      this.scheme = scheme;
      this.path = path;
    }
    get fsPath() {
      return this.path;
    }
    toString() {
      return this.scheme === 'file' ? `file://${this.path}` : `${this.scheme}:${this.path}`;
    }
    static parse(raw: string) {
      const m = /^(\w+):(?:\/\/)?(.*)$/.exec(raw)!;
      return new FakeUri(m[1], m[2]);
    }
    static revive(u: FakeUri) {
      return u instanceof FakeUri ? u : new FakeUri((u as any).scheme, (u as any).path);
    }
    static from(c: {scheme: string; path: string}) {
      return new FakeUri(c.scheme, c.path);
    }
  }
  return {URI: FakeUri};
});
jest.mock('../../../vendor/vscode/src/vs/workbench/api/common/extHost.protocol', () => ({
  ExtHostContext: {
    ExtHostDocumentsAndEditors: 'docsAndEditors',
    ExtHostEditors: 'editors',
    ExtHostDocuments: 'documents',
    ExtHostEditorTabs: 'tabs',
    ExtHostDocumentContentProviders: 'contentProviders',
  },
}));
const mockMirrored = new Set<string>();
const mockFeatures = {
  isMirrored: jest.fn((raw: string) => mockMirrored.has(raw)),
  openDocument: jest.fn((_rpc: unknown, raw: string) => {
    if (raw.includes('missing')) {
      return undefined;
    }
    mockMirrored.add(raw);
    return {};
  }),
  syncDocument: jest.fn((_rpc: unknown, raw: string) => mockMirrored.add(raw)),
  forgetDocument: jest.fn((raw: string) => mockMirrored.delete(raw)),
  mirroredText: jest.fn((raw: string) => (mockMirrored.has(raw) ? 'ab\nab\nab\nab\nab' : undefined)),
};
jest.mock('../features', () => mockFeatures);

type Call = {proxy: string; method: string; args: any[]};
const range = (startLine: number, startColumn: number, endLine: number, endColumn: number) => ({startLine, startColumn, endLine, endColumn});

function setup() {
  mockMirrored.clear();
  mockFeatures.syncDocument.mockClear();
  let mod: any;
  let decorations: any;
  jest.isolateModules(() => {
    mod = require('../editors');
    decorations = require('../decorations');
  });
  const emitted: any[] = [];
  const calls: Call[] = [];
  const tabCalls: Call[] = [];
  const provideText = jest.fn(async (..._args: unknown[]): Promise<string | null | undefined> => 'provided text');
  const rpc = {
    getProxy: (proxy: string) => proxy === 'contentProviders'
      ? {$provideTextDocumentContent: provideText}
      : new Proxy({}, {get: (_t, method: string) => (...args: any[]) => (proxy === 'tabs' ? tabCalls : calls).push({proxy, method, args})}),
  };
  const ask = jest.fn(async (..._args: unknown[]): Promise<unknown> => true);
  const log = jest.fn();
  const readFile = jest.fn(async (uri: {scheme: string}): Promise<string> => {
    if (uri.scheme === 'file') {
      return 'text on disk';
    }
    if (uri.scheme !== 'agentfs') {
      throw new Error(`No file system provider found for ${uri.scheme}`);
    }
    return 'agent text';
  });
  const openDiff = (left: object, right: object, label?: string): Promise<void> => mod.openDiff(ask, rpc, readFile, left, right, label);
  const h = {
    ...mod.editorHandlers(ask, () => rpc, log, readFile),
    ...decorations.decorationHandlers((msg: unknown) => emitted.push(msg), mod.isShownEditor),
  } as Record<string, (...args: any[]) => any>;
  const send = (msg: Record<string, unknown>) => mod.onEditorMessage(rpc, msg);
  const deltas = () => calls.filter(c => c.method === '$acceptDocumentsAndEditorsDelta').map(c => c.args[0]);
  // What the extension host sees: the group model, then one operation per change.
  const tabOps = () => tabCalls.filter(c => c.method === '$acceptTabOperation').map(c => c.args[0]);
  return {h, send, calls, tabCalls, tabOps, deltas, ask, log, emitted, provideText, readFile, openDiff};
}

describe('comparisons', () => {
  const LEFT = {scheme: 'file', path: '/w/app.js'};
  const RIGHT = {scheme: 'agentfs', path: '/w/app.js'};
  /** The app's part: it shows what it is asked to show and says so. */
  const openShown = async () => {
    const kit = setup();
    kit.ask.mockImplementation(async (name: unknown, args: any) => {
      if (name === 'showDiff') {
        kit.send({type: 'editor', uri: null, diff: args.id});
      }
      return true;
    });
    await kit.openDiff(LEFT, RIGHT, 'app.js (proposed)');
    const id = kit.tabOps()[0].tabDto.id as string;
    return {...kit, id};
  };

  test('both texts go to the app and the extension sees one active comparison tab with its proposed side open', async () => {
    const {ask, tabOps, deltas, readFile, id} = await openShown();
    expect(ask).toHaveBeenCalledWith('showDiff', expect.objectContaining({id, title: 'app.js (proposed)', originalUri: 'file:///w/app.js', uri: 'agentfs:/w/app.js', original: expect.any(String), modified: expect.any(String)}), 60_000);
    expect(readFile).toHaveBeenCalledTimes(1);
    expect(tabOps()).toEqual([{kind: 0, index: 0, groupId: 1, tabDto: expect.objectContaining({label: 'app.js (proposed)', isActive: true, input: {kind: 2, original: expect.objectContaining(LEFT), modified: expect.objectContaining(RIGHT)}})}]);
    expect(deltas().at(-1)).toMatchObject({newActiveEditor: 'brcode-editor-1', addedEditors: [{documentUri: RIGHT}]});
  });

  test('closing it in the app closes the tab, its editor and the proposed document', async () => {
    const {send, tabOps, deltas, id} = await openShown();
    send({type: 'diffClosed', id});
    expect(tabOps().at(-1)).toMatchObject({kind: 1, index: 0, tabDto: {id}});
    expect(deltas().slice(-2)).toEqual([
      {removedEditors: ['brcode-editor-1'], newActiveEditor: null},
      {removedDocuments: [expect.objectContaining(RIGHT)]},
    ]);
    const count = tabOps().length;
    send({type: 'diffClosed', id});
    expect(tabOps()).toHaveLength(count);
  });

  test('the extension closes it through the app; a file tab stays open', async () => {
    const {h, send, ask, tabOps, id} = await openShown();
    await expect(h['MainThreadEditorTabs.$closeTab']([id])).resolves.toBe(true);
    expect(ask).toHaveBeenCalledWith('closeDiff', {id}, 10_000);
    expect(tabOps().at(-1)).toMatchObject({kind: 1, tabDto: {id}});
    send({type: 'editor', uri: 'file:///w/a.ts'});
    await expect(h['MainThreadEditorTabs.$closeTab'](['file:///w/a.ts'])).resolves.toBe(false);
  });

  test('leaving it for a file keeps its tab, and opening the same comparison again reuses it with fresh text', async () => {
    const {send, tabOps, deltas, readFile, openDiff, id} = await openShown();
    send({type: 'editor', uri: 'file:///w/a.ts'});
    expect(deltas().at(-1)).toMatchObject({addedEditors: [{documentUri: {path: '/w/a.ts'}}]});
    expect(tabOps().filter(op => op.kind === 1)).toEqual([]);
    readFile.mockClear();
    await openDiff(LEFT, RIGHT, 'app.js (proposed)');
    expect(readFile.mock.calls.map(([uri]) => uri.scheme)).toEqual(['file', 'agentfs']);
    expect(mockFeatures.syncDocument).toHaveBeenCalledWith(expect.anything(), 'file:///w/app.js', 'text on disk');
    expect(tabOps().at(-1)).toMatchObject({kind: 2, tabDto: {id, isActive: true}});
  });

  test('a file open in a tab is compared with its live text, not the one on disk', async () => {
    const {send, openDiff, ask, readFile} = setup();
    send({type: 'editor', uri: 'file:///w/app.js'});
    ask.mockImplementation(async (name: unknown, args: any) => {
      if (name === 'showDiff') {
        send({type: 'editor', uri: null, diff: args.id});
      }
      return true;
    });
    await openDiff(LEFT, RIGHT);
    expect(readFile.mock.calls.map(([uri]) => uri.scheme)).toEqual(['agentfs']);
  });

  test('the same comparison asked for twice at once is one tab', async () => {
    const {send, openDiff, ask, tabOps} = setup();
    ask.mockImplementation(async (name: unknown, args: any) => {
      if (name === 'showDiff') {
        send({type: 'editor', uri: null, diff: args.id});
      }
      return true;
    });
    await Promise.all([openDiff(LEFT, RIGHT), openDiff(LEFT, RIGHT)]);
    expect(tabOps().filter(op => op.kind === 0)).toHaveLength(1);
  });

  test('a file system that never answers ends in a report, not in silence', async () => {
    jest.useFakeTimers();
    try {
      const {openDiff, ask, readFile} = setup();
      readFile.mockReturnValue(new Promise(() => {}));
      const opening = expect(openDiff(LEFT, RIGHT, 'app.js')).rejects.toThrow('not read in time');
      await jest.advanceTimersByTimeAsync(10_000);
      await opening;
      expect(ask).toHaveBeenCalledWith('diffFailed', {title: 'app.js'}, 10_000);
    } finally {
      jest.useRealTimers();
    }
  });

  test('a side that cannot be read is reported to the app and to the extension, and leaves no tab', async () => {
    const {openDiff, ask, tabOps} = setup();
    await expect(openDiff(LEFT, {scheme: 'gone', path: '/w/app.js'}, 'app.js')).rejects.toThrow('No file system provider');
    expect(ask.mock.calls).toEqual([['diffFailed', {title: 'app.js'}, 10_000]]);
    expect(tabOps()).toEqual([]);
  });
});

test('a new active tab adds the editor with its selection', () => {
  const {send, deltas} = setup();
  send({type: 'editor', uri: 'file:///w/a.ts', selection: range(2, 3, 2, 8)});
  expect(deltas()).toHaveLength(1);
  const [delta] = deltas();
  expect(delta.removedEditors).toBeUndefined();
  expect(delta.newActiveEditor).toBe('brcode-editor-1');
  expect(delta.addedEditors[0]).toMatchObject({
    id: 'brcode-editor-1',
    documentUri: {path: '/w/a.ts'},
    selections: [{selectionStartLineNumber: 2, selectionStartColumn: 3, positionLineNumber: 2, positionColumn: 8}],
  });
});

test('switching tabs removes the old editor and adds one for the new document in one delta', () => {
  const {send, deltas} = setup();
  send({type: 'editor', uri: 'file:///w/a.ts'});
  send({type: 'editor', uri: 'file:///w/b.ts'});
  expect(deltas()[1]).toMatchObject({removedEditors: ['brcode-editor-1'], newActiveEditor: 'brcode-editor-1', addedEditors: [{documentUri: {path: '/w/b.ts'}}]});
});

test('a selection change on the same document sends editor properties, not a delta', () => {
  const {send, deltas, calls} = setup();
  send({type: 'editor', uri: 'file:///w/a.ts'});
  send({type: 'editor', uri: 'file:///w/a.ts', selection: range(1, 1, 1, 4), visibleRange: range(1, 1, 30, 1)});
  expect(deltas()).toHaveLength(1);
  expect(calls[calls.length - 1]).toMatchObject({
    proxy: 'editors',
    method: '$acceptEditorPropertiesChanged',
    args: [
      'brcode-editor-1',
      {
        options: null,
        selections: {selections: [{selectionStartLineNumber: 1, selectionStartColumn: 1, positionLineNumber: 1, positionColumn: 4}], source: 'keyboard'},
        visibleRanges: [{startLineNumber: 1, endLineNumber: 30}],
      },
    ],
  });
});

test('a tab that cannot be mirrored adds no editor', () => {
  const {send, deltas} = setup();
  send({type: 'editor', uri: 'file:///w/missing.ts'});
  expect(deltas()).toHaveLength(0);
});

test('a null uri removes the editor', () => {
  const {send, deltas} = setup();
  send({type: 'editor', uri: 'file:///w/a.ts'});
  send({type: 'editor', uri: null});
  expect(deltas()[1]).toEqual({removedEditors: ['brcode-editor-1'], newActiveEditor: null});
});

test('closing the shown document removes the editor, then the document', () => {
  const {send, deltas} = setup();
  send({type: 'editor', uri: 'file:///w/a.ts'});
  send({type: 'documentClosed', uri: 'file:///w/a.ts'});
  expect(deltas()[1]).toEqual({removedEditors: ['brcode-editor-1'], newActiveEditor: null});
  expect(deltas()[2]).toMatchObject({removedDocuments: [{path: '/w/a.ts'}]});
  expect(mockFeatures.forgetDocument).toHaveBeenCalledWith('file:///w/a.ts');
});

test('dirty and saved reach only documents the host knows', () => {
  const {send, calls} = setup();
  send({type: 'documentDirty', uri: 'file:///w/a.ts', dirty: true});
  expect(calls).toHaveLength(0);
  mockMirrored.add('file:///w/a.ts');
  send({type: 'documentDirty', uri: 'file:///w/a.ts', dirty: true});
  send({type: 'documentSaved', uri: 'file:///w/a.ts'});
  expect(calls.map(c => [c.method, c.args[1]])).toEqual([['$acceptDirtyStateChanged', true], ['$acceptModelSaved', undefined]]);
});

describe('editor tabs', () => {
  const OPEN = 0;
  const CLOSE = 1;
  const UPDATE = 2;
  const summary = (op: any) => [op.kind, op.index, op.tabDto.label, op.tabDto.isActive, op.tabDto.isDirty];

  test('the host gets one empty active group on the first message', () => {
    const {send, tabCalls} = setup();
    send({type: 'editor', uri: null});
    expect(tabCalls[0]).toMatchObject({method: '$acceptEditorTabModel', args: [[{isActive: true, groupId: 1, tabs: []}]]});
  });

  test('opening two files, then selecting the second, leaves two tabs with the second active', () => {
    const {send, tabOps} = setup();
    send({type: 'editor', uri: 'file:///w/a.ts'});
    send({type: 'editor', uri: 'file:///w/b.ts'});
    expect(tabOps().map(summary)).toEqual([
      [OPEN, 0, 'a.ts', true, false],
      [UPDATE, 0, 'a.ts', false, false],
      [OPEN, 1, 'b.ts', true, false],
    ]);
    expect(tabOps()[2].tabDto).toMatchObject({id: 'file:///w/b.ts', input: {kind: 1, uri: {path: '/w/b.ts'}}});
    send({type: 'editor', uri: 'file:///w/a.ts'});
    expect(tabOps().slice(3).map(summary)).toEqual([[UPDATE, 1, 'b.ts', false, false], [UPDATE, 0, 'a.ts', true, false]]);
  });

  test('a selection change on the active file sends no tab operation', () => {
    const {send, tabOps} = setup();
    send({type: 'editor', uri: 'file:///w/a.ts'});
    send({type: 'editor', uri: 'file:///w/a.ts', selection: range(1, 1, 1, 2)});
    expect(tabOps()).toHaveLength(1);
  });

  test('closing a tab closes it by index and leaves the other', () => {
    const {send, tabOps} = setup();
    send({type: 'editor', uri: 'file:///w/a.ts'});
    send({type: 'editor', uri: 'file:///w/b.ts'});
    send({type: 'documentClosed', uri: 'file:///w/a.ts'});
    expect(summary(tabOps()[3])).toEqual([CLOSE, 0, 'a.ts', false, false]);
    send({type: 'editor', uri: 'file:///w/c.ts'});
    expect(summary(tabOps()[5])).toEqual([OPEN, 1, 'c.ts', true, false]);
  });

  test('closing the active tab, then showing no editor, sends only the close', () => {
    const {send, tabOps} = setup();
    send({type: 'editor', uri: 'file:///w/a.ts'});
    send({type: 'documentClosed', uri: 'file:///w/a.ts'});
    send({type: 'editor', uri: null});
    expect(tabOps().map(summary)).toEqual([[OPEN, 0, 'a.ts', true, false], [CLOSE, 0, 'a.ts', false, false]]);
  });

  test('a dirty change marks the tab, and a clean one unmarks it', () => {
    const {send, tabOps} = setup();
    send({type: 'editor', uri: 'file:///w/a.ts'});
    send({type: 'documentDirty', uri: 'file:///w/a.ts', dirty: true});
    send({type: 'documentDirty', uri: 'file:///w/a.ts', dirty: true});
    send({type: 'documentDirty', uri: 'file:///w/a.ts', dirty: false});
    expect(tabOps().slice(1).map(summary)).toEqual([[UPDATE, 0, 'a.ts', true, true], [UPDATE, 0, 'a.ts', true, false]]);
  });

  test('the group model goes out once, not on every message', () => {
    const {send, tabCalls} = setup();
    send({type: 'editor', uri: 'file:///w/a.ts'});
    send({type: 'editor', uri: 'file:///w/b.ts'});
    expect(tabCalls.filter(c => c.method === '$acceptEditorTabModel')).toHaveLength(1);
  });
});

describe('MainThreadDocuments', () => {
  test('opening an unopened file reads it through the document mirror and answers its uri', async () => {
    const {h} = setup();
    const uri = await h['MainThreadDocuments.$tryOpenDocument']({scheme: 'file', path: '/w/a.ts'});
    expect(mockFeatures.openDocument).toHaveBeenCalledWith(expect.anything(), 'file:///w/a.ts');
    expect(uri.toString()).toBe('file:///w/a.ts');
  });

  test('opening an unreadable file or an unknown scheme throws a clear error', async () => {
    const {h} = setup();
    await expect(h['MainThreadDocuments.$tryOpenDocument']({scheme: 'file', path: '/w/missing.ts'})).rejects.toThrow('Cannot open /w/missing.ts');
    await expect(h['MainThreadDocuments.$tryOpenDocument']({scheme: 'git', path: '/w/a.ts'})).rejects.toThrow('No file system provider found for git');
  });

  test("a file of an extension's own file system opens through the file service", async () => {
    const {h} = setup();
    await h['MainThreadDocuments.$tryOpenDocument']({scheme: 'agentfs', path: '/a'});
    expect(mockFeatures.syncDocument).toHaveBeenCalledWith(expect.anything(), 'agentfs:/a', 'agent text');
  });

  describe('content providers', () => {
    const open = (h: Record<string, (...args: any[]) => any>) => h['MainThreadDocuments.$tryOpenDocument']({scheme: 'virt', path: 'x'});

    test('opening a registered scheme asks the provider and mirrors its text', async () => {
      const {h, provideText} = setup();
      h['MainThreadDocumentContentProviders.$registerTextContentProvider'](7, 'virt');
      const uri = await open(h);
      expect(provideText).toHaveBeenCalledWith(7, expect.objectContaining({scheme: 'virt', path: 'x'}));
      expect(mockFeatures.syncDocument).toHaveBeenCalledWith(expect.anything(), 'virt:x', 'provided text');
      expect(uri.toString()).toBe('virt:x');
    });

    test('a provider without text fails the open', async () => {
      const {h, provideText} = setup();
      h['MainThreadDocumentContentProviders.$registerTextContentProvider'](7, 'virt');
      provideText.mockResolvedValueOnce(undefined);
      await expect(open(h)).rejects.toThrow('the provider returned no text');
    });

    test('after unregistering, the scheme cannot be opened again', async () => {
      const {h, provideText} = setup();
      h['MainThreadDocumentContentProviders.$registerTextContentProvider'](7, 'virt');
      h['MainThreadDocumentContentProviders.$unregisterTextContentProvider'](7);
      await expect(open(h)).rejects.toThrow('No file system provider found for virt');
      expect(provideText).not.toHaveBeenCalled();
    });

    test('a virtual document change updates the mirror of an open document only', async () => {
      const {h} = setup();
      h['MainThreadDocumentContentProviders.$registerTextContentProvider'](7, 'virt');
      h['MainThreadDocumentContentProviders.$onVirtualDocumentChange']({scheme: 'virt', path: 'x'}, 'new');
      expect(mockFeatures.syncDocument).not.toHaveBeenCalled();
      await open(h);
      mockFeatures.syncDocument.mockClear();
      h['MainThreadDocumentContentProviders.$onVirtualDocumentChange']({scheme: 'virt', path: 'x'}, 'new');
      expect(mockFeatures.syncDocument).toHaveBeenCalledWith(expect.anything(), 'virt:x', 'new');
    });
  });

  test('a created document is untitled, numbered, and carries the language and content', () => {
    const {h} = setup();
    const first = h['MainThreadDocuments.$tryCreateDocument']({language: 'python', content: 'x = 1'});
    const second = h['MainThreadDocuments.$tryCreateDocument']();
    expect(first.toString()).toBe('untitled:Untitled-1');
    expect(second.toString()).toBe('untitled:Untitled-2');
    expect(mockFeatures.syncDocument).toHaveBeenNthCalledWith(1, expect.anything(), 'untitled:Untitled-1', 'x = 1', undefined, 'python');
  });

  test('saving asks the app and answers false when it fails', async () => {
    const {h, ask} = setup();
    await expect(h['MainThreadDocuments.$trySaveDocument']({scheme: 'file', path: '/w/a.ts'})).resolves.toBe(true);
    expect(ask).toHaveBeenCalledWith('saveDocument', {uri: 'file:///w/a.ts'}, 10_000);
    ask.mockRejectedValueOnce(new Error('no tab'));
    await expect(h['MainThreadDocuments.$trySaveDocument']({scheme: 'file', path: '/w/a.ts'})).resolves.toBe(false);
  });
});

describe('MainThreadTextEditors', () => {
  const edit = (line: number, text: string | null) => ({range: {startLineNumber: line, startColumn: 1, endLineNumber: line, endColumn: 3}, text});

  test('applying edits asks the app with 1-based ranges for the shown document', async () => {
    const {h, send, ask} = setup();
    send({type: 'editor', uri: 'file:///w/a.ts'});
    await expect(h['MainThreadTextEditors.$tryApplyEdits']('brcode-editor-1', 3, [edit(2, 'x'), edit(5, null)], {})).resolves.toBe(true);
    expect(ask).toHaveBeenCalledWith('applyEdits', {uri: 'file:///w/a.ts', edits: [{range: range(2, 1, 2, 3), text: 'x'}, {range: range(5, 1, 5, 3), text: ''}]}, 10_000);
    expect(mockFeatures.syncDocument).toHaveBeenLastCalledWith(expect.anything(), 'file:///w/a.ts', 'ab\nx\nab\nab\n');
  });

  test('applying edits answers false without an editor, for another id, or when the app refuses', async () => {
    const {h, send, ask} = setup();
    await expect(h['MainThreadTextEditors.$tryApplyEdits']('brcode-editor-1', 1, [edit(1, 'x')], {})).resolves.toBe(false);
    send({type: 'editor', uri: 'file:///w/a.ts'});
    await expect(h['MainThreadTextEditors.$tryApplyEdits']('other', 1, [edit(1, 'x')], {})).resolves.toBe(false);
    ask.mockResolvedValueOnce(false);
    await expect(h['MainThreadTextEditors.$tryApplyEdits']('brcode-editor-1', 1, [edit(1, 'x')], {})).resolves.toBe(false);
  });

  test('a snippet is inserted as plain text at every selection', async () => {
    const {h, send, ask} = setup();
    send({type: 'editor', uri: 'file:///w/a.ts'});
    await h['MainThreadTextEditors.$tryInsertSnippet']('brcode-editor-1', 1, 'for ($1 of ${2:items}) {\n  $0\n}${3}', [edit(1, '').range], {});
    expect(ask.mock.calls[0][1]).toMatchObject({edits: [{text: 'for ( of items) {\n  \n}'}]});
  });

  test('selections and reveals go to setSelection', async () => {
    const {h, send, ask} = setup();
    send({type: 'editor', uri: 'file:///w/a.ts'});
    await h['MainThreadTextEditors.$trySetSelections']('brcode-editor-1', [{selectionStartLineNumber: 4, selectionStartColumn: 9, positionLineNumber: 2, positionColumn: 1}]);
    await h['MainThreadTextEditors.$tryRevealRange']('brcode-editor-1', edit(7, '').range, 0);
    expect(ask).toHaveBeenNthCalledWith(1, 'setSelection', {uri: 'file:///w/a.ts', selection: range(2, 1, 4, 9), reveal: false}, 10_000);
    expect(ask).toHaveBeenNthCalledWith(2, 'setSelection', {uri: 'file:///w/a.ts', selection: range(7, 1, 7, 3), reveal: true}, 10_000);
  });

  test('showing a document answers the editor id once the editor message for it arrives', async () => {
    const {h, send, ask} = setup();
    const shown = h['MainThreadTextEditors.$tryShowTextDocument']({scheme: 'file', path: '/w/a.ts'}, {selection: edit(3, '').range, preserveFocus: true});
    expect(ask).toHaveBeenCalledWith('showDocument', {uri: 'file:///w/a.ts', selection: range(3, 1, 3, 3), preserveFocus: true}, 60_000);
    await Promise.resolve();
    await Promise.resolve();
    send({type: 'editor', uri: 'file:///w/a.ts'});
    await expect(shown).resolves.toBe('brcode-editor-1');
  });

  test('showing a document answers undefined when no editor arrives within 5 s', async () => {
    jest.useFakeTimers();
    try {
      const {h} = setup();
      const shown = h['MainThreadTextEditors.$tryShowTextDocument']({scheme: 'file', path: '/w/a.ts'}, {});
      await jest.advanceTimersByTimeAsync(5_000);
      await expect(shown).resolves.toBeUndefined();
    } finally {
      jest.useRealTimers();
    }
  });

  test('options answer undefined', () => {
    const {h} = setup();
    expect(h['MainThreadTextEditors.$trySetOptions']('brcode-editor-1', {})).toBeUndefined();
  });
});

describe('text editor decorations', () => {
  const ID = 'brcode-editor-1';
  const options = {backgroundColor: 'red', after: {contentText: 'x'}};
  const decorated = (h: Record<string, (...args: any[]) => any>, send: (m: Record<string, unknown>) => void) => {
    send({type: 'editor', uri: 'file:///w/a.ts'});
    h['MainThreadTextEditors.$registerTextEditorDecorationType']('ext', 'k1', options);
  };
  const first = {range: {startLineNumber: 1, startColumn: 2, endLineNumber: 1, endColumn: 4}, renderOptions: {after: {contentText: 'e'}}};
  const set = {items: [{key: 'k1', options, ranges: [{range: range(1, 2, 1, 4), renderOptions: {after: {contentText: 'e'}}}]}]};

  test('registering a type and setting ranges sends the set for the shown document', () => {
    const {h, send, emitted} = setup();
    decorated(h, send);
    h['MainThreadTextEditors.$trySetDecorations'](ID, 'k1', [first]);
    expect(emitted).toEqual([{type: 'decorations', ...set}]);
  });

  test('fast ranges decode to the same set', () => {
    const {h, send, emitted} = setup();
    decorated(h, send);
    h['MainThreadTextEditors.$trySetDecorationsFast'](ID, 'k1', [1, 2, 1, 4, 3, 1, 3, 9]);
    expect(emitted[0].items[0].ranges).toEqual([{range: range(1, 2, 1, 4)}, {range: range(3, 1, 3, 9)}]);
  });

  test('removing the type clears its ranges, and empty ranges clear a set', () => {
    const {h, send, emitted} = setup();
    decorated(h, send);
    h['MainThreadTextEditors.$trySetDecorations'](ID, 'k1', [first]);
    h['MainThreadTextEditors.$trySetDecorations'](ID, 'k1', []);
    h['MainThreadTextEditors.$trySetDecorations'](ID, 'k1', [first]);
    h['MainThreadTextEditors.$removeTextEditorDecorationType']('k1');
    expect(emitted.map(m => m.items.length)).toEqual([1, 0, 1, 0]);
    h['MainThreadTextEditors.$trySetDecorations'](ID, 'k1', [first]);
    expect(emitted).toHaveLength(4);
  });

  test('another editor id or no shown editor is ignored', () => {
    const {h, send, emitted} = setup();
    h['MainThreadTextEditors.$registerTextEditorDecorationType']('ext', 'k1', options);
    h['MainThreadTextEditors.$trySetDecorations'](ID, 'k1', [first]);
    send({type: 'editor', uri: 'file:///w/a.ts'});
    h['MainThreadTextEditors.$trySetDecorations']('other', 'k1', [first]);
    expect(emitted).toEqual([]);
  });

  test('showing another document or none drops the decorations of the old one', () => {
    const {h, send, emitted} = setup();
    decorated(h, send);
    h['MainThreadTextEditors.$trySetDecorations'](ID, 'k1', [first]);
    send({type: 'editor', uri: 'file:///w/a.ts', selection: range(1, 1, 1, 2)});
    expect(emitted).toHaveLength(1);
    send({type: 'editor', uri: 'file:///w/b.ts'});
    expect(emitted[1]).toEqual({type: 'decorations', items: []});
    h['MainThreadTextEditors.$trySetDecorations'](ID, 'k1', [first]);
    send({type: 'editor', uri: null});
    expect(emitted.map(m => m.items.length)).toEqual([1, 0, 1, 0]);
  });
});
