/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {expectHouse} from '../testing/expectHouse';
import {spawnSync} from 'child_process';
import {chmodSync, existsSync, readFileSync, readdirSync, writeFileSync} from 'fs';
import {Alert} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import {openInBrowser} from '../../host/browserLink';
import {executeCommand} from '../../host/commands';
import {useExtensionPrompts} from '../../host/quickInput';
import {macSys} from '../../host/__tests__/fixtures/macSys';
import {TYPE_A_COMMAND} from '../../host/ssh/config';
import {useSshSessions} from '../../host/ssh/link';
import * as keyboard from '../keyboard/controller';
import {HOST_SCRIPT, keys, NOT_A_KEY, pickKey, PUBLIC_SCRIPT} from '../../host/ssh/ssh';
import {refresh, useRemote} from '../../host/ssh/store';
import {addHost, copyPublicKey, deleteKey, importKey, keyNotice, openRemoteList} from '../remote/actions';
import {RemoteExplorer} from '../remote/RemoteExplorer';
import {SshLostBar} from '../remote/SshLostBar';

let mockMac: ReturnType<typeof macSys>;
const mockClipboard = jest.fn();
const mockWrite = jest.fn(async (_id: number, _bytes: string) => {});
jest.mock('../../host/ssh/ssh', () => ({...jest.requireActual('../../host/ssh/ssh'), deviceSys: () => mockMac.sys}));
jest.mock('../../host/app', () => ({clipboard: (text: string) => mockClipboard(text), openExternal: jest.fn()}));
jest.mock('../../host/commands', () => ({executeCommand: jest.fn(async () => {})}));
jest.mock('react-native/Libraries/Components/ToastAndroid/ToastAndroid', () => ({__esModule: true, default: {show: jest.fn(), LONG: 1}}));
jest.mock('../../host/workbench', () => ({OPEN_FILE_COMMAND_ID: 'brcode.openFile'}));
jest.mock('../../host/terminals', () => ({
  create: jest.fn(),
  show: jest.fn(),
  subscribe: jest.fn(),
  write: (id: number, bytes: string) => mockWrite(id, bytes),
  list: () => [{id: 7, ptyId: 'p1', name: 'home'}],
}));

beforeEach(() => {
  mockMac = macSys();
  mockClipboard.mockClear();
  useExtensionPrompts.setState({prompt: undefined});
});

