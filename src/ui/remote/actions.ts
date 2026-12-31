/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// What the Remote Explorer, the remote button and the SSH commands do.

import {Alert, ToastAndroid} from 'react-native';
import {clipboard} from '../../host/app';
import {executeCommand} from '../../host/commands';
import {isKeyName, parseSshCommand, TYPE_A_COMMAND} from '../../host/ssh/config';
import {useSshSessions} from '../../host/ssh/link';
import * as ssh from '../../host/ssh/ssh';
import {refresh, useRemote, type Machine} from '../../host/ssh/store';
import {OPEN_FILE_COMMAND_ID} from '../../host/workbench';
import {askMessage, askText, openPick, type Choice} from './prompts';

export const keyNotice = (count: number) =>
  count > 1
    ? 'These keys stay in BRcode and are deleted with the app. Extensions, programs and agents in BRcode can read them. A passphrase protects them.'
    : 'This key stays in BRcode and is deleted with the app. Extensions, programs and agents in BRcode can read it. A passphrase protects it.';

/** Closes what covers the terminal (the portrait drawer). */
type Leave = (() => void) | undefined;

// Lazy: it loads the native PTY module, which the status bar and the side bar must not need.
const terminals = () => require('../../host/terminals') as typeof import('../../host/terminals');

const toast = (text: string) => ToastAndroid.show(text, ToastAndroid.LONG);

/** Every action shows its own failure; none rejects. */
const guard =
  <A extends unknown[]>(action: (...args: A) => Promise<void>) =>
  async (...args: A): Promise<void> => {
    try {
      await action(...args);
    } catch (err) {
      await askMessage(err instanceof Error ? err.message : String(err), []);
    }
  };

const confirm = (title: string, message: string, button: string) =>
  new Promise<boolean>(resolve =>
    Alert.alert(title, message, [
      {text: 'Cancel', style: 'cancel', onPress: () => resolve(false)},
      {text: button, style: 'destructive', onPress: () => resolve(true)},
    ], {cancelable: true, onDismiss: () => resolve(false)}),
  );

/** A program in its own terminal, in front with the keyboard: questions and passwords go only there. */
async function terminal(name: string, shell: string, args: string[], leave: Leave, nonce?: string) {
  const sys = ssh.deviceSys();
  const entry = await terminals().create({name, shell, args, strictShell: true, cwd: ssh.paths(sys).home, anyCwdUnderFiles: true});
  useSshSessions.setState(s => ({
    keyboardFor: entry.ptyId,
    nonces: nonce ? {...s.nonces, [entry.ptyId]: nonce} : s.nonces,
  }));
  leave?.();
  terminals().show(entry.id);
  return entry;
}

/** The exit code; -1 when the user closed the terminal. */
const ended = (id: number) =>
  new Promise<number>(resolve => {
    const off = terminals().subscribe(event => {
      if (event.id === id && (event.type === 'exit' || event.type === 'close')) {
        off();
        resolve(event.type === 'exit' ? event.code : -1);
      }
    });
  });

export const connect = guard(async (name: string, leave?: () => void) => {
  const nonce = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
  await terminal(name, '/system/bin/sh', await ssh.hostArgs(ssh.deviceSys(), name, nonce), leave, nonce);
});

export const showExplorer = () => void executeCommand('workbench.view.remote');

export const openConfig = guard(async () => {
  const sys = ssh.deviceSys();
  await ssh.ensureConfig(sys);
  await ssh.machines(sys);
  await executeCommand(OPEN_FILE_COMMAND_ID, [`file://${ssh.paths(sys).config}`, 0]);
});

const hostRows = (machines: Machine[]): Choice[] => machines.map(m => ({label: m.name, description: m.detail}));

/** The remote button's list, and "SSH: Open Terminal on Host...". */
export const openRemoteList = guard(async () => {
  void refresh();
  const rows = () => {
    const {machines, error} = useRemote.getState();
    const first = error ? [{label: 'The SSH configuration file has an error', alwaysShow: true}] : hostRows(machines);
    return [...first, {label: 'Add New SSH Host...', alwaysShow: true}, {label: 'Show Remote Explorer', alwaysShow: true}];
  };
  // The list opens with what is known and fills in: it must not wait for ssh -G.
  const list = openPick('Open a terminal on a host', rows());
  let shown = useRemote.getState();
  const off = useRemote.subscribe(() => {
    shown = useRemote.getState();
    list.update(rows());
  });
  const index = await list.picked;
  off();
  if (index === undefined) {
    return;
  }
  const count = shown.error ? 1 : shown.machines.length;
  if (index === count) {
    await addHost();
  } else if (index === count + 1) {
    showExplorer();
  } else if (shown.error) {
    await openConfig();
  } else {
    await connect(shown.machines[index].name);
  }
});

export const addHost = guard(async () => {
  const line = await askText('Enter SSH Connection Command', {
    placeHolder: 'ssh user@host -p 22',
    check: text => (parseSshCommand(text) ? undefined : TYPE_A_COMMAND),
  });
  if (line === undefined) {
    return;
  }
  const sys = ssh.deviceSys();
  const host = parseSshCommand(line)!;
  const taken = async () => {
    if ((await askMessage(`A host named ${host.name} already exists`, ['Open SSH Configuration File'])) === 0) {
      await openConfig();
    }
  };
  if ((await ssh.machines(sys)).includes(host.name)) {
    await taken();
    return;
  }
  let key: string | undefined;
  const all = await ssh.keys(sys);
  if (!host.hasKey && all.some(k => !ssh.DEFAULT_KEYS.includes(k.name))) {
    const index = await openPick('Key for this host', [
      ...all.map(k => ({label: k.name, description: k.type})),
      {label: 'Default', description: 'Let ssh choose'},
    ]).picked;
    if (index === undefined) {
      return;
    }
    key = all[index]?.name;
  }
  if (!(await ssh.addHost(sys, host, key))) {
    await taken();
    return;
  }
  await refresh(sys);
  toast(`Host ${host.name} added`);
});

