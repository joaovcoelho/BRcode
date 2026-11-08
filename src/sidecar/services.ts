/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// The one vendor InstantiationService of the sidecar. Every adopted MainThread* class is created
// through it, so they share one FileService, one storage and one command service.

import * as crypto from 'crypto';
import * as path from 'path';
import {URI} from '../../vendor/vscode/src/vs/base/common/uri.js';
import {Schemas} from '../../vendor/vscode/src/vs/base/common/network.js';
import {CommandService} from '../../vendor/vscode/src/vs/workbench/services/commands/common/commandService.js';
import {ICommandService} from '../../vendor/vscode/src/vs/platform/commands/common/commands.js';
import {IConfigurationService} from '../../vendor/vscode/src/vs/platform/configuration/common/configuration.js';
import {IEnvironmentService} from '../../vendor/vscode/src/vs/platform/environment/common/environment.js';
import {ExtensionStorageService, IExtensionStorageService} from '../../vendor/vscode/src/vs/platform/extensionManagement/common/extensionStorage.js';
import {FileService} from '../../vendor/vscode/src/vs/platform/files/common/fileService.js';
import {IFileService} from '../../vendor/vscode/src/vs/platform/files/common/files.js';
import {DiskFileSystemProvider} from '../../vendor/vscode/src/vs/platform/files/node/diskFileSystemProvider.js';
import {SyncDescriptor} from '../../vendor/vscode/src/vs/platform/instantiation/common/descriptors.js';
import {InstantiationService} from '../../vendor/vscode/src/vs/platform/instantiation/common/instantiationService.js';
import {ServiceCollection} from '../../vendor/vscode/src/vs/platform/instantiation/common/serviceCollection.js';
import {ILogService, NullLogService} from '../../vendor/vscode/src/vs/platform/log/common/log.js';
import {IProductService} from '../../vendor/vscode/src/vs/platform/product/common/productService.js';
import {IWorkspaceContextService, WorkbenchState} from '../../vendor/vscode/src/vs/platform/workspace/common/workspace.js';
import {IStorageService} from '../../vendor/vscode/src/vs/platform/storage/common/storage.js';
import {ITelemetryService} from '../../vendor/vscode/src/vs/platform/telemetry/common/telemetry.js';
import {NullTelemetryService} from '../../vendor/vscode/src/vs/platform/telemetry/common/telemetryUtils.js';
import {IUriIdentityService} from '../../vendor/vscode/src/vs/platform/uriIdentity/common/uriIdentity.js';
import {UriIdentityService} from '../../vendor/vscode/src/vs/platform/uriIdentity/common/uriIdentityService.js';
import {IExtensionService} from '../../vendor/vscode/src/vs/workbench/services/extensions/common/extensions.js';
import {SettingsConfigurationService} from './configuration.js';
import {FileStorageService} from './state.js';

export type HostAsk = (name: string, args: unknown, timeoutMs: number) => Promise<unknown>;

export interface ServiceOptions {
  stateDir: string;
  posixRoot: string;
  /** Not used yet: later units give their adapters the app through it. */
  ask: HostAsk;
  log: (text: string) => void;
  /** Sends an activation event to the extension host; read when the first command runs. */
  activateByEvent?: (event: string) => Promise<void>;
}

/** Only what CommandService calls. The sidecar has no extension scan of its own: the host already runs. */
class ExtensionServiceAdapter {
  declare readonly _serviceBrand: undefined;

  constructor(private readonly activate: (event: string) => Promise<void>) {}

  activateByEvent(event: string): Promise<void> {
    return this.activate(event);
  }

  whenInstalledExtensionsRegistered(): Promise<boolean> {
    return Promise.resolve(true);
  }
}

/** The workspace key is a hash of the full root, so two folders with the same name keep separate state. */
export function createServices({stateDir, posixRoot, log, activateByEvent = () => Promise.resolve()}: ServiceOptions) {
  const workspaceKey = crypto.createHash('sha256').update(posixRoot).digest('hex').slice(0, 16);
  const storage = new FileStorageService(
    path.join(stateDir, 'globalStorage', 'state.json'),
    path.join(stateDir, 'workspaceStorage', workspaceKey, 'state.json'),
    log,
  );
  const logService = new NullLogService();
  const files = new FileService(logService);
  files.registerProvider(Schemas.file, new DiskFileSystemProvider(logService));
  const configuration = new SettingsConfigurationService(
    URI.file(path.join(stateDir, 'User', 'settings.json')),
    URI.file(path.posix.join(posixRoot, '.vscode', 'settings.json')),
    files,
    logService,
  );
  const services = new ServiceCollection(
    [IStorageService, storage],
    [ILogService, logService],
    [IProductService, {_serviceBrand: undefined}],
    [ITelemetryService, NullTelemetryService],
    [IFileService, files],
    [IUriIdentityService, new SyncDescriptor(UriIdentityService)],
    [IExtensionService, new ExtensionServiceAdapter(activateByEvent)],
    [ICommandService, new SyncDescriptor(CommandService)],
    [IExtensionStorageService, new SyncDescriptor(ExtensionStorageService)],
    [IConfigurationService, configuration],
    // Only what MainThreadConfiguration reads: one open folder, a built (non-development) app.
    [IWorkspaceContextService, {getWorkbenchState: () => WorkbenchState.FOLDER}],
    [IEnvironmentService, {isBuilt: true, isExtensionDevelopment: false}],
  );
  return {instantiation: new InstantiationService(services), storage, configuration};
}
