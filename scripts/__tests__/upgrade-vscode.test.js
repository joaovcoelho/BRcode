/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const {blocker, lockedVersions, surfaceChanges} = require('../upgrade-vscode');

test('an upgrade is refused on uncommitted changes and on a vendor other worktrees use', () => {
  const clean = {status: '', vendorStatus: '', vendor: '/v/own', otherVendors: {'/wt/a': '/v/shared', '/wt/b': undefined}};
  expect(blocker(clean)).toBeUndefined();
  expect(blocker({...clean, status: ' M a.ts'})).toContain('uncommitted changes');
  expect(blocker({...clean, vendorStatus: ' M src/x.ts'})).toContain('local edits');
  expect(blocker({...clean, vendor: '/v/shared'})).toContain('shared with /wt/a');
});

test('new methods and changed empty values are listed, unchanged and removed ones are not', () => {
  const before = {A: {$same: 'undefined', $kind: 'undefined', $gone: 'undefined'}};
  const after = {A: {$same: 'undefined', $kind: 'Promise<array>', $new: 'undefined'}, B: {$first: 'false'}};
  expect(surfaceChanges(before, after)).toEqual(['A.$kind', 'A.$new', 'B.$first']);
});

test('locked versions are read from an npm or a pnpm lockfile', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brup-'));
  fs.writeFileSync(path.join(dir, 'pnpm-lock.yaml'), "packages:\n\n  '@vscode/proxy-agent@0.47.0':\n    resolution: {}\n\n  ms@2.1.3:\n    resolution: {}\n\nsnapshots:\n\n  socks-proxy-agent@8.0.5(supports-color@8.1.1):\n    dependencies:\n      ms: 2.1.3\n");
  expect(Object.fromEntries(lockedVersions(dir))).toEqual({'@vscode/proxy-agent': ['0.47.0'], ms: ['2.1.3'], 'socks-proxy-agent': ['8.0.5']});
  fs.writeFileSync(path.join(dir, 'package-lock.json'), JSON.stringify({packages: {'': {}, 'node_modules/ms': {version: '2.0.0'}, 'node_modules/a/node_modules/ms': {version: '2.1.3'}}}));
  expect(Object.fromEntries(lockedVersions(dir))).toEqual({ms: ['2.0.0', '2.1.3']});
  fs.rmSync(dir, {recursive: true, force: true});
});
