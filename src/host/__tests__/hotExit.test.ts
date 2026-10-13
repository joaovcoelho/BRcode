/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {
  flushHotExit,
  isStale,
  loadHotExit,
  registerHotExit,
  scheduleHotExit,
  staleUris,
  type HotExitState,
} from '../hotExit';

const A = 'content://tree/demo/document/a.ts';
const B = 'content://tree/demo/document/b.ts';

function memoryIo(stats: Record<string, {size: number; mtime: number | null}> = {}) {
  const files = new Map<string, string>();
  return {
    files,
    io: {
      dir: '/data/files/user/hot-exit',
      read: async (path: string) => files.get(path) ?? null,
      write: async (path: string, text: string) => {
        files.set(path, text);
      },
      stat: async (uri: string) => stats[uri] ?? null,
    },
  };
}

const twoDirty: HotExitState = {
  tabs: [
    {uri: A, name: 'a.ts'},
    {uri: B, name: 'b.ts'},
  ],
  activeUri: B,
  dirty: {
    [A]: {text: 'alpha edited', baseSize: 5, baseMtime: 100},
    [B]: {text: 'beta edited', baseSize: 4, baseMtime: null},
  },
};

describe('hot exit (R2, KTD11)', () => {
  afterEach(() => registerHotExit());

  test('dirty text for two tabs is written and restored in order with dirty flags', async () => {
    const {io, files} = memoryIo();
    registerHotExit(io);
    scheduleHotExit('ws1', twoDirty);
    await flushHotExit();
    expect([...files.keys()]).toEqual(['/data/files/user/hot-exit/ws1.json']);
    const restored = await loadHotExit('ws1');
    expect(restored).toEqual(twoDirty);
    expect(restored?.tabs.map(t => t.uri)).toEqual([A, B]);
    expect(Object.keys(restored?.dirty ?? {})).toEqual([A, B]);
  });

  test('writes coalesce: the last scheduled state wins and lands within the debounce', async () => {
    jest.useFakeTimers();
    try {
      const {io, files} = memoryIo();
      registerHotExit(io);
      scheduleHotExit('ws1', {...twoDirty, activeUri: A});
      scheduleHotExit('ws1', twoDirty);
      expect(files.size).toBe(0);
      jest.advanceTimersByTime(500);
      await flushHotExit();
      expect(JSON.parse(files.get('/data/files/user/hot-exit/ws1.json')!).activeUri).toBe(B);
    } finally {
      jest.useRealTimers();
    }
  });

  test('a buffer saved after a hot-exit write is cleared from the dirty map on the next write', async () => {
    const {io} = memoryIo();
    registerHotExit(io);
    scheduleHotExit('ws1', twoDirty);
    await flushHotExit();
    const rest = {...twoDirty.dirty};
    delete rest[A];
    scheduleHotExit('ws1', {...twoDirty, dirty: rest});
    await flushHotExit();
    const restored = await loadHotExit('ws1');
    expect(Object.keys(restored?.dirty ?? {})).toEqual([B]);
    expect(restored?.tabs).toHaveLength(2);
  });

  test('a corrupt hot-exit file is ignored', async () => {
    const {io, files} = memoryIo();
    registerHotExit(io);
    files.set('/data/files/user/hot-exit/ws1.json', '{"tabs":[{"uri":');
    await expect(loadHotExit('ws1')).resolves.toBeNull();
    files.set('/data/files/user/hot-exit/ws1.json', '"just a string"');
    await expect(loadHotExit('ws1')).resolves.toBeNull();
    await expect(loadHotExit('missing')).resolves.toBeNull();
  });

  test('restored dirty buffers whose file changed on disk are stale', async () => {
    const {io} = memoryIo({
      [A]: {size: 5, mtime: 100}, // unchanged
      [B]: {size: 6, mtime: null}, // grew: changed outside BRcode
    });
    registerHotExit(io);
    await expect(staleUris(twoDirty.dirty)).resolves.toEqual([B]);
    expect(isStale({text: '', baseSize: 5, baseMtime: 100}, {size: 5, mtime: 200})).toBe(true);
    expect(isStale({text: '', baseSize: 5, baseMtime: 100}, null)).toBe(true);
    expect(isStale({text: '', baseSize: 5, baseMtime: null}, {size: 5, mtime: 200})).toBe(false);
  });
});