async function until<T>(find: () => T | undefined | false): Promise<T> {
  for (let i = 0; i < 500; i++) {
    const found = find();
    if (found) {
      return found;
    }
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error('never happened');
}

const prompt = () => until(() => useExtensionPrompts.getState().prompt) as Promise<any>;

async function type(text: string) {
  const card = await prompt();
  card.send({event: 'value', value: text});
  card.send({event: 'accept'});
}

function hide() {
  const card = useExtensionPrompts.getState().prompt as any;
  useExtensionPrompts.setState({prompt: undefined});
  card.send({event: 'hide'});
}

const file = () => (existsSync(mockMac.config) ? readFileSync(mockMac.config, 'utf8') : null);

test('US2-AC5: `ssh -p`, an empty line and `ls` keep the input open with the text, and the file is unchanged', async () => {
  const done = addHost();
  expect((await prompt()).reason).toBe('Enter SSH Connection Command');
  for (const text of ['ssh -p', '', 'ls']) {
    await type(text);
    const card = await until(() => (useExtensionPrompts.getState().prompt as any)?.validation && (useExtensionPrompts.getState().prompt as any));
    expect([card.validation.message, card.value]).toEqual([TYPE_A_COMMAND, text]);
  }
  hide();
  await done;
  expect(file()).toBeNull();
});

test('US2-AC6: the same host name twice shows the message with its button and leaves the file unchanged', async () => {
  const first = addHost();
  await type('ssh ana@10.0.2.2 -p 2222');
  await first;
  const before = file();
  const second = addHost();
  await type('ssh bob@10.0.2.2');
  const message = await until(() => (useExtensionPrompts.getState().prompt as any)?.kind === 'message' && (useExtensionPrompts.getState().prompt as any));
  expect(message.reason).toBe('A host named 10.0.2.2 already exists');
  expect(message.items.map((i: {title: string}) => i.title)).toEqual(['Open SSH Configuration File']);
  message.resolve(undefined);
  await second;
  expect(file()).toBe(before);
});

test('US5-AC2: a key that ssh does not try by itself is asked for, and written for the host', async () => {
  mockMac.keygen(`${mockMac.dir}/work_key`);
  const done = addHost();
  await type('ssh ana@10.0.2.2 -p 2222');
  const card = await until(() => (useExtensionPrompts.getState().prompt as any)?.kind === 'pick' && (useExtensionPrompts.getState().prompt as any));
  expect([card.reason, card.items[0].label]).toEqual(['Key for this host', 'work_key']);
  card.send({event: 'selection', handles: [0]});
  card.send({event: 'accept'});
  await done;
  expect(file()).toContain('    IdentityFile ~/.ssh/work_key\n');
});

test('US3-AC2: the copied text equals the content of the .pub file and holds no private key', async () => {
  mockMac.keygen(`${mockMac.dir}/id_ed25519`, 'correct horse');
  await expect(keys(mockMac.sys)).resolves.toEqual([{name: 'id_ed25519', type: 'ED25519'}]);
  await copyPublicKey('id_ed25519');
  expect(mockClipboard.mock.calls).toEqual([[readFileSync(`${mockMac.dir}/id_ed25519.pub`, 'utf8').trimEnd()]]);
  expect(mockClipboard.mock.calls[0][0]).not.toContain('PRIVATE KEY');
  // A .pub file that holds the private key is refused.
  writeFileSync(`${mockMac.dir}/id_ed25519.pub`, readFileSync(`${mockMac.dir}/id_ed25519`));
  const refused = copyPublicKey('id_ed25519');
  (await prompt()).resolve(undefined);
  await refused;
  expect(mockClipboard).toHaveBeenCalledTimes(1);
});

const picked = (name: string, content: string | Buffer) => {
  const from = `${mockMac.appRoot}/${name}`;
  writeFileSync(from, content);
  mockMac.picks.push(from);
};

test('US5-AC3: a photo, a .pub file and a PuTTY file are refused and add nothing to the key folder', async () => {
  mockMac.keygen(`${mockMac.appRoot}/real`);
  for (const [name, content] of [
    ['photo.jpg', Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16])],
    ['real.pub', readFileSync(`${mockMac.appRoot}/real.pub`)],
    ['putty.ppk', 'PuTTY-User-Key-File-3: ssh-ed25519\nEncryption: none\n'],
    ['broken', '-----BEGIN OPENSSH PRIVATE KEY-----\njunk\n-----END OPENSSH PRIVATE KEY-----\n'],
  ] as const) {
    picked(name, content);
    const done = importKey();
    const card = await prompt();
    expect([name, card.reason]).toEqual([name, NOT_A_KEY]);
    card.resolve(undefined);
    useExtensionPrompts.setState({prompt: undefined});
    await done;
    expect(readdirSync(mockMac.dir)).toEqual([]);
  }
});

async function importAs(name: string) {
  const done = importKey();
  await type(name);
  const card = await until(() => (useExtensionPrompts.getState().prompt as any)?.kind === 'message' && (useExtensionPrompts.getState().prompt as any));
  card.resolve(undefined);
  useExtensionPrompts.setState({prompt: undefined});
  await done;
}

test('US5-AC4: two files with one name: another name is asked and the first key keeps its content', async () => {
  mockMac.keygen(`${mockMac.appRoot}/a`, 'first pass');
  mockMac.keygen(`${mockMac.appRoot}/b`);
  picked('work_key', readFileSync(`${mockMac.appRoot}/a`));
  await importAs('work_key');
  const first = readFileSync(`${mockMac.dir}/work_key`);
  picked('work_key', readFileSync(`${mockMac.appRoot}/b`));
  const done = importKey();
  const card = await prompt();
  expect([card.reason, card.value]).toEqual(['A key named work_key already exists. Name for this key', 'work_key_2']);
  await type('work_key');
  await until(() => (useExtensionPrompts.getState().prompt as any)?.validation);
  await type('work_key_2');
  const message = await until(() => (useExtensionPrompts.getState().prompt as any)?.kind === 'message' && (useExtensionPrompts.getState().prompt as any));
  message.resolve(undefined);
  useExtensionPrompts.setState({prompt: undefined});
  await done;
  expect(readFileSync(`${mockMac.dir}/work_key`)).toEqual(first);
  expect(readdirSync(mockMac.dir).sort()).toEqual(['work_key', 'work_key_2', 'work_key_2.pub']);
});

