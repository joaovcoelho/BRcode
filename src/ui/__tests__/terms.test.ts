/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import {TERMS_TEXT, TERMS_VERSION} from '../terms';

const {readFileSync} = require('fs') as {readFileSync(p: string, enc: string): string};
const {join} = require('path') as {join(...p: string[]): string};
// Jest runs from the repo root (jest.config.js lives there).
const cwd = (require('process') as {cwd(): string}).cwd();

test('the in-app terms are TERMS.md, and the version is its Last updated date', () => {
  const md = readFileSync(join(cwd, 'TERMS.md'), 'utf8');
  expect(TERMS_TEXT).toBe(md);
  expect(md).toContain(`Last updated: ${TERMS_VERSION}`);
});
