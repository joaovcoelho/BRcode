/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/// <reference types="node" />

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

// The vendor TS does not load under the RN Jest preset; the scan only needs these shapes.
jest.mock('../../../vendor/vscode/src/vs/base/common/uri', () => ({URI: {file: (p: string) => ({toJSON: () => ({path: p})})}}));
jest.mock('../../../vendor/vscode/src/vs/platform/configuration/common/configuration', () => ({addToValueTree: () => undefined}));
jest.mock('../../../vendor/vscode/src/vs/platform/extensionManagement/common/extensionNls', () => ({localizeManifest: () => undefined}));
jest.mock('../../../vendor/vscode/src/vs/platform/extensionManagement/common/implicitActivationEvents', () => ({
  ImplicitActivationEvents: {register: () => undefined, readActivationEvents: () => []},
}));

// require, not import: tsc excludes src/sidecar/*.ts, which pull in vendor sources.
const {scanExtensions} = require('../extensions') as {
  scanExtensions: (dto: {extensionsDir: string; disabledExtensionIds: string[]; trusted: boolean}) => {
    runnable: Array<{identifier: {value: string}; version: string}>;
  };
};

describe('scanExtensions', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brs-'));
  const put = (entry: string, pkg: Record<string, unknown>) => {
    fs.mkdirSync(path.join(dir, entry), {recursive: true});
    fs.writeFileSync(path.join(dir, entry, 'package.json'), JSON.stringify(pkg));
  };
  afterAll(() => fs.rmSync(dir, {recursive: true, force: true}));

  test('one entry per id at its highest version; staging and invalid publishers are skipped', () => {
    put('brcode.a-0.0.10', {name: 'a', publisher: 'brcode', version: '0.0.10'});
    put('brcode.a-0.0.9', {name: 'a', publisher: 'brcode', version: '0.0.9'});
    put('.staging-1', {name: 'b', publisher: 'brcode', version: '1.0.0'});
    put('bad', {name: 'c', publisher: 'evil/../x', version: '1.0.0'});
    const {runnable} = scanExtensions({extensionsDir: dir, disabledExtensionIds: [], trusted: true});
    expect(runnable.map(e => `${e.identifier.value}@${e.version}`)).toEqual(['brcode.a@0.0.10']);
  });
});
