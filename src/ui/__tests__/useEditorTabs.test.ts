/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {isStale} from '../../host/hotExit';
import {useEditorTabs} from '../useEditorTabs';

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
});
