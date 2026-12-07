/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// Reads the tag that scripts/eh-caller.cjs puts on quick input titles. Kept as a copy because
// the CJS file needs `require`, which the ESM sidecar bundle does not have; callerTag.test.ts checks both agree.

const MARK = '\u0001ext:';
const END = '\u0001';

const REPORT = '\u0001glibc:';

/** The report scripts/eh-caller.cjs writes to stderr when an extension's program exits 126. */
export function parseProgramReport(line: string): {extensionId: string; exitCode: number; output: string; program?: string; urls?: string[]} | undefined {
  if (!line.startsWith(REPORT)) {
    return undefined;
  }
  // shortcut: the report is unauthenticated (any code in the extension host can write it); harm is limited to a registry-only, sha256-checked reinstall of an installed extension. Upgrade if reports ever trigger anything else.
  try {
    return JSON.parse(line.slice(REPORT.length));
  } catch {
    return undefined;
  }
}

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