test('US5-AC5: leaving the picker shows nothing and adds nothing', async () => {
  await importKey();
  expect(useExtensionPrompts.getState().prompt).toBeUndefined();
  expect(readdirSync(mockMac.dir)).toEqual([]);
});

test('US5-AC6: Cancel keeps both files; Delete removes both and no other file', async () => {
  mockMac.keygen(`${mockMac.dir}/work_key`);
  mockMac.keygen(`${mockMac.dir}/work_key_2`);
  const alert = jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => buttons![0].onPress!());
  await deleteKey('work_key');
  expect(alert.mock.calls[0][1]).toContain('work_key');
  expect(readdirSync(mockMac.dir)).toHaveLength(4);
  alert.mockImplementation((_t, _m, buttons) => buttons![1].onPress!());
  await deleteKey('work_key');
  expect(readdirSync(mockMac.dir).sort()).toEqual(['work_key_2', 'work_key_2.pub']);
});

test('US3-AC5: a ssh-keygen that fails leaves no public key file behind', () => {
  mockMac.keygen(`${mockMac.dir}/k`, 'secret pass', '-q');
  const res = spawnSync('/bin/sh', ['-c', PUBLIC_SCRIPT, 'sh', '/usr/bin/false', `${mockMac.dir}/x`]);
  expect(res.status).toBe(1);
  expect(readdirSync(mockMac.dir).sort()).toEqual(['k', 'k.pub']);
});

test('US4-AC5: exit code 0 shows no bar, exit code 255 shows the bar, and Reconnect runs ssh again', async () => {
  const fake = `${mockMac.appRoot}/fakessh`;
  const run = async (code: number, input: string) => {
    writeFileSync(fake, `#!/bin/sh\necho ran\nexit ${code}\n`);
    chmodSync(fake, 0o755);
    useSshSessions.setState({nonces: {p1: 'n1'}, lost: {}});
    const res = spawnSync('/bin/sh', ['-c', HOST_SCRIPT, 'ssh', 'n1', 'home', fake], {input, encoding: 'utf8'});
    // eslint-disable-next-line no-control-regex
    for (const [, url] of res.stdout.matchAll(/\x1b\]7777;open;([^\x07]*)\x07/g)) {
      await ReactTestRenderer.act(async () => {
        await openInBrowser(url);
      });
    }
    let tree!: ReactTestRenderer.ReactTestRenderer;
    ReactTestRenderer.act(() => {
      tree = ReactTestRenderer.create(<SshLostBar ptyId="p1" />);
    });
    return {tree, status: res.status, runs: res.stdout.split('ran').length - 1, out: res.stdout};
  };

  const left = await run(0, '');
  expect([left.status, left.tree.toJSON()]).toEqual([0, null]);
  expect(left.out).toContain('Connecting to home...');

  ReactTestRenderer.act(() => left.tree.unmount());
  const lost = await run(255, '');
  const reconnect = lost.tree.root.findByProps({accessibilityLabel: 'Reconnect'});
  expectHouse(lost.tree, 'Reconnect'); // US4-AC2
  expect(JSON.stringify(lost.tree.toJSON())).toContain('Connection to ');
  ReactTestRenderer.act(() => reconnect.props.onPress());
  expect(mockWrite).toHaveBeenCalledWith(7, '\n');

  ReactTestRenderer.act(() => lost.tree.unmount());
  // The line Reconnect sends makes the same process run ssh a second time.
  expect((await run(255, '\n')).runs).toBe(2);
});

test('the Remote Explorer page shows the empty words, then the saved machines and keys', async () => {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(<RemoteExplorer shown />);
  });
  const settle = (done: () => boolean) => ReactTestRenderer.act(async () => void (await until(done)));
  const text = () => JSON.stringify(tree.toJSON());
  await settle(() => text().includes('No SSH keys yet'));
  expect(text()).toContain('No SSH hosts yet');
  writeFileSync(mockMac.config, 'Host home\n  HostName 10.0.2.2\n  User ana\n');
  mockMac.keygen(`${mockMac.dir}/id_ed25519`);
  await ReactTestRenderer.act(async () => tree.root.findByProps({accessibilityLabel: 'Refresh'}).props.onPress());
  await settle(() => text().includes('ana@10.0.2.2:22') && text().includes('ED25519'));
  expect(tree.root.findByProps({accessibilityLabel: 'More actions for home'})).toBeTruthy();
  ReactTestRenderer.act(() => tree.unmount());
});

