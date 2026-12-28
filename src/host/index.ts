/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {bootServices, disposeServices} from '../core';
import {registerCommands} from '../core/commands';
import {nativeConfigFs, registerConfiguration, type ConfigFs} from '../core/configuration';
import {registerExtHost} from '../core/extHost';
import {registerFiles} from '../core/files';
import {registerMarkers} from '../core/markers';
import {registerSearch} from '../core/search';
import {registerWorkingCopy} from '../core/workingCopy';
import {registerWorkspace} from '../core/workspace';
import {registerAgentGuide} from './agentGuide';
import {wireAppLinks} from './appLinks';
import {registerDebug} from './debug';
import {registerRun} from './run';
import {registerExtensions} from './extensions';
import {registerGlibcBuilds} from './glibcBuilds';
import {registerMarketplace} from './marketplace';
import {registerExtHostCommands, wireExtHostSidecar} from './extHost';
import {registerLanguageFeatures} from './languageFeatures';
import {registerOutput} from './output';
import {registerScm} from './scm';
import {registerTasks} from './tasks';
import {registerTesting} from './testing';
import {resetExtWebviews} from './extWebviews';
import {registerWebviews} from './webview';
import NativeBRCore from '../../specs/NativeBRCore';
import {APP_VERSION, VSCODE_VERSION} from './version';

export type HostHandle = {
  ready: boolean;
  vscodeVersion: string;
  version: string;
};

let handle: HostHandle | null = null;
let bootError: unknown = null;

function startHost(configFs?: ConfigFs): HostHandle {
  if (handle?.ready) {
    return handle;
  }
  if (bootError) {
    throw bootError;
  }
  try {
    const architecture = NativeBRCore.getArchitecture();
    if (!architecture) {
      throw new Error('empty architecture');
    }
    bootServices();
    registerWorkspace();
    registerFiles();
    registerCommands();
    registerConfiguration(configFs ? {fs: configFs} : undefined);
    registerWorkingCopy();
    registerSearch();
    registerExtHost();
    registerLanguageFeatures();
    registerMarkers();
    registerOutput();
    wireExtHostSidecar();
    wireAppLinks();
    registerExtHostCommands();
    registerAgentGuide();
    registerScm();
    registerDebug();
    registerRun();
    registerExtensions();
    registerMarketplace();
    registerGlibcBuilds();
    registerWebviews();
    resetExtWebviews();
    registerTasks();
    registerTesting();
    handle = {ready: true, vscodeVersion: VSCODE_VERSION, version: APP_VERSION};
    return handle;
  } catch (err) {
    bootError = err;
    throw err;
  }
}

export async function bootHost(): Promise<HostHandle> {
  return startHost(handle?.ready ? undefined : await nativeConfigFs());
}

export async function disposeHost(): Promise<void> {
  handle = null;
  bootError = null;
  disposeServices();
}
