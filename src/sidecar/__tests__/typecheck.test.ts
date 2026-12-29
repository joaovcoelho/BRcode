/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/// <reference types="node" />

import * as fs from 'fs';
import * as path from 'path';

const ROOT = path.resolve(__dirname, '../../..');
const HAVE_VENDOR = fs.existsSync(path.join(ROOT, 'vendor/vscode/package.json'));
const {sidecarErrors} = require('../../../scripts/typecheck-sidecar.js');

// Each case is what a VS Code upgrade does to code that compiled before it.
const CASES = `
import type {MainThreadHandlers} from ${JSON.stringify(path.join(ROOT, 'src/sidecar/protocol'))};
import type {IExtensionHostInitData} from ${JSON.stringify(path.join(ROOT, 'vendor/vscode/src/vs/workbench/services/extensions/common/extensionHostProtocol.js'))};
export const wrongArgument: MainThreadHandlers = {'MainThreadTreeViews.$setTitle': (id: number) => id};
export const goneMethod: MainThreadHandlers = {'MainThreadTreeViews.$noLongerThere': () => {}};
export const newInitField: IExtensionHostInitData = {version: '1'};
export const fine: MainThreadHandlers = {'MainThreadTreeViews.$setTitle': (id: string) => void id};
`;

(HAVE_VENDOR ? test : test.skip)('protocol changes fail the sidecar typecheck, errors inside the vendor do not', () => {
  fs.mkdirSync(path.join(ROOT, 'build'), {recursive: true});
  const dir = fs.mkdtempSync(path.join(ROOT, 'build', 'typecheck-'));
  try {
    fs.writeFileSync(path.join(dir, 'cases.ts'), CASES);
    fs.writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({extends: path.join(ROOT, 'src/sidecar/tsconfig.json'), files: ['cases.ts'], include: []}));
    const lines = (sidecarErrors(path.join(dir, 'tsconfig.json')) as string[]).map(e => Number(/cases\.ts\((\d+),/.exec(e)?.[1]));
    expect(lines).toEqual([4, 5, 6]);
  } finally {
    fs.rmSync(dir, {recursive: true, force: true});
  }
}, 60000);
