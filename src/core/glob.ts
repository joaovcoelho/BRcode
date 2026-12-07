/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import type {Json} from './configuration';

function globToRegExp(glob: string): RegExp {
  let re = '';
  let inBrace = false;
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') {
      i++;
      if (glob[i + 1] === '/') {
        i++;
        re += '(?:.*/)?';
      } else {
        re += '.*';
      }
    } else if (c === '*') {
      re += '[^/]*';
    } else if (c === '?') {
      re += '[^/]';
    } else if (c === '/' && glob.slice(i + 1) === '**') {
      i += 2;
      re += '(?:/.*)?';
    } else if (c === '{') {
      inBrace = true;
      re += '(?:';
    } else if (c === '}' && inBrace) {
      inBrace = false;
      re += ')';
    } else if (c === ',' && inBrace) {
      re += '|';
    } else {
      re += c.replace(/[.+^$()|[\]\\{}]/g, '\\$&');
    }
  }
  // A match on a folder also matches everything below it.
  return new RegExp(`^${re}(?:/.*)?$`);
}

/**
 * Matcher for a files.exclude / search.exclude map: true turns a glob on, false off.
 * Paths are relative to the workspace root, separated by `/`.
 */
export function createExcludeMatcher(map: {[glob: string]: Json}): (relPath: string) => boolean {
  const patterns: RegExp[] = [];
  // A `when` clause object is skipped, as the sidecar search does: hiding every match would drop real results.
  for (const [glob, on] of Object.entries(map)) {
    if (on !== true) {
      continue;
    }
    try {
      patterns.push(globToRegExp(glob));
    } catch {
      // an unbalanced `{` in a user pattern: skip it rather than fail every search
    }
  }
  return relPath => patterns.some(re => re.test(relPath));
}
