/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/// <reference types="node" />

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

// The vendor TS does not load under the RN Jest preset; the tailer only needs URI.revive.
jest.mock('../../../vendor/vscode/src/vs/base/common/uri', () => ({URI: {revive: (u: {path: string}) => ({fsPath: u.path})}}));
jest.mock('../../../vendor/vscode/src/vs/base/common/cancellation', () => ({CancellationToken: {None: {}}}));
jest.mock('../../../vendor/vscode/src/vs/editor/common/languageSelector', () => ({score: () => 0}));
jest.mock('../../../vendor/vscode/src/vs/workbench/api/common/extHost.protocol', () => ({ExtHostContext: {}}));

// require, not import: tsc excludes src/sidecar/*.ts, which pull in vendor sources.
const {featureHandlers} = require('../features') as {
  featureHandlers: (emit: (msg: Record<string, unknown>) => void) => Record<string, (...args: any[]) => unknown>;
};

test('the output tailer emits only new text, keeps split UTF-8 whole and restarts on truncation', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'brt-')), 'out.log');
  const emit = jest.fn();
  const h = featureHandlers(emit);
  const id = h['MainThreadOutputService.$register']('Log', {path: file});
  const update = () => h['MainThreadOutputService.$update'](id);
  update(); // not written yet
  fs.writeFileSync(file, 'one\n');
  update();
  const euro = Buffer.from('€');
  fs.appendFileSync(file, Buffer.concat([Buffer.from('two '), euro.subarray(0, 1)]));
  update();
  fs.appendFileSync(file, euro.subarray(1));
  update();
  update(); // nothing new
  fs.writeFileSync(file, 'cleared\n');
  update();
  expect(emit.mock.calls.map(c => c[0].text)).toEqual(['one\n', 'two ', '€', 'cleared\n']);
  fs.rmSync(path.dirname(file), {recursive: true, force: true});
});
