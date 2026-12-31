/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

const mockTrusted = jest.fn(() => true);
jest.mock('../extHost', () => ({sendEditorEvent: jest.fn(), isWorkspaceTrusted: () => mockTrusted()}));
jest.mock('../commands', () => ({executeCommand: jest.fn()}));
jest.mock('../files', () => ({read: jest.fn()}));
jest.mock('../hotExit', () => ({
  baseStat: jest.fn(async () => null),
  flushHotExit: jest.fn(),
  scheduleHotExit: jest.fn(),
}));
jest.mock('../workingCopy', () => ({
  isUntitled: (uri: string) => uri.startsWith('untitled:'),
  saveActive: jest.fn(),
}));
jest.mock('../workspace', () => ({
  toFileUri: (uri: string) => uri.replace('content://tree', 'file:///w'),
  getWorkspaceIdentity: () => ({posixRoot: 'file:///w', folders: [{name: 'w'}]}),
}));

import {bootServices, disposeServices} from '../../core';
import {memoryFs, registerConfiguration} from '../../core/configuration';
import {setEditorBridge, type EditorBridge} from '../../services/editorBridge';
import {useEditorTabs} from '../../ui/useEditorTabs';
import {
  EDITOR_THROTTLE_MS,
  applyEditsRequest,
  applyEditsToText,
  publishDirty,
  publishEditor,
  selectedText,
  saveDocumentRequest,
  setSelectionRequest,
  previewFileRequest,
  showDocumentRequest,
  watchEditorTabs,
} from '../editors';
import {executeCommand} from '../commands';
import {sendEditorEvent} from '../extHost';
import {read} from '../files';
import {saveActive} from '../workingCopy';

const A = 'content://tree/a.ts';
const B = 'content://tree/b.ts';
const FILE_A = 'file:///w/a.ts';
const FILE_B = 'file:///w/b.ts';
const range = (startLine: number, startColumn: number, endLine: number, endColumn: number) => ({
  startLine,
  startColumn,
  endLine,
  endColumn,
});

const sent = sendEditorEvent as jest.Mock;
const tabs = () => useEditorTabs.getState();
let shown: Record<string, 0 | 1>;
const bridge = {
  shownGroupOf: jest.fn((uri: string) => shown[uri] ?? null),
  applyEdits: jest.fn(),
  select: jest.fn(),
  saveActive: jest.fn(async () => true),
  preview: jest.fn(async (_uri: string) => {}),
  replaced: jest.fn(async () => true),
  flush: jest.fn(async () => {}),
} satisfies EditorBridge;

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  jest.runOnlyPendingTimers();
  tabs().reset();
  tabs().open({uri: A, name: 'a.ts'});
  tabs().open({uri: B, name: 'b.ts'});
  sent.mockClear();
  shown = {[A]: 0};
  setEditorBridge(bridge);
});

afterEach(() => jest.useRealTimers());

describe('applyEditsToText', () => {
  test('applies edits bottom-up so earlier offsets stay valid; same-position inserts keep order', () => {
    const text = 'one\ntwo\nthree';
    const out = applyEditsToText(text, [
      {range: range(1, 1, 1, 1), text: 'A'},
      {range: range(1, 1, 1, 1), text: 'B'},
      {range: range(3, 1, 3, 6), text: 'X'},
      {range: range(2, 2, 2, 3), text: 'WW'},
    ]);
    expect(out).toBe('ABone\ntWWo\nX');
  });

  test('clamps past the line end and keeps CRLF breaks', () => {
    expect(applyEditsToText('ab\r\ncd', [{range: range(1, 99, 1, 99), text: '!'}])).toBe('ab!\r\ncd');
    expect(applyEditsToText('ab', [{range: range(9, 1, 9, 1), text: '!'}])).toBe('ab!');
  });
});

