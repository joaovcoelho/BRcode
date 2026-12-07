/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {createExcludeMatcher} from '../glob';

const matcher = (glob: string, on: boolean | {when: string} = true) =>
  createExcludeMatcher({[glob]: on});

describe('createExcludeMatcher', () => {
  test('**/name matches at any depth, not a longer name', () => {
    const m = matcher('**/.git');
    expect(m('.git')).toBe(true);
    expect(m('a/b/.git')).toBe(true);
    expect(m('a/.github')).toBe(false);
    expect(m('a/x.git')).toBe(false);
  });

  test('**/*.ext matches the extension at any depth', () => {
    const m = matcher('**/*.code-search');
    expect(m('x.code-search')).toBe(true);
    expect(m('a/b/x.code-search')).toBe(true);
    expect(m('a/x.code-search.txt')).toBe(false);
  });

  test('**/name/** matches the folder and everything under it', () => {
    const m = matcher('**/node_modules/**');
    expect(m('node_modules')).toBe(true);
    expect(m('a/node_modules/b/c.js')).toBe(true);
    expect(m('a/node_modules_x/b.js')).toBe(false);
  });

  test('plain relative path is anchored at the root', () => {
    const m = matcher('build');
    expect(m('build')).toBe(true);
    expect(m('build/x.js')).toBe(true);
    expect(m('src/build')).toBe(false);
  });

  test('out/** matches below out and out itself', () => {
    const m = matcher('out/**');
    expect(m('out/a/b.js')).toBe(true);
    expect(m('out')).toBe(true);
    expect(m('outer/a.js')).toBe(false);
  });

  test('* stays inside one segment, ** crosses segments', () => {
    expect(matcher('src/*.ts')('src/a.ts')).toBe(true);
    expect(matcher('src/*.ts')('src/deep/a.ts')).toBe(false);
    expect(matcher('src/**/a.ts')('src/deep/er/a.ts')).toBe(true);
    expect(matcher('src/**/a.ts')('src/a.ts')).toBe(true);
  });

  test('braces and ? work, regex characters are literal', () => {
    expect(matcher('**/*.{map,log}')('a/x.log')).toBe(true);
    expect(matcher('**/*.{map,log}')('a/x.txt')).toBe(false);
    expect(matcher('a?c')('abc')).toBe(true);
    expect(matcher('**/Thumbs.db')('Thumbsxdb')).toBe(false);
  });

  test('false turns a pattern off, a when object is skipped', () => {
    expect(matcher('**/.git', false)('.git')).toBe(false);
    expect(matcher('**/*.js', {when: '$(basename).ts'})('a.js')).toBe(false);
  });

  test('a pattern that does not compile is skipped, the others still match', () => {
    const isExcluded = createExcludeMatcher({'foo{bar': true, '**/.git': true});
    expect(isExcluded('.git')).toBe(true);
    expect(isExcluded('foo{bar')).toBe(false);
  });
});
