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

import {getWorkspaceIdentity} from '../../host/workspace';
import * as pty from '../../host/pty';
import {
  PROBE_LABEL,
  createTermBind,
  formatPtyEvent,
  onPanelMetrics,
  openTerm,
  pumpTerm,
  ptySize,
  resizeTerm,
  restartTerm,
  submitTerm,
  attachTerm,
} from '../terminal';

const POSIX = 'file:///data/user/0/com.brcode.app/files/ws';
const FILES_DIR = '/data/user/0/com.brcode.app/files';
const SIZE = {cols: 40, rows: 10};

const spawn = pty.spawn as jest.Mock;
const write = pty.write as jest.Mock;
const read = pty.read as jest.Mock;
const resize = pty.resize as jest.Mock;
const kill = pty.kill as jest.Mock;
const identity = getWorkspaceIdentity as jest.Mock;

describe('G-PTY from UI', () => {
  beforeEach(() => {
    spawn.mockReset().mockResolvedValue({id: 'sess-1', title: 'sh', cwd: POSIX});
    write.mockReset().mockResolvedValue(undefined);
    read.mockReset().mockResolvedValue({type: 'data', bytes: 'hi\n'});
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

  test('echo hi uses posixRoot spawn and write, not runCommand', async () => {
    const bind = createTermBind();
    const runCommand = jest.fn();
    await openTerm(bind, SIZE);
    expect(spawn).toHaveBeenCalledWith({
      cwd: POSIX,
      cols: SIZE.cols,
      rows: SIZE.rows,
      env: {},
      shell: '/system/bin/sh',
    });
    expect(spawn.mock.calls[0][0].cwd).not.toBe(FILES_DIR);
    await submitTerm(bind, 'echo hi\n', {size: SIZE, probe: runCommand});
    expect(write).toHaveBeenCalledWith('sess-1', 'echo hi\n');
    const event = await pumpTerm(bind);
    expect(event).toEqual({type: 'data', bytes: 'hi\n'});
    expect(formatPtyEvent(event!)).toContain('hi');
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

  test('exit shows restart path; next type spawns again', async () => {
    const bind = createTermBind();
    await openTerm(bind, SIZE);
    read.mockResolvedValueOnce({type: 'exit', code: 0});
    const event = await pumpTerm(bind);
    expect(event).toEqual({type: 'exit', code: 0});
    expect(bind.mode).toBe('exited');
    expect(formatPtyEvent(event!)).toContain('exit 0');
    spawn.mockResolvedValue({id: 'sess-2', title: 'sh', cwd: POSIX});
    await submitTerm(bind, 'echo hi', {size: SIZE});
    expect(spawn).toHaveBeenCalledTimes(2);
    expect(write).toHaveBeenCalledWith('sess-2', 'echo hi\n');
    const note = await restartTerm(bind, SIZE);
    expect(kill).toHaveBeenCalledWith('sess-2');
    expect(note).toBe('');
    expect(bind.session?.id).toBe('sess-2');
  });

  test('attachTerm reuses a C-TERM session as the panel bind', () => {
    const bind = createTermBind();
    attachTerm(bind, {id: 'sess-task', title: 'echo', cwd: POSIX});
    expect(bind.mode).toBe('pty');
    expect(bind.session?.title).toBe('echo');
  });
});
