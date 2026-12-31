/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {DeviceEventEmitter} from 'react-native';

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

jest.mock('../app', () => ({
  capabilities: jest.fn(() => ({loader: true, abi: 'arm64-v8a'})),
}));

jest.mock('../../../specs/NativeBRCoreApp', () => ({
  __esModule: true,
  default: {appDirs: () => ({appRoot: '/data/files', nativeLibDir: '/data/lib'})},
}));

jest.mock('../messages', () => ({showMessage: jest.fn(() => Promise.resolve())}));

// One extension file that vsix-unpack.js replaced by its marker.
jest.mock('../../core/extHost', () => ({extHostDirs: () => ({extensionsDir: '/data/files/extensions'})}));
jest.mock('../../../specs/NativeBRCoreFS', () => ({
  __esModule: true,
  default: {
    mirrorStat: async (_root: string, rel: string) => (rel === 'a.b-1/bin/tool' ? {size: 22} : null),
    posixReadText: async () => 'BRCODE_NATIVE_BLOCKED\n',
  },
}));

import {capabilities} from '../app';
import {openInBrowser} from '../browserLink';
import {showMessage} from '../messages';
import {syncPosix} from '../mirror';
import * as pty from '../pty';
import {runActive} from '../run';
import {
  connectTerminals,
  killExtensionTerminals,
  create,
  createExtensionTerminal,
  get,
  hide,
  kill,
  list,
  resize,
  setActive,
  setVisible,
  show,
  subscribe,
  terminalRequest,
  type TerminalEvent,
} from '../terminals';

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

// Lets an exit's debounced mirror sync fire before the environment is torn down.
afterAll(() => new Promise<void>(r => setTimeout(r, 1100)));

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
  output.p2 = [{type: 'data', bytes: '$ '}];
  output.p3 = [{type: 'data', bytes: '$ '}];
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

const request = (over: Record<string, unknown> = {}) => ({extHostTerminalId: 'uuid', ...over});

test('user terminals take the lowest free number; extension names are suffixed on a clash', async () => {
  const one = await create();
  const two = await create();
  await kill(one.id);
  expect([(await create()).name, two.name]).toEqual(['Terminal 1', 'Terminal 2']);
  expect((await createExtensionTerminal(request({name: 'dev'}), true)).name).toBe('dev');
  expect((await createExtensionTerminal(request({name: 'dev'}), true)).name).toBe('dev (2)');
  expect((await createExtensionTerminal(request(), true)).name).toBe('bash');
});

test('killing the active entry activates its visible neighbour, unless asked not to', async () => {
  const a = await create();
  await create({hidden: true});
  const b = await create();
  const c = await create();
  setActive(a.id);
  await terminalRequest('dispose', {id: a.id});
  expect(b.active).toBe(true);
  await kill(b.id, {activateNeighbour: false});
  expect(c.active).toBe(false);
});

test('an extension terminal gets its cwd, env and hidden flag, and show reveals it', async () => {
  const answer = await createExtensionTerminal(
    request({cwd: {scheme: 'file', path: '/w/sub'}, env: {A: '1', B: null}, hideFromUser: true}),
    true,
  );
  expect(spawn).toHaveBeenCalledWith({args: [], cwd: '/w/sub', anyCwdUnderFiles: true, env: {A: '1'}, unsetEnv: ['B']});
  expect(get(answer.id)).toMatchObject({hidden: true, extHostTerminalId: 'uuid', pid: answer.pid});
  await terminalRequest('show', {id: answer.id});
  expect(get(answer.id)).toMatchObject({hidden: false, active: true});
});

test('an untrusted workspace spawns nothing and still gets an id', async () => {
  const answer = await createExtensionTerminal(request(), false);
  expect(answer).toMatchObject({id: expect.any(Number), error: 'the workspace is not trusted'});
  expect(spawn).not.toHaveBeenCalled();
  expect(list()).toEqual([]);
  expect(showMessage).toHaveBeenCalledTimes(1);
});

test('a spawn failure is answered with an id and the error', async () => {
  spawn.mockRejectedValueOnce(new Error('outside posixRoot'));
  await expect(createExtensionTerminal(request({cwd: '/etc'}), true)).resolves.toMatchObject({error: 'outside posixRoot'});
  expect(list()).toEqual([]);
});

