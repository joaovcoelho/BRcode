/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import {listExtensions} from './extensions';
import {hasMuslBuild, installFromMarketplace} from './marketplace';
import {showMessage} from './messages';

export const USE_MUSL = 'Use musl build';

/** brexec (android/app/src/full/c/brexec.c) exits 126 with "brexec: <interp> programs are not supported". */
export function isGlibcRefusal(exitCode: unknown, output: unknown): boolean {
  return exitCode === 126 && typeof output === 'string' && output.includes('programs are not supported');
}

export function glibcNotice(p: {
  exitCode: unknown;
  output: unknown;
  extName: string;
  hasMusl: boolean;
}): {message: string; actions: string[]} | null {
  if (!isGlibcRefusal(p.exitCode, p.output)) {
    return null;
  }
  const message = `${p.extName} started a program built for glibc, which BRcode cannot run yet.`;
  return p.hasMusl ? {message, actions: [USE_MUSL]} : {message: `${message} Ask the publisher for an alpine-arm64 build.`, actions: []};
}

const told = new Set<string>();

/** Host request `glibcProgram`: the extension host saw a program of an extension exit 126 (scripts/eh-caller.cjs). */
export async function glibcProgramRequest(args: unknown): Promise<void> {
  const a = (args ?? {}) as Record<string, unknown>;
  const id = typeof a.extensionId === 'string' ? a.extensionId.toLowerCase() : '';
  const ext = listExtensions().find(e => e.id.toLowerCase() === id);
  if (!ext || told.has(id) || !isGlibcRefusal(a.exitCode, a.output)) {
    return;
  }
  told.add(id);
  const hasMusl = await hasMuslBuild(ext.id).catch(() => false);
  const notice = glibcNotice({exitCode: a.exitCode, output: a.output, extName: ext.name, hasMusl});
  if (!notice) {
    return;
  }
  const choice = await showMessage({
    severity: 2,
    message: notice.message,
    extensionId: ext.id,
    extensionName: ext.name,
    items: notice.actions.map((title, handle) => ({title, handle})),
  });
  if (choice !== 0) {
    return;
  }
  try {
    await installFromMarketplace(ext.id);
  } catch (err) {
    await showMessage({severity: 3, message: `${ext.name}: ${err instanceof Error ? err.message : String(err)}`, extensionId: ext.id, extensionName: ext.name});
  }
}