test('the remote button list: machines, then the two actions, and the row tapped is the one that runs', async () => {
  writeFileSync(mockMac.config, 'Host home\nHost build\n');
  const done = openRemoteList();
  const card = await until(() => (useExtensionPrompts.getState().prompt as any)?.items.length === 4 && (useExtensionPrompts.getState().prompt as any));
  expect(card.items.map((i: {label: string}) => i.label)).toEqual(['home', 'build', 'Add New SSH Host...', 'Show Remote Explorer']);
  card.send({event: 'selection', handles: [3]});
  card.send({event: 'accept'});
  await done;
  expect(executeCommand).toHaveBeenCalledWith('workbench.view.remote');
});

test('a lost connection closes the terminal keyboard once, and Reconnect opens it only if it was open', () => {
  const state = jest.spyOn(keyboard, 'getKeyboardState');
  const hidden = jest.spyOn(keyboard, 'hide').mockImplementation(() => {});
  const drop = (visible: boolean) => {
    state.mockReturnValue({visible, surface: 'terminal'} as ReturnType<typeof keyboard.getKeyboardState>);
    useSshSessions.setState({nonces: {p1: 'n1'}, lost: {n1: true}, keyboardFor: null, reopen: {}});
    let tree!: ReactTestRenderer.ReactTestRenderer;
    ReactTestRenderer.act(() => {
      tree = ReactTestRenderer.create(<SshLostBar ptyId="p1" />);
    });
    ReactTestRenderer.act(() => tree.root.findByProps({accessibilityLabel: 'Reconnect'}).props.onPress());
    ReactTestRenderer.act(() => tree.unmount());
    return useSshSessions.getState().keyboardFor;
  };
  expect(drop(true)).toBe('p1');
  expect(hidden).toHaveBeenCalledTimes(1);
  expect(drop(false)).toBeNull();
  expect(hidden).toHaveBeenCalledTimes(1);
  state.mockRestore();
  hidden.mockRestore();
});

const LEFTOVERS = ['.picked-old_key', '.brcode-entry', '.brcode-line.tmp', '.brcode-add.pub', 'config.brcode-4242'];

test('files a killed run left are removed at the first read of the folder, and nothing else', async () => {
  mockMac.keygen(`${mockMac.dir}/work_key`);
  for (const name of [...LEFTOVERS, 'config', 'known_hosts']) {
    writeFileSync(`${mockMac.dir}/${name}`, '');
  }
  await refresh(mockMac.sys);
  expect(readdirSync(mockMac.dir).sort()).toEqual(['config', 'known_hosts', 'work_key', 'work_key.pub']);
});

test('the picked copy in use survives a first read and a second pick; a stale one goes before the pick', async () => {
  mockMac.keygen(`${mockMac.appRoot}/a`);
  writeFileSync(`${mockMac.dir}/.picked-old_key`, '');
  picked('work_key', readFileSync(`${mockMac.appRoot}/a`));
  const done = importKey();
  await prompt();
  expect(readdirSync(mockMac.dir)).toEqual(['.picked-work_key']);
  await refresh(mockMac.sys);
  await pickKey(mockMac.sys); // the user leaves this second picker
  expect(readdirSync(mockMac.dir)).toEqual(['.picked-work_key']);
  hide();
  await done;
  expect(readdirSync(mockMac.dir)).toEqual([]);
});

test('one key and two keys have their own notice words', () => {
  expect(keyNotice(1)).toBe('This key stays in BRcode and is deleted with the app. Extensions, programs and agents in BRcode can read it. A passphrase protects it.');
  expect(keyNotice(2)).toBe('These keys stay in BRcode and are deleted with the app. Extensions, programs and agents in BRcode can read them. A passphrase protects them.');
});

test('a host with no user set shows only the host name and port', async () => {
  writeFileSync(mockMac.config, 'Host plain\n  HostName 10.0.2.2\nHost named\n  HostName 10.0.2.2\n  User ana\n');
  await refresh(mockMac.sys);
  expect(useRemote.getState().machines.map(m => m.detail)).toEqual(['10.0.2.2:22', 'ana@10.0.2.2:22']);
});
