/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// Recursive file watching without @parcel/watcher (absent on Android). The vendor Node.js watcher
// serves recursive requests too, through patches/files-nodejs-recursive-watch.patch.

import {RunOnceScheduler} from '../../vendor/vscode/src/vs/base/common/async.js';
import {DisposableStore} from '../../vendor/vscode/src/vs/base/common/lifecycle.js';
import {URI} from '../../vendor/vscode/src/vs/base/common/uri.js';
import {IConfigurationService} from '../../vendor/vscode/src/vs/platform/configuration/common/configuration.js';
import {IFileService, type IFilesConfiguration} from '../../vendor/vscode/src/vs/platform/files/common/files.js';
import {AbstractUniversalWatcherClient, type IUniversalWatcher} from '../../vendor/vscode/src/vs/platform/files/common/watcher.js';
import {DiskFileSystemProvider} from '../../vendor/vscode/src/vs/platform/files/node/diskFileSystemProvider.js';
import {NodeJSWatcher} from '../../vendor/vscode/src/vs/platform/files/node/watcher/nodejs/nodejsWatcher.js';
import type {IInstantiationService} from '../../vendor/vscode/src/vs/platform/instantiation/common/instantiation.js';

class NodeJSUniversalWatcherClient extends AbstractUniversalWatcherClient {
  constructor(...args: ConstructorParameters<typeof AbstractUniversalWatcherClient>) {
    super(...args);
    this.init();
  }

  protected override createWatcher(disposables: DisposableStore): IUniversalWatcher {
    return disposables.add(new NodeJSWatcher(undefined)) as unknown as IUniversalWatcher;
  }
}

/** The vendor provider with its recursive watches moved from the forked parcel process to the in-process Node.js watcher. */
export class NodeJSRecursiveDiskFileSystemProvider extends DiskFileSystemProvider {
  protected override createUniversalWatcher(...args: ConstructorParameters<typeof AbstractUniversalWatcherClient>) {
    return new NodeJSUniversalWatcherClient(...args);
  }
}

// shortcut: vendor defaults copied because files.contribution.ts (workbench UI) is not loaded; update when the vendor list changes.
const DEFAULT_WATCHER_EXCLUDE = ['.git/objects/**', '.git/subtree-cache/**', '.hg/store/**', '*/.git/objects/**', '*/.git/subtree-cache/**', '*/.hg/store/**'];

/** `onQuiet` waits this long after the last change, so an install or a build is one signal. */
const QUIET_MS = 1500;

/** What the vendor workbench WorkspaceWatcher does for the open folder: one recursive watch with files.watcherExclude. */
export function watchWorkspaceFolder(instantiation: IInstantiationService, folder: URI, log: (text: string) => void, onQuiet?: () => void): DisposableStore {
  const store = new DisposableStore();
  if (onQuiet) {
    const quiet = store.add(new RunOnceScheduler(onQuiet, QUIET_MS));
    store.add(instantiation.invokeFunction(accessor => accessor.get(IFileService)).onDidFilesChange(e => e.affects(folder) && quiet.schedule()));
  }
  instantiation.invokeFunction(accessor => {
    const files = accessor.get(IFileService);
    const exclude = accessor.get(IConfigurationService).getValue<IFilesConfiguration>({resource: folder}).files?.watcherExclude;
    const excludes = exclude ? Object.keys(exclude).filter(key => key && exclude[key] === true) : DEFAULT_WATCHER_EXCLUDE;
    store.add(files.onDidWatchError(error => log(`file watcher: ${String(error).includes('ENOSPC') ? 'ENOSPC, the inotify watch limit is reached' : String(error)}`)));
    store.add(files.watch(folder, {recursive: true, excludes}));
  });
  return store;
}