describe('applyEditsRequest', () => {
  test('active tab: one Monaco edit, true', async () => {
    const edits = [{range: range(1, 1, 1, 2), text: 'x'}];
    await expect(applyEditsRequest({uri: FILE_A, edits})).resolves.toBe(true);
    expect(bridge.applyEdits).toHaveBeenCalledWith(edits, 0);
  });

  test('inactive tab: edits the stored text, marks it dirty, tells the sidecar', async () => {
    (read as jest.Mock).mockResolvedValue({text: 'hello\nworld'});
    await expect(
      applyEditsRequest({uri: FILE_B, edits: [{range: range(2, 1, 2, 6), text: 'there'}, {range: range(1, 1, 1, 1), text: '> '}]}),
    ).resolves.toBe(true);
    expect(tabs().dirty[B].text).toBe('> hello\nthere');
    expect(sent).toHaveBeenCalledWith({type: 'documentDirty', uri: FILE_B, dirty: true});
    expect(bridge.applyEdits).not.toHaveBeenCalled();
  });

  test('inactive tab with a dirty buffer edits that buffer, not the disk', async () => {
    tabs().setText(B, 'typed');
    await applyEditsRequest({uri: FILE_B, edits: [{range: range(1, 6, 1, 6), text: '!'}]});
    expect(read).not.toHaveBeenCalled();
    expect(tabs().dirty[B].text).toBe('typed!');
  });

  test('unknown uri is false; the percent-encoded form of an open uri matches', async () => {
    await expect(applyEditsRequest({uri: 'file:///w/none.ts', edits: []})).resolves.toBe(false);
    await expect(applyEditsRequest({uri: 'file:///w/%61.ts', edits: []})).resolves.toBe(true);
  });

  test.each([
    [{uri: 5, edits: []}],
    [{uri: 'http://x/a.ts', edits: []}],
    [{uri: FILE_A}],
    [{uri: FILE_A, edits: [{range: range(0, 1, 1, 1), text: ''}]}],
    [{uri: FILE_A, edits: [{range: range(1.5, 1, 1, 1), text: ''}]}],
    [{uri: FILE_A, edits: [{range: range(1, 1, 1, 1), text: 7}]}],
    [{uri: FILE_A, edits: [{text: ''}]}],
    [null],
  ])('rejects bad arguments %j', async args => {
    await expect(applyEditsRequest(args)).rejects.toThrow();
    expect(bridge.applyEdits).not.toHaveBeenCalled();
  });
});

describe('showDocumentRequest', () => {
  test('opens through brcode.openFile, then selects and reveals', async () => {
    (executeCommand as jest.Mock).mockResolvedValue(undefined);
    await expect(showDocumentRequest({uri: FILE_A, selection: range(3, 1, 3, 4)})).resolves.toBe(true);
    expect(executeCommand).toHaveBeenCalledWith('brcode.openFile', [FILE_A, 0]);
    expect(bridge.select).toHaveBeenCalledWith(range(3, 1, 3, 4), true);
  });

  test('fails when the tab did not open; rejects a bad selection before opening', async () => {
    await expect(showDocumentRequest({uri: 'file:///w/none.ts'})).rejects.toThrow('did not open');
    await expect(showDocumentRequest({uri: FILE_A, selection: {startLine: 1}})).rejects.toThrow('bad range');
    expect(executeCommand).toHaveBeenCalledTimes(1);
  });
});

describe('previewFileRequest', () => {
  test('opens the page and answers what the user must still do, without asking', async () => {
    bridge.preview.mockImplementation(async uri => tabs().open({uri, name: 'r.html'}));
    const ask = (text: string) => {
      (read as jest.Mock).mockResolvedValue({text});
      return previewFileRequest({uri: 'file:///w/r.html'});
    };
    await expect(ask('<h1>Notes</h1>')).resolves.toBe('allowed');
    await expect(ask('<script>x()</script>')).resolves.toBe('off');
    mockTrusted.mockReturnValue(false);
    await expect(ask('<script>x()</script>')).resolves.toBe('restricted');
    mockTrusted.mockReturnValue(true);
    expect(bridge.preview).toHaveBeenLastCalledWith('file:///w/r.html');
  });

  test('fails when no tab opened', async () => {
    bridge.preview.mockImplementation(async () => {});
    await expect(previewFileRequest({uri: 'file:///w/none.html'})).rejects.toThrow('did not open');
  });
});

