/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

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
});