test('full flavor runs a custom shellPath through bash', async () => {
  await createExtensionTerminal(request({shellPath: '/usr/bin/zsh', shellArgs: ['-l']}), true);
  expect(spawn.mock.calls[0][0]).toMatchObject({args: ['-c', 'exec "$0" "$@"', '/usr/bin/zsh', '-l'], strictShell: true});
  expect(spawn.mock.calls[0][0].shell).toBeUndefined();
});

test('play flavor drops a custom shellPath and its args, and says it once', async () => {
  (capabilities as jest.Mock).mockReturnValue({loader: false, abi: 'arm64-v8a'});
  (showMessage as jest.Mock).mockClear();
  await createExtensionTerminal(request({shellPath: '/sdcard/zsh', shellArgs: '-l'}), true);
  await createExtensionTerminal(request({shellPath: '/sdcard/zsh'}), true);
  await createExtensionTerminal(request({shellPath: '/data/files/bin/bash'}), true);
  expect(spawn.mock.calls[0][0]).toMatchObject({args: []});
  expect(spawn.mock.calls[0][0].shell).toBeUndefined();
  expect(spawn.mock.calls[2][0]).toMatchObject({shell: '/data/files/bin/bash'});
  expect(showMessage).toHaveBeenCalledTimes(1);
  expect(showMessage).toHaveBeenCalledWith(expect.objectContaining({message: expect.stringContaining('/sdcard/zsh')}));
});

test("play flavor runs Android's own shell with its args", async () => {
  (capabilities as jest.Mock).mockReturnValue({loader: false, abi: 'arm64-v8a'});
  await createExtensionTerminal(request({shellPath: '/system/bin/sh', shellArgs: ['-l']}), true);
  expect(spawn.mock.calls[0][0]).toMatchObject({shell: '/system/bin/sh', args: ['-l'], strictShell: true});
});

test('play flavor refuses a terminal that would run the linker or a removed program', async () => {
  (capabilities as jest.Mock).mockReturnValue({loader: false, abi: 'arm64-v8a'});
  const marker = '/data/files/extensions/a.b-1/bin/tool';
  for (const launch of [
    {shellPath: '/system/bin/linker64', shellArgs: ['/data/files/x']},
    {shellPath: '/system/bin/sh', shellArgs: ['-c', 'linker64 /data/files/x']},
    {shellArgs: ['-c', 'exec /apex/com.android.runtime/bin/linker64 ./x']},
    {shellPath: marker},
    {shellPath: '/system/bin/sh', shellArgs: ['-c', `${marker} --help`]},
  ]) {
    await expect(createExtensionTerminal(request(launch), true)).resolves.toMatchObject({error: expect.stringContaining('BRCODE_NATIVE_BLOCKED')});
  }
  expect(spawn).not.toHaveBeenCalled();
  await createExtensionTerminal(request({shellPath: '/system/bin/sh', shellArgs: ['-c', 'echo linker']}), true);
  expect(spawn).toHaveBeenCalledTimes(1);
});

test('play flavor does not run a shellPath that leaves the bundled directories with ..', async () => {
  (capabilities as jest.Mock).mockReturnValue({loader: false, abi: 'arm64-v8a'});
  for (const shellPath of ['/data/files/bin/../x/zsh', '/data/lib/../zsh']) {
    await createExtensionTerminal(request({shellPath, shellArgs: ['a.py']}), true);
  }
  for (const [options] of spawn.mock.calls) {
    expect(options).toMatchObject({args: []});
    expect(options.shell).toBeUndefined();
  }
  expect(spawn).toHaveBeenCalledTimes(2);
});

test('the 21st open extension terminal is refused, also while the others are still spawning', async () => {
  await create();
  const answers = await Promise.all(Array.from({length: 21}, () => createExtensionTerminal(request(), true)));
  expect(answers.filter(a => a.error)).toEqual([expect.objectContaining({error: '20 extension terminals are already open; close some first'})]);
  expect(spawn).toHaveBeenCalledTimes(21);
  expect(showMessage).toHaveBeenCalledTimes(1);
  await kill(answers[0].id);
  expect((await createExtensionTerminal(request(), true)).error).toBeUndefined();
});