describe('setSelectionRequest', () => {
  test('only the active tab', async () => {
    await expect(setSelectionRequest({uri: FILE_A, selection: range(1, 1, 1, 2), reveal: true})).resolves.toBe(true);
    expect(bridge.select).toHaveBeenCalledWith(range(1, 1, 1, 2), true, 0);
    await expect(setSelectionRequest({uri: FILE_B, selection: range(1, 1, 1, 2), reveal: false})).resolves.toBe(false);
    await expect(setSelectionRequest({uri: FILE_A, selection: range(1, 1, 0, 2), reveal: false})).rejects.toThrow();
  });
});

describe('saveDocumentRequest', () => {
  test('active tab runs the save path of the editor', async () => {
    await expect(saveDocumentRequest({uri: FILE_A})).resolves.toBe(true);
    expect(bridge.saveActive).toHaveBeenCalledWith(0);
  });

  test('inactive dirty tab is written with its stored text and reported saved', async () => {
    tabs().setText(B, 'typed');
    (saveActive as jest.Mock).mockResolvedValue({ok: true});
    await expect(saveDocumentRequest({uri: FILE_B})).resolves.toBe(true);
    expect(saveActive).toHaveBeenCalledWith({uri: B, text: 'typed'});
    expect(tabs().dirty[B]).toBeUndefined();
    expect(sent).toHaveBeenCalledWith({type: 'documentSaved', uri: FILE_B});
  });

  test('a conflict or an unknown uri is false', async () => {
    tabs().setText(B, 'typed');
    (saveActive as jest.Mock).mockResolvedValue({ok: true, conflict: 'b.conflict.ts'});
    await expect(saveDocumentRequest({uri: FILE_B})).resolves.toBe(false);
    await expect(saveDocumentRequest({uri: 'file:///w/none.ts'})).resolves.toBe(false);
  });

  test('a stale tab shown in no group is not written', async () => {
    tabs().setText(B, 'typed');
    tabs().markStale(B);
    await expect(saveDocumentRequest({uri: FILE_B})).resolves.toBe(false);
    expect(saveActive).not.toHaveBeenCalled();
    expect(tabs().dirty[B]?.text).toBe('typed');
  });
});

describe('a file shown in the unfocused group', () => {
  test('applyEdits, setSelection and saveDocument go to that group live editor', async () => {
    shown = {[A]: 0, [B]: 1};
    const edits = [{range: range(1, 1, 1, 2), text: 'x'}];
    await expect(applyEditsRequest({uri: FILE_B, edits})).resolves.toBe(true);
    expect(bridge.applyEdits).toHaveBeenCalledWith(edits, 1);
    await expect(setSelectionRequest({uri: FILE_B, selection: range(1, 1, 1, 2), reveal: true})).resolves.toBe(true);
    expect(bridge.select).toHaveBeenCalledWith(range(1, 1, 1, 2), true, 1);
    await expect(saveDocumentRequest({uri: FILE_B})).resolves.toBe(true);
    expect(bridge.saveActive).toHaveBeenCalledWith(1);
    expect(read).not.toHaveBeenCalled();
    expect(saveActive).not.toHaveBeenCalled();
  });

  test('a file shown in no group falls back to the store', async () => {
    (read as jest.Mock).mockResolvedValue({text: 'hi'});
    await applyEditsRequest({uri: FILE_B, edits: [{range: range(1, 1, 1, 1), text: '>'}]});
    expect(bridge.applyEdits).not.toHaveBeenCalled();
    expect(tabs().dirty[B].text).toBe('>hi');
    await expect(setSelectionRequest({uri: FILE_B, selection: range(1, 1, 1, 2)})).resolves.toBe(false);
  });
});

