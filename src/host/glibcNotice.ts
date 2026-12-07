/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import {listExtensions} from './extensions';
import {installFromMarketplace, muslBuildVersion} from './marketplace';
import {showMessage} from './messages';

export const USE_MUSL = 'Use musl build';

/** brexec (android/app/src/full/c/brexec.c) exits 126 with "brexec: <interp> programs are not supported". */
export function isGlibcRefusal(exitCode: unknown, output: unknown): boolean {
  return exitCode === 126 && typeof output === 'string' && output.includes('programs are not supported');
}

/** The swap is offered only for the installed version, so it never doubles as a silent update. */
export function glibcNotice(p: {
  exitCode: unknown;
  output: unknown;
  extName: string;
  extId: string;
  installed: string;
  muslVersion: string | null;
}): {message: string; actions: string[]} | null {
  if (!isGlibcRefusal(p.exitCode, p.output)) {
    return null;
  }
  const message = `${p.extName} (${p.extId} ${p.installed}) started a program built for glibc, which BRcode cannot run yet.`;
  if (p.muslVersion === p.installed) {
    return {message: `${message} The registry has an alpine-arm64 build of ${p.installed}.`, actions: [USE_MUSL]};
  }
  if (p.muslVersion) {
    return {message: `${message} The registry has an alpine-arm64 build only for ${p.muslVersion}.`, actions: []};
  }
  return {message: `${message} Ask the publisher for an alpine-arm64 build.`, actions: []};
}

const told = new Set<string>();
const checking = new Set<string>();

/** Host request `glibcProgram`: the extension host saw a program of an extension exit 126 (scripts/eh-caller.cjs). */
export async function glibcProgramRequest(args: unknown): Promise<void> {
  const a = (args ?? {}) as Record<string, unknown>;
  const id = typeof a.extensionId === 'string' ? a.extensionId.toLowerCase() : '';
  const ext = listExtensions().find(e => e.id.toLowerCase() === id);
  if (!ext || told.has(id) || checking.has(id) || !isGlibcRefusal(a.exitCode, a.output)) {
    return;
  }
  let muslVersion: string | null;
  checking.add(id);
  try {
    muslVersion = await muslBuildVersion(ext.id);
  } catch {
    return; // registry unreachable or no consent: the next exit 126 tries again
  } finally {
    checking.delete(id);
  }
  const notice = glibcNotice({exitCode: a.exitCode, output: a.output, extName: ext.name, extId: ext.id, installed: ext.version, muslVersion});
  if (!notice) {
    return;
  }
  told.add(id);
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
