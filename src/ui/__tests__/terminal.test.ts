/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {FileError} from '../../host/files';

jest.mock('../../host/pty', () => ({
  spawn: jest.fn(),
  write: jest.fn(),
  read: jest.fn(),
  resize: jest.fn(),
  kill: jest.fn(),
}));

jest.mock('../../host/workspace', () => ({
  getWorkspaceIdentity: jest.fn(),
}));

jest.mock('../../host/mirror', () => ({
  syncPosix: jest.fn(() => Promise.resolve({})),
}));

// The JS resize estimate only runs for the line-mode renderer.
jest.mock('../../host/configuration', () => ({getConfiguration: () => 'line'}));

import {getWorkspaceIdentity} from '../../host/workspace';
import * as pty from '../../host/pty';
import {
  PROBE_LABEL,
  createTermBind,
  formatPtyEvent,
  onPanelMetrics,
  openTerm,
  refreshTerm,
  ptySize,
  resizeTerm,
  restartTerm,
  submitTerm,
  attachTerm,
  SCROLLBACK,
  createScreen,
  feedScreen,
  screenText,
  commandEndSync,
} from '../terminal';
import {create, get, kill as closeTerm, list} from '../../host/terminals';
import {syncPosix} from '../../host/mirror';
import {terminalKeyBytes} from '../keyboard/deliver';

const POSIX = 'file:///data/user/0/com.brcode.app/files/ws';
const FILES_DIR = '/data/user/0/com.brcode.app/files';
const SIZE = {cols: 40, rows: 10};

const spawn = pty.spawn as jest.Mock;
const write = pty.write as jest.Mock;
const read = pty.read as jest.Mock;
const resize = pty.resize as jest.Mock;
const kill = pty.kill as jest.Mock;
const identity = getWorkspaceIdentity as jest.Mock;
const tick = () => new Promise<void>(r => setTimeout(r, 0));

describe('G-PTY from UI', () => {
  beforeEach(() => {
    spawn.mockReset().mockResolvedValue({id: 'sess-1', title: 'sh', cwd: POSIX});
    write.mockReset().mockResolvedValue(undefined);
    read.mockReset().mockResolvedValue({type: 'data', bytes: ''});
    resize.mockReset().mockResolvedValue(undefined);
    kill.mockReset().mockResolvedValue({type: 'exit', code: 0});
    identity.mockReset().mockReturnValue({
      id: 'ws',
      folders: [{uri: 'brcode-saf:/Proj', name: 'Proj', index: 0}],
      posixRoot: POSIX,
      safTreeUri: 'content://grant',
      policy: 'mirror',
    });
  });

  afterEach(async () => {
    await Promise.all(list().map(entry => closeTerm(entry.id)));
  });

  test('echo hi uses posixRoot spawn and write, not runCommand', async () => {
    const bind = createTermBind();
    const runCommand = jest.fn();
    read.mockResolvedValueOnce({type: 'data', bytes: 'hi\n'});
    await openTerm(bind, SIZE);
    expect(spawn).toHaveBeenCalledWith({
      cwd: POSIX,
      cols: SIZE.cols,
      rows: SIZE.rows,
    });
    expect(spawn.mock.calls[0][0].cwd).not.toBe(FILES_DIR);
    await submitTerm(bind, 'echo hi\n', {size: SIZE, probe: runCommand});
    expect(write).toHaveBeenCalledWith('sess-1', 'echo hi\n');
    await tick();
    expect(screenText(get(bind.id!)!.screen)).toContain('hi');
    expect(runCommand).not.toHaveBeenCalled();
  });

  test('FOREIGN spawn does not crash; probe is labeled', async () => {
    spawn.mockRejectedValue(new FileError('FOREIGN', 'outside posixRoot', 'file:///etc'));
    const bind = createTermBind();
    const runCommand = jest.fn().mockResolvedValue({stdout: 'x', stderr: ''});
    const note = await openTerm(bind, SIZE);
    expect(note).toContain(PROBE_LABEL);
    expect(note).toContain('FOREIGN');
    expect(bind.mode).toBe('probe');
    const out = await submitTerm(bind, 'echo hi', {size: SIZE, probe: runCommand});
    expect(runCommand).toHaveBeenCalledWith('echo hi');
    expect(out).toContain(PROBE_LABEL);
    expect(out).toContain('not the workspace');
    expect(PROBE_LABEL.toLowerCase()).not.toMatch(/termux|magisk|install/);
  });

  test('resize runs when panel size changes while session is live', async () => {
    const bind = createTermBind();
    await openTerm(bind, ptySize(320, 160));
    await onPanelMetrics(bind, 640, 160);
    expect(resize).toHaveBeenCalledWith('sess-1', 80, 10);
    await resizeTerm(bind, {cols: 80, rows: 10});
    expect(resize).toHaveBeenCalledTimes(1);
  });

  test('attaching another terminal keeps both alive and switches the native session', async () => {
    const bind = createTermBind();
    await openTerm(bind, SIZE);
    const first = bind.id!;
    spawn.mockResolvedValue({id: 'run-2', title: 'sh', cwd: POSIX});
    const second = await create({name: 'Run'});
    attachTerm(bind, second.id);
    expect(bind.session).toEqual({id: 'run-2', title: 'Run', cwd: POSIX});
    expect(get(first)!.active).toBe(false);
    expect(get(second.id)!.active).toBe(true);
    expect(kill).not.toHaveBeenCalled();
  });

  test('restart keeps the view off the neighbouring terminal', async () => {
    const other = await create();
    const bind = createTermBind();
    await openTerm(bind, SIZE);
    spawn.mockResolvedValue({id: 'sess-2', title: 'sh', cwd: POSIX});
    await restartTerm(bind, SIZE);
    expect(get(other.id)!.active).toBe(false);
    expect(bind.session?.id).toBe('sess-2');
  });

  test('selecting an exited tab after a live one attaches the exited session with its exit note', async () => {
    read.mockResolvedValueOnce({type: 'exit', code: 7});
    const ended = await create();
    spawn.mockResolvedValue({id: 'sess-2', title: 'sh', cwd: POSIX});
    const live = await create();
    await tick();
    const bind = createTermBind();
    attachTerm(bind, live.id);
    attachTerm(bind, ended.id);
    expect(bind.session?.id).toBe('sess-1');
    expect(bind.mode).toBe('exited');
    expect(screenText(get(ended.id)!.screen)).toContain(formatPtyEvent({type: 'exit', code: 7}).trim());
    expect(kill).not.toHaveBeenCalled();
    // Lets the exit's debounced mirror sync fire before the environment is torn down.
    await new Promise<void>(r => setTimeout(r, 1100));
  });

  test('exit shows restart path; next type spawns again', async () => {
    const bind = createTermBind();
    read.mockResolvedValueOnce({type: 'exit', code: 0});
    await openTerm(bind, SIZE);
    await tick();
    refreshTerm(bind);
    expect(bind.mode).toBe('exited');
    expect(screenText(get(bind.id!)!.screen)).toContain(formatPtyEvent({type: 'exit', code: 0}).trim());
    spawn.mockResolvedValue({id: 'sess-2', title: 'sh', cwd: POSIX});
    await submitTerm(bind, 'echo hi', {size: SIZE});
    expect(spawn).toHaveBeenCalledTimes(2);
    expect(write).toHaveBeenCalledWith('sess-2', 'echo hi\n');
    expect(list()).toHaveLength(1);
    const note = await restartTerm(bind, SIZE);
    expect(kill).toHaveBeenCalledWith('sess-2');
    expect(note).toBe('');
    expect(bind.session?.id).toBe('sess-2');
    expect(list()).toHaveLength(1);
    // Lets the exit's debounced mirror sync fire before the environment is torn down.
    await new Promise<void>(r => setTimeout(r, 1100));
  });
});

