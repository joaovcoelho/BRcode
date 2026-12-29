/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {toWorkspaceUri} from '../../core/files';
import {setPublishedIdentity, type WorkspaceIdentity} from '../../core/workspace';
import {createElement} from 'react';
import {act, create} from 'react-test-renderer';
import {flushHotExit, isStale, loadHotExit, registerHotExit, staleUris} from '../../host/hotExit';
import {useWorkspaceStore} from '../../services/workspaceStore';
import {groupUris, isSplit, MIN_SPLIT_FRACTION, newUntitled, useEditorTabs, useHotExit} from '../useEditorTabs';

const A = 'content://tree/demo/document/a.ts';
const B = 'content://tree/demo/document/b.ts';
const tabs = () => useEditorTabs.getState();

describe('useEditorTabs', () => {
  beforeEach(() => tabs().reset());

  test('restore brings back tabs in order, dirty text and stale flags', () => {
    tabs().restore(
      'ws1',
      {
        tabs: [
          {uri: A, name: 'a.ts'},
          {uri: B, name: 'b.ts'},
        ],
        activeUri: B,
        dirty: {[B]: {text: 'typed', baseSize: 3, baseMtime: 1}},
      },
      [B],
    );
    expect(tabs().sessionId).toBe('ws1');
    expect(tabs().tabs.map(t => t.name)).toEqual(['a.ts', 'b.ts']);
    expect(tabs().dirty[B].text).toBe('typed');
    expect(tabs().dirty[A]).toBeUndefined();
    expect(tabs().stale[B]).toBe(true);
  });

  test('save is blocked on a stale tab until Keep my edits or Reload from disk', () => {
    tabs().restore(
      'ws1',
      {
        tabs: [{uri: A, name: 'a.ts'}, {uri: B, name: 'b.ts'}],
        activeUri: A,
        dirty: {
          [A]: {text: 'mine', baseSize: 3, baseMtime: 1},
          [B]: {text: 'other', baseSize: 3, baseMtime: 1},
        },
      },
      [A, B],
    );
    tabs().keepEdits(A, {size: 9, mtime: 2});
    expect(tabs().stale[A]).toBeUndefined();
    expect(tabs().dirty[A]).toEqual({text: 'mine', baseSize: 9, baseMtime: 2});
    tabs().saved(B); // Reload from disk drops the buffer
    expect(tabs().stale[B]).toBeUndefined();
    expect(tabs().dirty[B]).toBeUndefined();
  });

  test('markStale blocks save on an open tab only', () => {
    tabs().restore('ws1', null, []);
    tabs().open({uri: A, name: 'a.ts'});
    tabs().markStale(A);
    tabs().markStale(B);
    expect(tabs().stale).toEqual({[A]: true});
  });

  test('bufferText records dirty text against the load-time base; save clears it', () => {
    tabs().restore('ws1', null, []);
    tabs().open({uri: A, name: 'a.ts'});
    tabs().setBase(A, {size: 4, mtime: 7});
    tabs().setText(A, 'edit 1');
    tabs().setText(A, 'edit 2');
    expect(tabs().dirty[A]).toEqual({text: 'edit 2', baseSize: 4, baseMtime: 7});
    tabs().saved(A);
    expect(tabs().dirty[A]).toBeUndefined();
    tabs().setText(B, 'closed tab'); // late message for a tab that is not open
    expect(tabs().dirty[B]).toBeUndefined();
  });

  test('close and rename carry the buffer with the tab', () => {
    tabs().restore('ws1', null, []);
    tabs().open({uri: A, name: 'a.ts'});
    tabs().setText(A, 'x');
    tabs().rename(A, {uri: B, name: 'b.ts'});
    expect(tabs().tabs).toEqual([{uri: B, name: 'b.ts'}]);
    expect(tabs().dirty[B].text).toBe('x');
    tabs().close(B);
    expect(tabs().tabs).toEqual([]);
    expect(tabs().dirty).toEqual({});
  });

  describe('saveDone (#1, #28)', () => {
    beforeEach(() => {
      tabs().restore('ws1', null, []);
      tabs().open({uri: A, name: 'a.ts'});
      tabs().setBase(A, {size: 4, mtime: 7});
    });

    test('a bufferText that arrived during the save stays dirty, against the post-save base', () => {
      tabs().setText(A, 'saved text');
      const before = tabs().dirty[A];
      tabs().setText(A, 'saved text + typed during save');
      tabs().saveDone(A, 'saved text', before, {size: 10, mtime: 20});
      expect(tabs().dirty[A]).toEqual({text: 'saved text + typed during save', baseSize: 10, baseMtime: 20});
    });

    test('an older bufferText from before the save is dropped with the save', () => {
      tabs().setText(A, 'v3');
      const before = tabs().dirty[A];
      tabs().saveDone(A, 'v5', before, {size: 2, mtime: 9});
      expect(tabs().dirty[A]).toBeUndefined();
      // The same text streamed during the save is clean too.
      tabs().setText(A, 'v6');
      tabs().saveDone(A, 'v6', undefined, {size: 2, mtime: 9});
      expect(tabs().dirty[A]).toBeUndefined();
    });

    test('save, edit, process death, restore: the buffer is not flagged stale', () => {
      const onDisk = {size: 10, mtime: 20};
      tabs().saveDone(A, 'saved text', undefined, onDisk);
      tabs().setText(A, 'more edits');
      expect(isStale(tabs().dirty[A], onDisk)).toBe(false);
    });
  });

  test('a preview belongs to one group and leaves with its tab', () => {
    const s = useEditorTabs.getState;
    const A = {uri: 'saf:/ws/a.md', name: 'a.md'};
    const B = {uri: 'saf:/ws/b.md', name: 'b.md'};
    s().restore('ws', null, []);
    s().open(A);
    s().open(B);
    s().moveToGroup(B.uri, 1);
    s().setPreview(B.uri, 1, true);
    expect(s().previews).toEqual([{}, {[B.uri]: true}]);
    s().closeGroup(0);
    expect(s().previews).toEqual([{[B.uri]: true}, {}]);
    s().moveToGroup(B.uri, 1);
    expect(s().previews).toEqual([{}, {[B.uri]: true}]);
    s().closeGroup(1);
    expect(s().previews).toEqual([{}, {}]);
    s().setPreview(B.uri, 0, true);
    s().rename(B.uri, {uri: 'saf:/ws/c.md', name: 'c.md'});
    expect(s().previews[0]).toEqual({'saf:/ws/c.md': true});
    s().close('saf:/ws/c.md');
    s().open({uri: 'saf:/ws/c.md', name: 'c.md'});
    expect(s().previews).toEqual([{}, {}]);
    s().reset();
  });

  describe('Keep Open', () => {
    beforeEach(() => {
      tabs().restore('ws1', null, []);
      tabs().open({uri: A, name: 'a.ts'});
      tabs().open({uri: B, name: 'b.ts'});
    });

    test('togglePin pins and unpins a tab', () => {
      tabs().togglePin(A);
      expect(tabs().pinned).toEqual({[A]: true});
      tabs().togglePin(A);
      expect(tabs().pinned).toEqual({});
    });

    test('closing, renaming and restoring keep the pin set in step', () => {
      tabs().togglePin(A);
      tabs().togglePin(B);
      tabs().rename(A, {uri: 'content://tree/demo/document/c.ts', name: 'c.ts'});
      expect(Object.keys(tabs().pinned).sort()).toEqual([B, 'content://tree/demo/document/c.ts'].sort());
      tabs().close(B);
      expect(tabs().pinned).toEqual({'content://tree/demo/document/c.ts': true});
      tabs().restore('ws1', null, []);
      expect(tabs().pinned).toEqual({});
    });
  });

  describe('split groups', () => {
    const C = 'content://tree/demo/document/c.ts';
    const names = (group: 0 | 1) => groupUris(tabs(), group).map(uri => uri.split('/').pop());
    beforeEach(() => {
      tabs().restore('ws1', null, []);
      [A, B, C].forEach(uri => tabs().open({uri, name: uri.split('/').pop() as string}));
    });

    test('group 0 is today\'s list and group 1 is empty until split', () => {
      expect(names(0)).toEqual(['a.ts', 'b.ts', 'c.ts']);
      expect(names(1)).toEqual([]);
      expect(isSplit(tabs())).toBe(false);
    });

    test('moving a tab to group 1 splits; the source group keeps its other tabs', () => {
      tabs().open({uri: B, name: 'b.ts'}, 0);
      tabs().moveToGroup(B, 1);
      expect(isSplit(tabs())).toBe(true);
      expect(names(0)).toEqual(['a.ts', 'c.ts']);
      expect(names(1)).toEqual(['b.ts']);
      expect(tabs().active).toEqual([C, B]);
      expect(tabs().tabs).toHaveLength(3);
    });

    test('the last tab of group 0 is copied, not moved', () => {
      tabs().close(B);
      tabs().close(C);
      tabs().moveToGroup(A, 1);
      expect(names(0)).toEqual(['a.ts']);
      expect(names(1)).toEqual(['a.ts']);
    });

    test('closing the shown tab of the unfocused group gives that group a fallback and leaves the other alone', () => {
      tabs().moveToGroup(B, 1);
      tabs().moveToGroup(A, 1);
      expect(tabs().active).toEqual([C, A]);
      tabs().close(A);
      expect(tabs().active).toEqual([C, B]);
      expect(names(0)).toEqual(['c.ts']);
      expect(names(1)).toEqual(['b.ts']);
      expect(isSplit(tabs())).toBe(true);
    });

    test('a deleted file shown in both groups leaves both; each group falls back to its own tab', () => {
      tabs().moveToGroup(B, 1);
      tabs().open({uri: A, name: 'a.ts'}, 1);
      tabs().open({uri: A, name: 'a.ts'}, 0);
      expect(tabs().active).toEqual([A, A]);
      tabs().setText(A, 'typed');
      tabs().close(A);
      expect(tabs().tabs.map(t => t.uri)).toEqual([B, C]);
      expect(tabs().dirty[A]).toBeUndefined();
      expect(tabs().active).toEqual([C, B]);
      expect(names(0)).toEqual(['c.ts']);
      expect(names(1)).toEqual(['b.ts']);
    });

    test('a deleted file that was the only tab of a group ends the split', () => {
      tabs().moveToGroup(B, 1);
      tabs().close(B);
      expect(isSplit(tabs())).toBe(false);
      expect(tabs().active).toEqual([C, null]);
    });

    test('the same file in both groups is one tab entry and one buffer', () => {
      tabs().open({uri: A, name: 'a.ts'}, 1);
      expect(tabs().tabs.filter(t => t.uri === A)).toHaveLength(1);
      expect(names(0)).toContain('a.ts');
      expect(names(1)).toEqual(['a.ts']);
      tabs().setText(A, 'typed');
      expect(tabs().dirty[A].text).toBe('typed');
    });

    test('opening in group 1 adds there and shows it; opening in group 0 a file only group 1 has shows it in both', () => {
      tabs().moveToGroup(B, 1);
      tabs().open({uri: B, name: 'b.ts'}, 0);
      expect(names(0)).toContain('b.ts');
      expect(names(1)).toEqual(['b.ts']);
      expect(tabs().active[0]).toBe(B);
    });

    test('dropFromGroup leaves a file open in the other group and closes the last one', () => {
      tabs().open({uri: A, name: 'a.ts'}, 1);
      expect(tabs().dropFromGroup(A, 1)).toBe(true);
      expect(isSplit(tabs())).toBe(false);
      tabs().moveToGroup(B, 1);
      expect(tabs().dropFromGroup(B, 1)).toBe(false);
      expect(tabs().tabs.map(t => t.name)).toEqual(['a.ts', 'c.ts']);
    });

    test('closing group 1 moves its tabs to group 0, deduped', () => {
      tabs().moveToGroup(B, 1);
      tabs().open({uri: A, name: 'a.ts'}, 1);
      tabs().closeGroup(1);
      expect(isSplit(tabs())).toBe(false);
      expect(names(0)).toEqual(['a.ts', 'c.ts', 'b.ts']);
      expect(tabs().tabs).toHaveLength(3);
      expect(tabs().keep).toBe(0);
    });

    test('closing group 0 makes group 1 the only group and keeps its buffer', () => {
      tabs().moveToGroup(B, 1);
      tabs().closeGroup(0);
      expect(names(0)).toEqual(['b.ts', 'a.ts', 'c.ts']);
      expect(tabs().active[0]).toBe(B);
      expect(tabs().keep).toBe(1);
      expect(isSplit(tabs())).toBe(false);
    });

    test('closing the last tab of group 1 ends the split; of group 0 hands over to group 1', () => {
      tabs().moveToGroup(B, 1);
      tabs().close(B);
      expect(isSplit(tabs())).toBe(false);
      expect(tabs().keep).toBe(0);
      tabs().moveToGroup(C, 1);
      tabs().close(A);
      expect(names(0)).toEqual(['c.ts']);
      expect(isSplit(tabs())).toBe(false);
      expect(tabs().keep).toBe(1);
    });

    test('rename keeps both groups and the active tab in step', () => {
      tabs().moveToGroup(B, 1);
      tabs().rename(B, {uri: 'content://tree/demo/document/z.ts', name: 'z.ts'});
      expect(names(1)).toEqual(['z.ts']);
      expect(tabs().active[1]).toBe('content://tree/demo/document/z.ts');
      expect(tabs().moved['content://tree/demo/document/z.ts']).toBe(true);
    });

    test('fraction is clamped', () => {
      tabs().setFraction(0.01);
      expect(tabs().fraction).toBe(MIN_SPLIT_FRACTION);
      tabs().setFraction(2);
      expect(tabs().fraction).toBe(1 - MIN_SPLIT_FRACTION);
      tabs().setFraction(NaN);
      expect(tabs().fraction).toBe(0.5);
    });

    test('portrait merges the groups into group 0 and landscape restores the split', () => {
      tabs().moveToGroup(B, 1);
      tabs().setFraction(0.3);
      tabs().fold(1);
      expect(isSplit(tabs())).toBe(false);
      expect(names(0)).toEqual(['a.ts', 'b.ts', 'c.ts']);
      expect(tabs().active[0]).toBe(B);
      expect(tabs().keep).toBe(1);
      tabs().open({uri: 'content://tree/demo/document/d.ts', name: 'd.ts'});
      expect(tabs().unfold()).toBe(true);
      expect(names(1)).toEqual(['b.ts']);
      expect(names(0)).toEqual(['a.ts', 'c.ts', 'd.ts']);
      expect(tabs().fraction).toBe(0.3);
    });

    test('a tab closed in portrait is gone after the restore; no group 1 left means no split', () => {
      tabs().moveToGroup(B, 1);
      tabs().fold(0);
      tabs().close(B);
      expect(tabs().unfold()).toBe(false);
      expect(isSplit(tabs())).toBe(false);
      expect(tabs().unfold()).toBe(false);
    });

    test('fold without a split and reset leave nothing behind', () => {
      tabs().fold(0);
      expect(tabs().folded).toBeNull();
      tabs().moveToGroup(B, 1);
      tabs().reset();
      expect(isSplit(tabs())).toBe(false);
      expect(tabs().tabs).toEqual([]);
    });
  });

  describe('mirror uri', () => {
    const TREE = 'content://com.android.externalstorage.documents/tree/primary%3Abrcode_development';
    const WS = `${TREE}/document/primary%3Abrcode_development%2FREADME.md`;
    const ROOT = '/data/user/0/com.brcode.app/files/workspaces/56c1f0ff3cf5c1a0';
    const MIRROR = `file://${ROOT}/README.md`;
    const identity = (safTreeUri: string | null = TREE): WorkspaceIdentity => ({
      id: '56c1f0ff3cf5c1a0',
      folders: [{uri: 'brcode-saf:/brcode_development', name: 'brcode_development', index: 0}],
      posixRoot: `file://${ROOT}`,
      safTreeUri,
      policy: 'mirror',
    });
    const dirty = (text: string) => ({text, baseSize: 3, baseMtime: 1});

    beforeEach(() => setPublishedIdentity(identity()));
    afterAll(() => setPublishedIdentity(null));

    test('the store keys a tab by the uri it is given', () => {
      tabs().open({uri: MIRROR, name: 'README.md'});
      expect(tabs().tabs).toEqual([{uri: MIRROR, name: 'README.md'}]);
    });

    test('a mirror file:// uri maps to its workspace document uri', () => {
      expect(toWorkspaceUri(MIRROR)).toBe(WS);
      expect(toWorkspaceUri(`file://${ROOT}/src/my%20file.ts`)).toBe(
        `${TREE}/document/primary%3Abrcode_development%2Fsrc%2Fmy%20file.ts`,
      );
    });

    test('a uri outside the mirror, or a provider without path ids, stays as it is', () => {
      expect(toWorkspaceUri('file:///data/user/0/com.brcode.app/files/other/a.ts')).toBe('file:///data/user/0/com.brcode.app/files/other/a.ts');
      expect(toWorkspaceUri(`file://${ROOT}/../x.ts`)).toBe(`file://${ROOT}/../x.ts`);
      setPublishedIdentity(identity('content://com.android.providers.downloads.documents/tree/downloads'));
      expect(toWorkspaceUri(MIRROR)).toBe(MIRROR);
    });

    test('restore keeps one tab for a file saved under both uris; unsaved text in one is kept', () => {
      tabs().restore(
        'ws1',
        {
          tabs: [{uri: WS, name: 'README.md'}, {uri: MIRROR, name: 'README.md'}],
          activeUri: MIRROR,
          dirty: {[MIRROR]: dirty('typed')},
        },
        [MIRROR],
      );
      expect(tabs().tabs).toEqual([{uri: WS, name: 'README.md'}]);
      expect(tabs().dirty).toEqual({[WS]: dirty('typed')});
      expect(tabs().stale).toEqual({[WS]: true});
    });

    test('restore with two different unsaved texts keeps both in the workspace tab and blocks save', () => {
      tabs().restore(
        'ws1',
        {
          tabs: [{uri: MIRROR, name: 'README.md'}, {uri: WS, name: 'README.md'}],
          activeUri: WS,
          dirty: {[MIRROR]: dirty('from mirror'), [WS]: dirty('from workspace')},
        },
        [],
      );
      expect(tabs().tabs).toEqual([{uri: WS, name: 'README.md'}]);
      expect(tabs().dirty[WS].text).toBe('<<<<<<< workspace\nfrom workspace\n=======\nfrom mirror\n>>>>>>> mirror\n');
      expect(tabs().stale[WS]).toBe(true);
    });

    test('the joined buffer is stale on every boot until the user picks', () => {
      tabs().restore(
        'ws1',
        {
          tabs: [{uri: MIRROR, name: 'README.md'}, {uri: WS, name: 'README.md'}],
          activeUri: WS,
          dirty: {[MIRROR]: dirty('from mirror'), [WS]: dirty('from workspace')},
        },
        [],
      );
      const joined = tabs().dirty[WS];
      expect(isStale(joined, {size: 3, mtime: 1})).toBe(true);
      expect(isStale(joined, {size: joined.text.length, mtime: null})).toBe(true);
      // Keep my edits rebases on the current file, so the buffer saves normally afterwards.
      tabs().keepEdits(WS, {size: 3, mtime: 1});
      expect(tabs().stale[WS]).toBeUndefined();
      expect(isStale(tabs().dirty[WS], {size: 3, mtime: 1})).toBe(false);
    });

    test('restore leaves a lone file:// tab and entry alone', () => {
      tabs().restore(
        'ws1',
        {
          tabs: [{uri: MIRROR, name: 'README.md'}],
          activeUri: MIRROR,
          dirty: {[MIRROR]: dirty('typed')},
        },
        [MIRROR],
      );
      expect(tabs().tabs).toEqual([{uri: MIRROR, name: 'README.md'}]);
      expect(tabs().dirty).toEqual({[MIRROR]: dirty('typed')});
      expect(tabs().stale).toEqual({[MIRROR]: true});
    });

    test('restore with the same unsaved text in both keeps it once', () => {
      tabs().restore(
        'ws1',
        {
          tabs: [{uri: WS, name: 'README.md'}, {uri: MIRROR, name: 'README.md'}],
          activeUri: WS,
          dirty: {[WS]: dirty('same'), [MIRROR]: dirty('same')},
        },
        [],
      );
      expect(tabs().dirty).toEqual({[WS]: dirty('same')});
      expect(tabs().stale).toEqual({});
    });
  });
});