describe('events to the sidecar', () => {
  test('editor events are throttled to the last one per 150 ms; a tab change goes out at once', () => {
    publishEditor({uri: A, selection: range(1, 1, 1, 1)});
    publishEditor({uri: A, selection: range(1, 1, 1, 2)});
    publishEditor({uri: A, selection: range(1, 1, 1, 3)});
    expect(sent).not.toHaveBeenCalled();
    jest.advanceTimersByTime(EDITOR_THROTTLE_MS);
    expect(sent).toHaveBeenCalledTimes(1);
    expect(sent).toHaveBeenLastCalledWith({type: 'editor', uri: FILE_A, selection: range(1, 1, 1, 3)});

    publishEditor({uri: A, selection: range(2, 1, 2, 1)});
    publishEditor({uri: null}, true);
    expect(sent).toHaveBeenLastCalledWith({type: 'editor', uri: null});
    jest.advanceTimersByTime(EDITOR_THROTTLE_MS);
    expect(sent).toHaveBeenCalledTimes(2);
  });

  test('an untitled tab is no editor for the sidecar', () => {
    publishEditor({uri: 'untitled:1'}, true);
    expect(sent).toHaveBeenCalledWith({type: 'editor', uri: null});
  });

  test('documentDirty is sent only when the flag changes', () => {
    publishDirty(A, false);
    publishDirty(A, true);
    publishDirty(A, true);
    publishDirty(A, false);
    expect(sent.mock.calls.map(c => c[0])).toEqual([
      {type: 'documentDirty', uri: FILE_A, dirty: true},
      {type: 'documentDirty', uri: FILE_A, dirty: false},
    ]);
  });

  test('closing a tab sends documentClosed once', () => {
    const stop = watchEditorTabs();
    tabs().close(A);
    stop();
    tabs().close(B);
    expect(sent.mock.calls.map(c => c[0])).toEqual([{type: 'documentClosed', uri: FILE_A}]);
  });
});

describe('the user settings file stays hidden from the sidecar', () => {
  const SETTINGS = '/data/user/user-settings.json';
  const SETTINGS_URI = `file://${SETTINGS}`;

  beforeEach(() => {
    bootServices();
    registerConfiguration({fs: memoryFs(), userDataPath: '/data/user', posixRoot: ''});
    tabs().open({uri: SETTINGS_URI, name: 'settings.json'});
    shown = {[SETTINGS_URI]: 0};
  });

  afterEach(() => disposeServices());

  test('every request that names it is refused, with its tab open', async () => {
    const edits = [{range: range(1, 1, 1, 1), text: 'x'}];
    await expect(showDocumentRequest({uri: SETTINGS_URI})).rejects.toThrow('not available to extensions');
    await expect(applyEditsRequest({uri: SETTINGS_URI, edits})).rejects.toThrow('not available to extensions');
    await expect(setSelectionRequest({uri: SETTINGS_URI, selection: range(1, 1, 1, 1)})).rejects.toThrow(
      'not available to extensions',
    );
    await expect(saveDocumentRequest({uri: SETTINGS_URI})).rejects.toThrow('not available to extensions');
    expect(executeCommand).not.toHaveBeenCalled();
    expect(bridge.applyEdits).not.toHaveBeenCalled();
    expect(bridge.saveActive).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
  });

  test('a spelling with // or /./ or a .. segment is refused too', async () => {
    for (const uri of [
      'file:///data//user/user-settings.json',
      'file:///data/user/./user-settings.json',
      'file:///data/./user//user-settings.json',
      'file:///data/user/x/../user-settings.json',
    ]) {
      await expect(showDocumentRequest({uri})).rejects.toThrow('not available to extensions');
    }
    expect(executeCommand).not.toHaveBeenCalled();
  });

  test('its tab sends no editor, dirty, saved or closed event', () => {
    const stop = watchEditorTabs();
    publishEditor({uri: SETTINGS_URI, selection: range(1, 1, 1, 1)}, true);
    publishDirty(SETTINGS_URI, true);
    tabs().close(SETTINGS_URI);
    stop();
    expect(sent.mock.calls.map(c => c[0])).toEqual([{type: 'editor', uri: null, selection: range(1, 1, 1, 1)}]);
  });
});

test('Search in Files takes the words selected on one line, unsaved text included', async () => {
  (read as jest.Mock).mockResolvedValue({text: 'const a = useTheme();\n'});
  publishEditor({uri: A, selection: range(1, 11, 1, 19)}, true);
  await expect(selectedText()).resolves.toBe('useTheme');
  tabs().setText(A, 'x\r\nuseColors\r\n');
  publishEditor({uri: A, selection: range(2, 10, 2, 1)}, true);
  await expect(selectedText()).resolves.toBe('useColors');
  publishEditor({uri: A, selection: range(1, 1, 2, 2)}, true);
  await expect(selectedText()).resolves.toBe('');
});
