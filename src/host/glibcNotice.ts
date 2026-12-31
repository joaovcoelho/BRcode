/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import {extHostDirs} from '../core/extHost';
import {capabilities} from './app';
import {buildOptions} from './buildVariants';
import {executeCommand} from './commands';
import {listExtensions} from './extensions';
import {RESTART_EXT_HOST_COMMAND_ID} from './extHost';
import {addBuildOverride, probeBuilds, type FoundBuild} from './glibcBuilds';
import {getGlibcRuntimeState, installGlibcRuntime, refreshGlibcRuntime} from './glibcRuntime';
import {installFromMarketplace, muslBuildVersion} from './marketplace';
import {showMessage} from './messages';
import {nativeRefused} from './nativeNotice';
import {quickPick, type QuickInputEvent} from './quickInput';

export const INSTALL_GLIBC = 'Install glibc support';
export const USE_MUSL = 'Use musl build';
export const OTHER_BUILDS = 'Other builds...';
export const RESTART = 'Restart';

/** brexec (android/app/src/full/c/brexec.c) exits 126 with "programs are not supported" or "programs need the glibc runtime (BRCODE_GLIBC_MISSING)". */
export function isGlibcRefusal(exitCode: unknown, output: unknown): boolean {
  return (
    exitCode === 126 &&
    typeof output === 'string' &&
    (output.includes('programs are not supported') || output.includes('programs need the glibc runtime (BRCODE_GLIBC_MISSING)'))
  );
}

/** The musl swap is offered only for the installed version, so it never doubles as a silent update. */
export function glibcNotice(p: {
  exitCode: unknown;
  output: unknown;
  extName: string;
  installed: string;
  muslVersion: string | null;
  runtimeReady: boolean;
  canInstall: boolean;
  hasBuilds: boolean;
}): {message: string; actions: string[]} | null {
  if (!isGlibcRefusal(p.exitCode, p.output)) {
    return null;
  }
  const actions = [
    ...(p.canInstall && !p.runtimeReady ? [INSTALL_GLIBC] : []),
    ...(p.muslVersion === p.installed ? [USE_MUSL] : []),
    ...(p.hasBuilds ? [OTHER_BUILDS] : []),
  ];
  return {message: `${p.extName} started a program built for glibc.`, actions};
}

const told = new Set<string>();
const checking = new Set<string>();

const fail = (extName: string, extId: string, err: unknown) =>
  showMessage({severity: 3, message: `${extName}: ${err instanceof Error ? err.message : String(err)}`, extensionId: extId, extensionName: extName});

// Not awaited: the restart ends the sidecar that is waiting for the answer to this request.
const restart = () => void executeCommand(RESTART_EXT_HOST_COMMAND_ID);

let pickId = 2_000_000_000;

/** The build the user picks from the quick pick card, or undefined when dismissed. */
function pickBuild(builds: FoundBuild[], ext: {id: string; name: string}): Promise<FoundBuild | undefined> {
  const id = pickId++;
  return new Promise(resolve => {
    let handle: number | undefined;
    const send = (_id: number, event: QuickInputEvent) => {
      if (event.event === 'selection') {
        handle = event.handles[0];
      } else if (event.event === 'accept' || event.event === 'hide') {
        void quickPick({id, closed: true}, send);
        resolve(handle === undefined ? undefined : builds[handle]);
      }
    };
    void quickPick(
      {
        id,
        extensionId: ext.id,
        extensionName: ext.name,
        title: 'Other builds',
        items: builds.map((b, i) => ({handle: i, label: `${b.label} ${b.to.slice(b.to.lastIndexOf('/') + 1)}`, detail: b.to})),
      },
      send,
    );
  });
}

/** Only a file the extension host owns (extensions or state dir) is removed; the report is unauthenticated. */
async function removeProgram(program: unknown): Promise<void> {
  if (typeof program !== 'string' || program.split('/').includes('..')) {
    return;
  }
  const {extensionsDir, stateDir} = extHostDirs();
  const root = [extensionsDir, stateDir].find(r => r && program.startsWith(`${r}/`));
  if (root) {
    await require('../../specs/NativeBRCoreFS').default.mirrorRemove(root, program.slice(root.length + 1));
  }
}

async function swapBuild(ext: {id: string; name: string}, builds: FoundBuild[], program: unknown): Promise<void> {
  const build = await pickBuild(builds, ext);
  if (!build) {
    return;
  }
  await addBuildOverride({extensionId: ext.id, from: build.from, to: build.to});
  await removeProgram(program).catch(() => {});
  restart();
}

/** Host request `glibcProgram`: the extension host saw a program of an extension exit 126 (scripts/eh-caller.cjs). */
export async function glibcProgramRequest(args: unknown): Promise<void> {
  const a = (args ?? {}) as Record<string, unknown>;
  const id = typeof a.extensionId === 'string' ? a.extensionId.toLowerCase() : '';
  const ext = listExtensions().find(e => e.id.toLowerCase() === id);
  if (!capabilities().loader) {
    // play: there is no build to offer, only to say that the program did not start.
    const output = String(a.output);
    if (ext && (output.includes('BRCODE_NATIVE_BLOCKED') || (a.exitCode === 126 && /permission denied/i.test(output)))) {
      await nativeRefused(ext);
    }
    return;
  }
  if (!ext || told.has(id) || checking.has(id) || !isGlibcRefusal(a.exitCode, a.output)) {
    return;
  }
  checking.add(id);
  let muslVersion: string | null = null;
  let builds: FoundBuild[] = [];
  try {
    const urls = (Array.isArray(a.urls) ? a.urls : []).filter((u): u is string => typeof u === 'string').slice(-30);
    [muslVersion, builds] = await Promise.all([muslBuildVersion(ext.id).catch(() => null), probeBuilds(buildOptions(urls)).catch(() => [])]);
  } finally {
    checking.delete(id);
  }
  await refreshGlibcRuntime().catch(() => {});
  const notice = glibcNotice({
    exitCode: a.exitCode,
    output: a.output,
    extName: ext.name,
    installed: ext.version,
    muslVersion,
    runtimeReady: getGlibcRuntimeState() === 'ready',
    canInstall: capabilities().loader,
    hasBuilds: builds.length > 0,
  });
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
  const action = choice === undefined ? undefined : notice.actions[choice];
  try {
    if (action === INSTALL_GLIBC) {
      await installGlibcRuntime();
      const next = await showMessage({
        severity: 2,
        message: 'glibc support installed. Restart extensions to use it.',
        extensionId: ext.id,
        extensionName: ext.name,
        items: [{title: RESTART, handle: 0}],
      });
      if (next === 0) {
        restart();
      }
    } else if (action === USE_MUSL) {
      await installFromMarketplace(ext.id);
    } else if (action === OTHER_BUILDS) {
      await swapBuild(ext, builds, a.program);
    }
  } catch (err) {
    await fail(ext.name, ext.id, err);
  }
}
