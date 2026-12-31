/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// The guide that tells agents where they run (docs/guide/GUIDE.md). The extension host's Node writes the skill, because
// only it can make the link for the Claude folder; the app carries the text, so people can always read it.

import type {GuideStatus, HomeSkill} from '../sidecar/agentGuide';
import {allowFiles, allowFolders} from '../core/files';
import {sshEditorFile} from './ssh/editorFiles';
import {capabilities} from './app';
import {clipboardWrite} from './clipboard';
import {invokeMainThread, onExtHostReady} from './extHost';
import guide from './generated/guide.json';
import {showMessage} from './messages';
import {BRCODE_VERSION} from './version';

export const DOCUMENTATION_COMMAND_ID = 'workbench.action.openDocumentationUrl';
export const COPY_GUIDE_COMMAND_ID = 'brcode.copyGuideForChat';

const SENDER = {severity: 1, extensionName: 'BRcode'};
const KEEP = 0;
const REPLACE = 1;

const appRoot = () => (require('../../specs/NativeBRCoreApp').default as {appDirs(): {appRoot: string}}).appDirs().appRoot;

export const guideText = () => (capabilities().loader ? guide.full : guide.play).replaceAll('{{version}}', BRCODE_VERSION);

const ask = (action: 'setup' | 'install' | 'status') =>
  invokeMainThread('agentGuide', {action, text: guideText(), home: `${appRoot()}/home`, stateFile: `${appRoot()}/guide/state.json`}) as Promise<GuideStatus | null>;

async function setup(): Promise<void> {
  const status = await ask('setup');
  if (status?.newer) {
    const choice = await showMessage({
      ...SENDER,
      message: 'You changed the BRcode guide, so BRcode did not update it.',
      items: [
        {title: 'Keep mine', handle: KEEP},
        {title: 'Use new guide', handle: REPLACE},
      ],
    });
    if (choice === REPLACE) {
      await ask('install');
    }
  }
}

export function registerAgentGuide(): void {
  allowFolders([...['.agents', '.claude', '.copilot'].map(dir => `${appRoot()}/home/${dir}/skills`), `${appRoot()}/guide`]);
  allowFiles(sshEditorFile(`${appRoot()}/home/.ssh`));
  onExtHostReady(() => void setup().catch(() => {}));
}

/** The uri of the guide as agents see it, or of the app's own copy when they cannot find it. */
export async function documentation(): Promise<string> {
  const status = await ask('status').catch(() => null);
  if (status?.state === 'installed' || status?.state === 'edited') {
    return `file://${status.file}`;
  }
  const copy = `${appRoot()}/guide/GUIDE.md`;
  const fs = require('../../specs/NativeBRCoreFS').default as {posixWriteTextAtomic(path: string, text: string): Promise<void>};
  await fs.posixWriteTextAtomic(copy, guideText());
  if (status?.state === 'missing') {
    void showMessage({...SENDER, message: 'Agents cannot find this guide.', items: [{title: 'Install for agents', handle: REPLACE}]})
      .then(choice => (choice === REPLACE ? ask('install') : undefined))
      .catch(() => {});
  }
  return `file://${copy}`;
}

/** One line that points any agent at the guide: a chat's "@" list shows only the opened folder. Returns what to tell the user. */
export async function copyGuideForChat(): Promise<string> {
  try {
    const file = (await documentation()).slice('file://'.length);
    clipboardWrite(`Before you start, read ${file}. It says where you are running and what does not work here.`);
    return 'Guide line copied. Paste it in a chat.';
  } catch {
    return 'Could not copy the guide line.';
  }
}

/** Skills in the home folder, which every project shares; none while the extension host is down. */
export async function homeSkills(): Promise<HomeSkill[]> {
  try {
    const found = await invokeMainThread('homeSkills', {home: `${appRoot()}/home`});
    return Array.isArray(found) ? found : [];
  } catch {
    return [];
  }
}