function render(...chunks: string[]): string {
  const screen = createScreen();
  for (const c of chunks) {
    feedScreen(screen, c);
  }
  return screenText(screen);
}

describe('line-mode renderer (KTD6)', () => {
  test('strips SGR and cursor CSI codes', () => {
    expect(render('\x1b[1;32mgreen\x1b[0m \x1b[2Aup\x1b[K')).toBe('green up');
  });

  test('\\r overwrites from column 0, \\r\\n is a plain newline', () => {
    expect(render('50%\r100%\r\nnext')).toBe('100%\nnext');
    expect(render('abcdef\rXY')).toBe('XYcdef');
  });

  test('\\b moves back so the next char overwrites', () => {
    expect(render('abc\b\bZ')).toBe('aZc');
    expect(render('ab\b \b')).toBe('a ');
  });

  test('escape split across chunks is still stripped', () => {
    expect(render('a\x1b[3', '1mb', '\x1b]633;', 'D\x07c')).toBe('abc');
  });

  test('clear screen empties the buffer', () => {
    expect(render('old\nlines\n\x1b[H\x1b[2Jnew')).toBe('new');
  });

  test('scrollback caps at 5000 lines', () => {
    const screen = createScreen();
    feedScreen(screen, Array.from({length: SCROLLBACK + 50}, (_, i) => `l${i}`).join('\n'));
    const lines = screenText(screen).split('\n');
    expect(SCROLLBACK).toBe(5000);
    expect(lines.length).toBe(SCROLLBACK);
    expect(lines[lines.length - 1]).toBe(`l${SCROLLBACK + 49}`);
  });

  test('OSC 7777;open hands its url to the callback, even split across reads, and prints nothing', () => {
    const onUrl = jest.fn();
    const screen = createScreen();
    feedScreen(screen, 'a\x1b]7777;open;https://x.test/p?code=1', undefined, onUrl);
    expect(onUrl).not.toHaveBeenCalled();
    feedScreen(screen, '\x07b', undefined, onUrl);
    expect(onUrl).toHaveBeenCalledWith('https://x.test/p?code=1');
    expect(screenText(screen)).toBe('ab');
  });

  test('OSC 633;D is stripped and fires one debounced syncPosix', () => {
    jest.useFakeTimers();
    (syncPosix as jest.Mock).mockClear();
    const onEnd = commandEndSync();
    const screen = createScreen();
    feedScreen(screen, '\x1b]633;D\x07ws $ ls\r\nx\r\n\x1b]633;D\x07ws $ ', onEnd);
    expect(screenText(screen)).toBe('ws $ ls\nx\nws $ ');
    expect(syncPosix).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1000);
    expect(syncPosix).toHaveBeenCalledTimes(1);
    jest.useRealTimers();
  });
});

describe('terminal-mode extra keys', () => {
  test('arrows are escape sequences, Ctrl+letter a control byte, Alt an ESC prefix', () => {
    expect(terminalKeyBytes('ArrowUp')).toBe('\x1b[A');
    expect(terminalKeyBytes('ArrowLeft')).toBe('\x1b[D');
    expect(terminalKeyBytes('Escape')).toBe('\x1b');
    expect(terminalKeyBytes('d', ['ctrl'])).toBe('\x04');
    expect(terminalKeyBytes('C', ['ctrl'])).toBe('\x03');
    expect(terminalKeyBytes('b', ['alt'])).toBe('\x1bb');
    expect(terminalKeyBytes('Tab', ['shift'])).toBe('\x1b[Z');
    expect(terminalKeyBytes('d')).toBe('d');
  });
});
