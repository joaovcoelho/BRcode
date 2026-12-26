/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

jest.mock('../pty', () => ({
  spawn: jest.fn(),
  write: jest.fn(),
  read: jest.fn(),
  resize: jest.fn(),
  kill: jest.fn(),
}));

jest.mock('../mirror', () => ({syncPosix: jest.fn(() => Promise.resolve({})), syncFile: jest.fn(async () => ({}))}));

jest.mock('../browserLink', () => ({openInBrowser: jest.fn(() => Promise.resolve())}));

jest.mock('../workspace', () => ({relativeToWorkspace: () => 'app.js'}));

jest.mock('../../core/workspace', () => ({getPublishedIdentity: () => ({posixRoot: '/w'})}));

import {openInBrowser} from '../browserLink';
import {syncPosix} from '../mirror';
import * as pty from '../pty';
import {runActive} from '../run';
import {create, get, hide, kill, list, resize, setVisible, show, subscribe, type TerminalEvent} from '../terminals';

const spawn = pty.spawn as jest.Mock;
const read = pty.read as jest.Mock;
const nativeKill = pty.kill as jest.Mock;
const nativeWrite = pty.write as jest.Mock;

const tick = () => new Promise<void>(r => setTimeout(r, 0));

/** Output queued per native session; an empty queue reads as no data. */
let output: {[ptyId: string]: pty.PtyEvent[]};
let events: TerminalEvent[];
let unsubscribe: () => void;

beforeEach(() => {
  jest.clearAllMocks();
  let count = 0;
  output = {};
  events = [];
  spawn.mockImplementation(async () => ({id: `p${++count}`, pid: 100 + count, title: 'bash', cwd: '/w'}));
  read.mockImplementation(async (id: string) => output[id]?.shift() ?? {type: 'data', bytes: ''});
  nativeKill.mockResolvedValue({type: 'exit', code: 0});
  nativeWrite.mockResolvedValue(undefined);
  unsubscribe = subscribe(event => events.push(event));
});

afterEach(async () => {
  unsubscribe();
  await Promise.all(list().map(entry => kill(entry.id)));
});

test('a never-attached terminal raises its open-URL request', async () => {
  output.p1 = [{type: 'data', bytes: '\x1b]7777;open;https://x.test/a\x07'}];
  await create({hidden: true});
  await tick();
  expect(openInBrowser).toHaveBeenCalledWith('https://x.test/a');
});

test('a never-attached terminal reports its exit code and keeps its entry', async () => {
  output.p1 = [{type: 'exit', code: 3}];
  const {id} = await create();
  await tick();
  expect(events).toContainEqual({type: 'exit', id, code: 3});
  expect(get(id)!.exitCode).toBe(3);
  await resize(id, 80, 24);
  expect(pty.resize).not.toHaveBeenCalled();
  // The mirror sync is debounced by 1 s.
  await new Promise<void>(r => setTimeout(r, 1100));
  expect(syncPosix).toHaveBeenCalledTimes(1);
});

test('kill removes the entry and calls the native kill once', async () => {
  const {id} = await create();
  await kill(id);
  await kill(id);
  expect(get(id)).toBeUndefined();
  expect(nativeKill).toHaveBeenCalledTimes(1);
  expect(nativeKill).toHaveBeenCalledWith('p1');
});

test('a second Run kills the old Run entry only, also when both are still starting', async () => {
  const shell = await create({name: 'Run', extHostTerminalId: 'ext'});
  const first = await runActive('file:///w/app.js');
  const second = await runActive('file:///w/app.js');
  expect(second!.name).toBe('Run');
  expect(second!.id).toBeGreaterThan(first!.id);
  expect(nativeKill.mock.calls).toEqual([[first!.ptyId]]);
  await Promise.all([runActive('file:///w/app.js'), runActive('file:///w/app.js')]);
  expect(list().map(entry => entry.name)).toEqual(['Run', 'Run']);
  expect(get(shell.id)).toBeDefined();
});

test('show reveals and activates; hide does nothing on an entry that is not active', async () => {
  const a = await create({hidden: true});
  const b = await create();
  show(a.id);
  expect(a).toMatchObject({hidden: false, active: true});
  events = [];
  hide(b.id);
  expect(events).toEqual([]);
  hide(a.id);
  expect(events).toEqual([{type: 'hide', id: a.id}]);
});

test('an idle terminal off screen is polled less often; output or becoming visible resets it', async () => {
  jest.useFakeTimers();
  try {
    const {id} = await create();
    // Reads at 0, 50, 150, 350, 750, 1550, 2550, 3550 ms.
    await jest.advanceTimersByTimeAsync(3550);
    expect(read).toHaveBeenCalledTimes(8);

    // Output resets the delay: the data read, one more at once, then 50 ms later.
    output.p1 = [{type: 'data', bytes: 'x'}];
    await jest.advanceTimersByTimeAsync(1000);
    expect(read).toHaveBeenCalledTimes(10);
    await jest.advanceTimersByTimeAsync(50);
    expect(read).toHaveBeenCalledTimes(11);

    await jest.advanceTimersByTimeAsync(3500);
    read.mockClear();
    setVisible(id);
    await jest.advanceTimersByTimeAsync(500);
    expect(read).toHaveBeenCalledTimes(11);
  } finally {
    setVisible(null);
    jest.useRealTimers();
  }
});
