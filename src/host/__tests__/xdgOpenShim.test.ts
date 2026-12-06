/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import fs from 'fs';
import path from 'path';
import vm from 'vm';

// Read once, up front: Jest's own module loader needs the real fs while the test fakes it.
const PRELOAD = fs.readFileSync(path.join(__dirname, '../brcode-node-preload.cjs'), 'utf8');
const URL = 'https://github.com/login/device?code=A-1';

// Runs the preload as `node --require` would for a process whose raw command line is `cmdline`.
function preload(cmdline: string[], tty: boolean) {
  const raw = fs.readFileSync;
  const written: string[] = [];
  const stderr: string[] = [];
  const exit = jest.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
  jest.spyOn(process.stderr, 'write').mockImplementation(((s: string) => stderr.push(s)) as never);
  jest.spyOn(fs, 'readFileSync').mockImplementation(((p: string, ...rest: never[]) =>
    p === '/proc/self/cmdline' ? `${cmdline.join('\0')}\0` : raw(p, ...rest)) as never);
  jest.spyOn(fs, 'openSync').mockImplementation((() => {
    if (!tty) {
      throw new Error('ENXIO');
    }
    return 9;
  }) as never);
  jest.spyOn(fs, 'writeSync').mockImplementation(((_fd: number, s: string) => written.push(s)) as never);
  const env = process.env.BRCODE_REAL_PLATFORM;
  process.env.BRCODE_REAL_PLATFORM = 'android';
  delete (process as {__brcodeNodePreload?: boolean}).__brcodeNodePreload;
  try {
    // The preload gets Jest's process (compileFunction would run it against the real one).
    vm.compileFunction(PRELOAD, ['require', 'module', 'process'])(require, {exports: {}}, process);
  } finally {
    process.env.BRCODE_REAL_PLATFORM = env;
  }
  const firstExit = exit.mock.calls[0]?.[0];
  jest.restoreAllMocks();
  return {written, stderr, exit: firstExit};
}

test('xdg-open writes the private OSC to the terminal and exits 0', () => {
  expect(preload(['xdg-open', URL], true)).toEqual({written: [`\x1b]7777;open;${URL}\x07`], stderr: [], exit: 0});
});

test('the raw argument is kept (node resolves argv[1] against the cwd) and options are skipped', () => {
  expect(preload(['/f/bin/xdg-open', '--new', URL], true).written).toEqual([`\x1b]7777;open;${URL}\x07`]);
});

test('without a tty, or with a control character, the url goes to stderr and the exit code is 1', () => {
  expect(preload(['xdg-open', URL], false)).toEqual({written: [], stderr: [`${URL}\n`], exit: 1});
  expect(preload(['xdg-open', 'https://x.test/\x1b[0m'], true).exit).toBe(1);
});

test('no url is a usage error and other programs are left alone', () => {
  expect(preload(['xdg-open'], true).exit).toBe(2);
  expect(preload(['node', 'script.js'], true)).toEqual({written: [], stderr: [], exit: undefined});
});