describe('hot exit of untitled files', () => {
  const U = {uri: 'untitled:Untitled-1', name: 'Untitled-1'};
  const EMPTY_U = {uri: 'untitled:Untitled-2', name: 'Untitled-2'};

  beforeEach(() => tabs().reset());
  afterEach(() => registerHotExit());

  test('text, tabs and the active tab survive the app dying, not stale, until closed or saved', async () => {
    const files = new Map<string, string>();
    registerHotExit({
      dir: '/hot-exit',
      read: async path => files.get(path) ?? null,
      write: async (path, text) => {
        files.set(path, text);
      },
      stat: async () => null,
    });
    const Probe = () => {
      useHotExit();
      return null;
    };
    let root!: ReturnType<typeof create>;
    act(() => {
      root = create(createElement(Probe));
    });
    act(() => {
      tabs().restore('ws1', null, []);
      tabs().open(U);
      tabs().open(EMPTY_U);
      useWorkspaceStore.getState().setSelectedUri(U.uri);
      tabs().setText(U.uri, 'typed');
    });
    await flushHotExit();
    const saved = await loadHotExit('ws1');
    expect(saved?.tabs).toEqual([U, EMPTY_U]);
    expect(saved?.activeUri).toBe(U.uri);
    expect(saved?.dirty[U.uri].text).toBe('typed');
    expect(await staleUris(saved!.dirty)).toEqual([]);

    // Closed with "don't save", or saved under a name: neither comes back.
    act(() => {
      tabs().close(U.uri);
      tabs().rename(EMPTY_U.uri, {uri: A, name: 'a.ts'});
    });
    await flushHotExit();
    const after = await loadHotExit('ws1');
    expect(after?.tabs).toEqual([{uri: A, name: 'a.ts'}]);
    expect(after?.dirty).toEqual({});
    act(() => root.unmount());
  });

  test('a new untitled file skips the names of the restored tabs', () => {
    tabs().restore('ws1', {tabs: [U, EMPTY_U], activeUri: null, dirty: {}}, []);
    let seq = 0;
    const next = () => ({uri: `untitled:Untitled-${++seq}`, name: `Untitled-${seq}`});
    expect(newUntitled(next).name).toBe('Untitled-3');
  });
});
