/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// Reads the tag that scripts/eh-caller.cjs puts on quick input titles. Kept as a copy because
// the CJS file needs `require`, which the ESM sidecar bundle does not have; callerTag.test.ts checks both agree.

const MARK = '\u0001ext:';
const END = '\u0001';

export function untagTitle(title: unknown): {extensionId?: string; title?: string} {
  if (typeof title !== 'string' || !title.startsWith(MARK)) {
    return {title: title as string | undefined};
  }
  const end = title.indexOf(END, MARK.length);
  if (end < 0) {
    return {title};
  }
  return {extensionId: title.slice(MARK.length, end), title: title.slice(end + END.length) || undefined};
}