test('connect replays the live entries, then reports user opens, exits and closes once', async () => {
  const sent: Record<string, unknown>[] = [];
  const user = await create();
  setActive(user.id);
  connectTerminals(event => sent.push(event));
  expect(sent).toEqual([
    {type: 'terminalEvent', kind: 'replay', active: user.id, terminals: [expect.objectContaining({id: user.id, extHostTerminalId: undefined})]},
  ]);
  sent.length = 0;
  const owned = await createExtensionTerminal(request(), true);
  expect(sent).toEqual([]);
  const other = await create({hidden: true});
  expect(sent).toEqual([expect.objectContaining({kind: 'opened'})]);
  sent.length = 0;
  output[other.ptyId] = [{type: 'exit', code: 5}];
  setVisible(other.id);
  await new Promise<void>(r => setTimeout(r, 120));
  setVisible(null);
  await kill(other.id);
  await terminalRequest('dispose', {id: owned.id});
  expect(sent).toEqual([
    {type: 'terminalEvent', kind: 'closed', id: other.id, exitCode: 5, reason: 2},
    {type: 'terminalEvent', kind: 'closed', id: owned.id, reason: 4},
  ]);
  connectTerminals(() => {});
});

test('a manual restart kills the extension terminal only', async () => {
  const user = await create();
  const owned = await createExtensionTerminal(request(), true);
  killExtensionTerminals();
  expect(list().map(entry => entry.id)).toEqual([user.id]);
  expect(nativeKill.mock.calls).toEqual([['p2']]);
  expect(get(owned.id)).toBeUndefined();
});

test('after a crash the user terminal is replayed on the next ready, the extension one is gone', async () => {
  const user = await create();
  await createExtensionTerminal(request(), true);
  const sent: Record<string, unknown>[] = [];
  connectTerminals(event => sent.push(event));
  sent.length = 0;
  killExtensionTerminals();
  // The dead host is told nothing.
  expect(sent).toEqual([]);
  connectTerminals(event => sent.push(event));
  expect(sent).toEqual([expect.objectContaining({kind: 'replay', terminals: [expect.objectContaining({id: user.id})]})]);
  connectTerminals(() => {});
});

test('a terminal still spawning when the host goes away is killed', async () => {
  const pending = createExtensionTerminal(request(), true);
  killExtensionTerminals();
  await pending;
  expect(list()).toEqual([]);
});

test('Run types its line only after the prompt, so it shows once', async () => {
  const running = runActive('content://saf/app.js');
  for (let i = 0; i < 5; i++) {
    await tick();
  }
  expect(nativeWrite).not.toHaveBeenCalled();
  output.p1 = [{type: 'data', bytes: '$ '}];
  setVisible(list()[0].id);
  await running;
  expect(nativeWrite).toHaveBeenCalledWith('p1', 'node app.js\n');
  setVisible(null);
});

test('output of a hidden terminal arrives on the native event, with no timer', async () => {
  jest.useFakeTimers();
  try {
    const screenOf = await create({hidden: true});
    const settle = async () => {
      for (let i = 0; i < 20; i++) {
        await Promise.resolve();
      }
    };
    await settle(); // idle now
    output.p1 = [{type: 'data', bytes: 'one\n'}];
    DeviceEventEmitter.emit('brcodeOutput', 'p1');
    await settle();
    expect(screenOf.screen.lines).toEqual(['one']);

    // An event between a read and its answer: no sleep, one more read.
    let answer!: (event: pty.PtyEvent) => void;
    read.mockImplementationOnce(() => new Promise(resolve => (answer = resolve)));
    DeviceEventEmitter.emit('brcodeOutput', 'p1');
    await settle();
    output.p1 = [{type: 'data', bytes: 'two\n'}];
    DeviceEventEmitter.emit('brcodeOutput', 'p1');
    answer({type: 'data', bytes: ''});
    await settle();
    expect(screenOf.screen.lines).toEqual(['one', 'two']);

    // A lone NUL, what an attached terminal view sends, is output that shows nothing.
    events = [];
    output.p1 = [{type: 'data', bytes: '\u0000'}];
    DeviceEventEmitter.emit('brcodeOutput', 'p1');
    await settle();
    expect(events).toContainEqual({type: 'output', id: screenOf.id});
    expect(screenOf.screen).toMatchObject({lines: ['one', 'two'], cur: ''});
  } finally {
    jest.useRealTimers();
  }
});
