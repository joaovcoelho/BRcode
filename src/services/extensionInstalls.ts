/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {create} from 'zustand';
import type {ExtensionDTO} from '../host/extensions';
import type {InstallStep} from '../host/marketplace';

export type InstallLane = {
  id: string;
  name: string;
  state: 'running' | 'done' | 'failed';
  text: string;
  /** 0 to 1 while the size of the download is known. */
  fraction?: number;
};

type Ask = (ext: ExtensionDTO, verified: boolean) => Promise<boolean>;

/** Marketplace installs and updates since the app started, in the order they began. They outlive the Extensions page. */
export const useExtensionInstalls = create<{lanes: InstallLane[]}>(() => ({lanes: []}));

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const patch = (id: string, change: Partial<InstallLane>) =>
  useExtensionInstalls.setState(({lanes}) => ({lanes: lanes.map(l => (same(l.id, id) ? {...l, ...change} : l))}));

const drop = (id: string) => useExtensionInstalls.setState(({lanes}) => ({lanes: lanes.filter(l => !same(l.id, id))}));

export const isInstalling = (lanes: InstallLane[], id: string) => lanes.some(l => l.state === 'running' && same(l.id, id));

export const clearFinishedInstalls = () =>
  useExtensionInstalls.setState(({lanes}) => ({lanes: lanes.filter(l => l.state === 'running')}));

// Android shows one alert at a time: a second one dismisses the first, which counts as Cancel.
let lastQuestion: Promise<unknown> = Promise.resolve();
function inTurn(ask: () => Promise<boolean>): Promise<boolean> {
  const answer = lastQuestion.then(ask);
  lastQuestion = answer.catch(() => {});
  return answer;
}

const mb = (bytes: number) => (bytes / 1048576).toFixed(1);

function laneText(step: InstallStep): Partial<InstallLane> {
  if (step.kind === 'installing') {
    return {text: 'Installing', fraction: undefined};
  }
  return step.total
    ? {text: `Downloading ${mb(step.got)} / ${mb(step.total)} MB`, fraction: step.got / step.total}
    : {text: `Downloading ${mb(step.got)} MB`, fraction: undefined};
}

/** Installs or updates one extension in its own lane. Resolves to it, or to undefined when it failed, was cancelled or runs already. */
export async function installInLane({id, name, updating}: {id: string; name: string; updating: boolean}, ask: Ask): Promise<ExtensionDTO | undefined> {
  if (isInstalling(useExtensionInstalls.getState().lanes, id)) {
    return undefined;
  }
  drop(id);
  useExtensionInstalls.setState(({lanes}) => ({lanes: [...lanes, {id, name, state: 'running', text: 'Starting'}]}));
  const askInTurn: Ask = async (ext, verified) => {
    patch(id, {text: 'Waiting for your answer', fraction: undefined});
    const yes = await inTurn(() => ask(ext, verified));
    patch(id, {text: 'Installing'});
    return yes;
  };
  try {
    const {installFromMarketplace} = require('../host/marketplace') as typeof import('../host/marketplace');
    const ext = await installFromMarketplace(id, askInTurn, step => patch(id, laneText(step)));
    patch(id, {name: ext.name, state: 'done', text: `${updating ? 'Updated to' : 'Installed'} ${ext.version}`, fraction: undefined});
    return ext;
  } catch (err) {
    if ((err as {code?: string}).code === 'Cancelled') {
      drop(id);
    } else {
      patch(id, {state: 'failed', text: err instanceof Error ? err.message : String(err), fraction: undefined});
    }
    return undefined;
  }
}
