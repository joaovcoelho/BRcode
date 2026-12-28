/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// Manifest `when` conditions: `a && !b`, `a == 'x'`, `a != x`, joined by `||`, as in VS Code's context key
// expressions. shortcut: a condition with parentheses, `=~`, `in` or `<` counts as true, so nothing becomes
// unreachable; use VS Code's ContextKeyExpr when an extension needs those.

import type {Json} from './commands';

const UNSUPPORTED = /[()<>]|=~|\bin\b/;

function term(raw: string, get: (key: string) => Json): boolean {
  const compare = /^([^!=\s]+)\s*(===?|!==?)\s*(.+)$/.exec(raw);
  if (compare) {
    const [, key, operator, quoted] = compare;
    const wanted = quoted.trim().replace(/^'(.*)'$/, '$1');
    return (String(get(key) ?? '') === wanted) === operator.startsWith('=');
  }
  const negated = raw.startsWith('!');
  const key = raw.replace(/^!\s*/, '');
  const value = key === 'true' ? true : key === 'false' ? false : get(key);
  return !!value !== negated;
}

export function evaluateWhen(expression: string | undefined, get: (key: string) => Json): boolean {
  if (!expression?.trim() || UNSUPPORTED.test(expression)) {
    return true;
  }
  return expression.split('||').some(all => all.split('&&').every(part => term(part.trim(), get)));
}
