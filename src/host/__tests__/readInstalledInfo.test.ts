/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

const files: Record<string, string> = {};
jest.mock('../../../specs/NativeBRCoreFS', () => ({
  __esModule: true,
  default: {posixReadText: async (p: string) => files[p] ?? null},
}));

import {readInstalledInfo} from '../extensions';

test('an installed README is found whatever its case, as VS Code matches it', async () => {
  files['/ext/a/package.json'] = JSON.stringify({description: 'A tool'});
  files['/ext/a/readme.md'] = '# lower';
  const info = await readInstalledInfo({location: 'file:///ext/a'} as never);
  expect(info).toEqual({description: 'A tool', readme: '# lower'});
});

test('README.md wins over other spellings, and a missing README is empty', async () => {
  files['/ext/b/README.md'] = '# upper';
  files['/ext/b/readme.md'] = '# lower';
  expect((await readInstalledInfo({location: 'file:///ext/b'} as never)).readme).toBe('# upper');
  expect((await readInstalledInfo({location: 'file:///ext/c'} as never)).readme).toBe('');
});
