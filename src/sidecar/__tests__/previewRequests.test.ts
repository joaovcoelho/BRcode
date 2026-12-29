/**
 * @jest-environment node
 *
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {spawn} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {watchPreviewRequests} from '../previewRequests';

const SRC = path.join(__dirname, '../../host');
let files: string;
let project: string;
let watcher: {close: () => void} | undefined;
const show = jest.fn();

/** `brcode preview <name>` as a program on the phone runs it: the function of a terminal, or the program an agent finds. */
function brcode(name: string, asProgram = false): Promise<{code: number | null; out: string; err: string}> {
  const args = asProgram ? ['-e', `process.exit(require(${JSON.stringify(path.join(files, 'bin/brcode-cli.js'))}).main(['preview', ${JSON.stringify(name)}]))`] : [path.join(files, 'bin/brcode-cli.js'), 'preview', name];
  return new Promise(resolve => {
    const child = spawn(process.execPath, args, {cwd: project, env: {PATH: process.env.PATH}});
    let out = '';
    let err = '';
    child.stdout.on('data', data => (out += data));
    child.stderr.on('data', data => (err += data));
    child.on('close', code => resolve({code, out, err}));
  });
}

beforeEach(() => {
  files = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'preview-')));
  project = path.join(files, 'work');
  fs.mkdirSync(path.join(files, 'bin'));
  fs.mkdirSync(project);
  fs.copyFileSync(path.join(SRC, 'brcode-cli.js'), path.join(files, 'bin/brcode-cli.js'));
  for (const name of ['report.html', 'notes.txt', '../x.html']) {
    fs.writeFileSync(path.join(project, name), '');
  }
  fs.symlinkSync(path.join(files, 'x.html'), path.join(project, 'link.html'));
  show.mockReset();
  watcher = watchPreviewRequests(path.join(files, 'preview'), () => project, show);
});
afterEach(() => {
  watcher?.close();
  fs.rmSync(files, {recursive: true});
});

test('US4-AC1 to AC3: the answer says whether the page is whole, and the exit code too', async () => {
  show.mockResolvedValueOnce('allowed').mockResolvedValueOnce('off').mockResolvedValueOnce('restricted');
  expect(await brcode('report.html')).toEqual({code: 0, out: 'brcode: report.html is open in the preview.\n', err: ''});
  expect(await brcode('report.html', true)).toEqual({
    code: 3,
    out: '',
    err: 'brcode: report.html is open in the preview, but its scripts are off. Only the user can allow them: in BRcode, tap "Allow..." above the page.\n',
  });
  expect(await brcode('report.html')).toEqual({
    code: 3,
    out: '',
    err: 'brcode: report.html is open in the preview, but its scripts are off because this folder is in restricted mode. Only the user can trust the folder: in BRcode, tap "Trust this folder" above the page.\n',
  });
  expect(show.mock.calls).toEqual(Array(3).fill([`file://${project}/report.html`]));
  expect(fs.readdirSync(path.join(files, 'preview'))).toEqual([]);
});

test('US4-AC4: a file that cannot be shown opens nothing', async () => {
  const outside = path.join(files, 'x.html');
  const [old, text, out, link] = await Promise.all(['old.html', 'notes.txt', outside, 'link.html'].map(name => brcode(name)));
  expect(old).toEqual({code: 1, out: '', err: 'brcode: file not found: old.html\n'});
  expect(text).toEqual({code: 1, out: '', err: 'brcode: not an HTML file: notes.txt\n'});
  expect(out).toEqual({code: 1, out: '', err: `brcode: ${outside} is outside the opened folder.\n`});
  expect(link.err).toBe('brcode: link.html is outside the opened folder.\n');
  expect(show).not.toHaveBeenCalled();
});

test('US4-AC5: without the app it says what the user can do', async () => {
  watcher?.close();
  watcher = undefined;
  fs.rmSync(path.join(files, 'preview'), {recursive: true});
  expect(await brcode('report.html')).toEqual({
    code: 1,
    out: '',
    err: 'brcode: cannot reach BRcode from this shell. Ask the user to open report.html in BRcode and tap "Preview".\n',
  });
});