async function chooseKey(title: string): Promise<string | undefined> {
  const all = await ssh.keys(ssh.deviceSys());
  if (all.length === 0) {
    await askMessage('No SSH keys yet', []);
    return undefined;
  }
  if (all.length === 1) {
    return all[0].name;
  }
  const index = await openPick(title, all.map(k => ({label: k.name, description: k.type}))).picked;
  return index === undefined ? undefined : all[index].name;
}

/** The public line, asking ssh-keygen for the passphrase in a terminal only when nothing else gives it. */
async function publicLine(sys: ssh.Sys, name: string, leave: Leave): Promise<string | null> {
  const known = await ssh.publicKey(sys, name);
  if (known !== null) {
    return known;
  }
  const {dir, bin} = ssh.paths(sys);
  const entry = await terminal(`Public key ${name}`, '/system/bin/sh', ['-c', ssh.PUBLIC_SCRIPT, 'sh', bin('ssh-keygen'), `${dir}/${name}`], leave);
  return (await ended(entry.id)) === 0 ? ssh.publicKey(sys, name) : null;
}

export const copyPublicKey = guard(async (name?: string, leave?: () => void) => {
  const key = name ?? (await chooseKey('Copy Public Key'));
  const line = key === undefined ? null : await publicLine(ssh.deviceSys(), key, leave);
  if (line !== null) {
    clipboard(line);
    toast('Public key copied');
  }
});

export const newKey = guard(async (leave?: () => void) => {
  const sys = ssh.deviceSys();
  let name: string | undefined = 'id_ed25519';
  if (await ssh.keyTaken(sys, name)) {
    name = await askText('A key with that name exists. Name for the new key', {
      value: await ssh.freeKeyName(sys, name),
      check: async text =>
        !isKeyName(text) ? 'Type a file name without "/"' : (await ssh.keyTaken(sys, text)) ? `A key named ${text} already exists` : undefined,
    });
  }
  if (name === undefined) {
    return;
  }
  const {dir, bin} = ssh.paths(sys);
  const entry = await terminal('New key', bin('ssh-keygen'), ['-t', 'ed25519', '-C', 'BRcode', '-f', `${dir}/${name}`], leave);
  const code = await ended(entry.id);
  await refresh(sys);
  if (code === 0 && (await askMessage(`Key ${name} created`, ['Copy Public Key'], keyNotice(1))) === 0) {
    await copyPublicKey(name);
  }
});

export const importKey = guard(async () => {
  const sys = ssh.deviceSys();
  const picked = await ssh.pickKey(sys);
  if (!picked) {
    return;
  }
  let saved = false;
  try {
    let value = isKeyName(picked.name) ? picked.name : 'id_imported';
    while (!saved) {
      const taken = await ssh.keyTaken(sys, value);
      const name = await askText(taken ? `A key named ${value} already exists. Name for this key` : 'Name for this key', {
        value: taken ? await ssh.freeKeyName(sys, value) : value,
        check: async text =>
          !isKeyName(text) ? 'Type a file name without "/"' : (await ssh.keyTaken(sys, text)) ? `A key named ${text} already exists` : undefined,
      });
      if (name === undefined) {
        return;
      }
      value = name;
      saved = await ssh.saveKey(sys, picked, name);
    }
  } finally {
    if (!saved) {
      await ssh.dropPicked(sys, picked);
    }
  }
  await refresh(sys);
  await askMessage('Key imported. Delete the copy outside BRcode, because other apps can read it.', []);
});

export const deleteKey = guard(async (name: string) => {
  if (await confirm('Delete Key', `Delete the key ${name} and its public key?`, 'Delete')) {
    const sys = ssh.deviceSys();
    await ssh.deleteKey(sys, name);
    await refresh(sys);
  }
});

export const removeHostKey = guard(async (host: string) => {
  const question = `Remove the saved key for ${host}? Do this only if you know why the server's key changed.`;
  if (await confirm('Remove Saved Host Key', question, 'Remove')) {
    await ssh.removeHostKey(ssh.deviceSys(), host);
    toast(`Saved key for ${host} removed`);
  }
});

export const addPublicKey = guard(async (host: string, leave?: () => void) => {
  const sys = ssh.deviceSys();
  const key = await chooseKey('Add Public Key to Host');
  if (key === undefined || (await publicLine(sys, key, leave)) === null) {
    return;
  }
  const entry = await terminal(`Add key to ${host}`, '/system/bin/sh', await ssh.addKeyArgs(sys, host, key), leave);
  const code = await ended(entry.id);
  if (code > 0) {
    await askMessage(`The key was not added to ${host}`, []);
  } else if (code === 0) {
    // The server has the key: a failure from here on is only about the configuration file.
    const used = await ssh.useKeyFor(sys, host, key).catch(() => 'no block' as const);
    const hint = `To use it, add "IdentityFile ~/.ssh/${key}" for ${host} in the SSH configuration file.`;
    await askMessage(`Public key added to ${host}`, [], used === 'no block' ? hint : undefined);
  }
});

export const SSH_COMMANDS: {[id: string]: () => unknown} = {
  'brcode.ssh.openTerminal': openRemoteList,
  'openremotessh.explorer.add': addHost,
  'openremotessh.openConfigFile': openConfig,
  'brcode.ssh.createKey': () => newKey(),
  'brcode.ssh.importKey': importKey,
  'brcode.ssh.copyPublicKey': () => copyPublicKey(),
};
