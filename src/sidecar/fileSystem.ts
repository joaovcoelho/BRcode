/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// Vendor MainThreadFileSystem on the shared FileService. Only host-owned schemes are refused here;
// the vendor FileService already throws for a scheme that is registered twice.

import {FileSystemProviderCapabilities} from '../../vendor/vscode/src/vs/platform/files/common/files.js';
import {MainThreadFileSystem} from '../../vendor/vscode/src/vs/workbench/api/browser/mainThreadFileSystem.js';

const HOST_SCHEMES = new Set(['file', 'brcode-saf', 'content', 'untitled', 'vscode-remote', 'vscode-userdata', 'vscode-file']);

export class HostSchemeGuardFileSystem extends MainThreadFileSystem {
  override async $registerFileSystemProvider(handle: number, scheme: string, capabilities: FileSystemProviderCapabilities, readonlyMessage?: never): Promise<void> {
    if (HOST_SCHEMES.has(scheme)) {
      throw new Error(`The scheme ${scheme} belongs to the host`);
    }
    return super.$registerFileSystemProvider(handle, scheme, capabilities, readonlyMessage);
  }
}
