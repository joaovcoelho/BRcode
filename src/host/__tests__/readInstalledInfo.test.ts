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

import {readInstalledInfo, readIssueUrl, readRowInfo} from '../extensions';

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

test('a row shows the manifest description and the icon as a file URI; a path with .. gives no icon', async () => {
  files['/ext/d/package.json'] = JSON.stringify({description: 'D tool', icon: './images/icon.png', categories: ['AI', 7]});
  expect(await readRowInfo({location: 'file:///ext/d'} as never)).toEqual({
    description: 'D tool',
    icon: 'file:///ext/d/images/icon.png',
    categories: ['AI'],
  });
  files['/ext/e/package.json'] = JSON.stringify({description: '%desc%', icon: '../x.png'});
  expect(await readRowInfo({location: 'file:///ext/e'} as never)).toEqual({description: '', icon: '', categories: []});
  expect(await readRowInfo({location: 'file:///ext/none'} as never)).toEqual({description: '', icon: '', categories: []});
});

test.each([
  [{repository: {url: 'git+https://github.com/a/tool.git'}}, 'a/tool'],
  [{repository: 'git@github.com:a/tool.git'}, 'a/tool'],
  [{repository: 'a/tool'}, 'a/tool'],
  [{repository: 'github:a/tool'}, 'a/tool'],
  [{bugs: {url: 'https://github.com/a/bugs/issues'}, repository: 'a/tool'}, 'a/bugs'],
  [{repository: 'https://gitlab.com/a/tool'}, undefined],
  [{}, undefined],
])('the new issue address of %j', async (manifest, repo) => {
  files['/ext/i/package.json'] = JSON.stringify(manifest);
  expect(await readIssueUrl({location: 'file:///ext/i'} as never)).toBe(repo && `https://github.com/${repo}/issues/new`);
});
