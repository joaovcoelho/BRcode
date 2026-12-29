/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import ReactTestRenderer from 'react-test-renderer';

jest.mock('../../host/app', () => ({clipboard: jest.fn(), haptic: jest.fn()}));
jest.mock('../../host/files', () => ({
  FileError: class FileError extends Error {},
  list: jest.fn(),
  mkdir: jest.fn(),
  create: jest.fn(),
}));
jest.mock('../../core/search', () => ({filesExcluded: () => () => false}));
jest.mock('../../host/mirror', () => ({getMirrorStatus: () => ({}), subscribeMirror: () => () => {}}));
jest.mock('../../host/workspace', () => ({
  getWorkspaceIdentity: jest.fn(),
  relativeToWorkspace: jest.fn((_identity, uri: string) => uri.replace('root/', '')),
}));

import {clipboard} from '../../host/app';
import {create, list} from '../../host/files';
import {getWorkspaceIdentity} from '../../host/workspace';
import {useWorkspaceStore} from '../../services/workspaceStore';
import {useExplorer} from '../shell/useExplorer';
import {BUSY_STATUS, useExplorerActions} from '../shell/useExplorerActions';

const file = (uri: string) => ({uri, name: uri.split('/').pop()!, type: 'file' as const});
const dir = (uri: string) => ({uri, name: uri.split('/').pop()!, type: 'directory' as const});
let renderer: ReactTestRenderer.ReactTestRenderer;

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(getWorkspaceIdentity).mockReturnValue({safTreeUri: 'root'} as never);
  jest.mocked(list).mockResolvedValue([]);
  useWorkspaceStore.getState().reset();
});
afterEach(() => ReactTestRenderer.act(() => renderer.unmount()));

function mount(openTabs: string[] = [], selected: string | null = null, second: string | null = null) {
  const tabs = {tabs: openTabs.map((uri) => ({uri, name: file(uri).name})), active: [selected, second], rename: jest.fn()};
  const fs = {
    pickTree: jest.fn(async () => 'other'),
    remove: jest.fn(async () => {}),
    copy: jest.fn(async (_root: string, _uri: string, destDir: string, name: string) => file(`${destDir}/${name}`)),
    rename: jest.fn(async (_root: string, _uri: string, name: string) => `root/${name}`),
  };
  const ctx = {
    workspaceUri: 'root',
    selectedUri: selected,
    selectedUriRef: {current: selected},
    files: () => fs as never,
    editorTabs: () => tabs as never,
    loadFile: jest.fn(async () => {}),
    openPreview: jest.fn(async () => {}),
    openInBrowser: jest.fn(async () => {}),
    deleteEverywhere: jest.fn(),
    cancelAutoSave: jest.fn(),
    setSelectedUri: jest.fn(),
    setLang: jest.fn(),
    bufferUri: jest.fn(),
    setStatus: jest.fn(),
    setError: jest.fn(),
    setNameKind: jest.fn(),
    setNameValue: jest.fn(),
  };
  let api!: ReturnType<typeof useExplorerActions>;
  function Probe() {
    const explorer = useExplorer('root', ctx.setError);
    api = useExplorerActions({...ctx, explorer});
    return null;
  }
  ReactTestRenderer.act(() => {
    renderer = ReactTestRenderer.create(<Probe />);
  });
  const run = (fn: () => unknown) =>
    ReactTestRenderer.act(async () => {
      await fn();
    });
  const items = (entry = file('root/a.txt')) => api.explorerMenu(entry, 'root').flat();
  const press = (label: string, entry = file('root/a.txt')) =>
    run(() => items(entry).find((i) => i.label === label)!.onPress());
  return {ctx, fs, tabs, run, items, press, api: () => api};
}

test('a Markdown file, and only that, has an Open Preview row', async () => {
  const h = mount(['root/a.txt', 'root/notes.markdown'], null as never);
  expect(h.items().map(i => i.label)).not.toContain('Open Preview');
  expect(h.items(dir('root/docs.md') as never).map(i => i.label)).not.toContain('Open Preview');
  await h.press('Open Preview', file('root/notes.markdown'));
  expect(h.ctx.openPreview).toHaveBeenCalledWith(file('root/notes.markdown'));
});

test('an HTML file also has an Open in External Browser row', async () => {
  const h = mount(['root/report.html', 'root/notes.md'], null as never);
  expect(h.items(file('root/notes.md')).map(i => i.label)).not.toContain('Open in External Browser');
  await h.press('Open in External Browser', file('root/report.html'));
  expect(h.ctx.openInBrowser).toHaveBeenCalledWith(file('root/report.html'));
});

test('deleting a folder closes every open tab inside it', async () => {
  const h = mount(['root/d/a', 'root/d/sub/b', 'root/c'], 'root/d/a');
  await h.press('Delete', dir('root/d') as never);
  expect(h.api().deleteDialogProps.request).toMatchObject({title: 'Delete folder?', message: 'd and its contents will be removed.'});
  expect(h.fs.remove).not.toHaveBeenCalled();
  await h.run(() => h.api().deleteDialogProps.request!.onDelete());
  expect(h.fs.remove).toHaveBeenCalledWith('root', 'root/d');
  expect(h.ctx.deleteEverywhere.mock.calls).toEqual([['root/d/a'], ['root/d/sub/b']]);
  expect(h.ctx.cancelAutoSave).toHaveBeenCalledTimes(1);
  expect(h.ctx.setStatus).toHaveBeenCalledWith('Deleted d');
});

test('renaming the selected file updates the tab and the selected uri', async () => {
  const h = mount(['root/a.txt'], 'root/a.txt');
  await h.run(() => h.api().renameEntry('b.ts'));
  expect(h.fs.rename).toHaveBeenCalledWith('root', 'root/a.txt', 'b.ts');
  expect(h.tabs.rename).toHaveBeenCalledWith('root/a.txt', {uri: 'root/b.ts', name: 'b.ts'});
  expect(h.ctx.setSelectedUri).toHaveBeenCalledWith('root/b.ts');
  expect(h.ctx.setLang).toHaveBeenCalledWith('typescript');
  expect(h.ctx.bufferUri.mock.calls).toEqual([['root/b.ts', 0]]);
  expect(h.ctx.setStatus).toHaveBeenCalledWith('Renamed to b.ts');
});

test('a row rename wins over the open file and is used once', async () => {
  const h = mount([], 'root/open');
  await h.press('Rename...', file('root/row'));
  await h.run(() => h.api().renameEntry('x'));
  await h.run(() => h.api().renameEntry('y'));
  expect(h.fs.rename.mock.calls.map((c) => c[1])).toEqual(['root/row', 'root/open']);
});

test('cut then paste moves the file and clears the clip', async () => {
  const h = mount();
  await h.press('Cut');
  await h.press('Paste a.txt', dir('root/d') as never);
  expect(h.fs.copy).toHaveBeenCalledWith('root', 'root/a.txt', 'root/d', 'a.txt');
  expect(h.fs.remove).toHaveBeenCalledWith('root', 'root/a.txt');
  expect(h.ctx.setStatus).toHaveBeenLastCalledWith('Moved a.txt');
  expect(h.items().map((i) => i.label)).not.toContain('Paste a.txt');
});

test('copy then paste keeps the clip', async () => {
  const h = mount();
  await h.press('Copy');
  await h.press('Paste a.txt', dir('root/d') as never);
  expect(h.fs.copy).toHaveBeenCalledTimes(1);
  expect(h.fs.remove).not.toHaveBeenCalled();
  expect(h.items().map((i) => i.label)).toContain('Paste a.txt');
});

test('a second transfer is refused while one runs', async () => {
  const h = mount();
  let finish!: () => void;
  h.fs.copy.mockImplementationOnce(() => new Promise((resolve) => (finish = () => resolve(file('root/d/a.txt')))));
  let first!: Promise<unknown>;
  await h.run(() => {
    first = h.api().transfer(file('root/a.txt'), 'root/d', false);
  });
  await h.run(() => h.api().transfer(file('root/b'), 'root/d', false));
  expect(h.ctx.setStatus).toHaveBeenCalledWith('Wait for the current move or copy to finish');
  expect(h.fs.copy).toHaveBeenCalledTimes(1);
  await h.run(async () => {
    finish();
    await first;
  });
});

test('Copy Relative Path puts the posix path on the clipboard', async () => {
  const h = mount();
  await h.press('Copy Relative Path', file('root/d/a'));
  expect(clipboard).toHaveBeenCalledWith('d/a');
  expect(h.ctx.setStatus).toHaveBeenCalledWith('Path copied');
});

test('a new file goes into the folder of the menu row and opens', async () => {
  const h = mount();
  jest.mocked(create).mockResolvedValue(file('root/d/n') as never);
  await h.press('New File...', dir('root/d') as never);
  await h.run(() => h.api().createEntry('file', 'n'));
  expect(create).toHaveBeenCalledWith('root/d', 'n');
  expect(h.ctx.loadFile).toHaveBeenCalledWith(file('root/d/n'));
  expect(useWorkspaceStore.getState().expanded['root/d']).toBe(true);
});

const labels = (h: ReturnType<typeof mount>) => h.items().map((i) => i.label);

/** Starts a copy that stays running until the returned function is called. */
async function startTransfer(h: ReturnType<typeof mount>) {
  let finish!: () => void;
  h.fs.copy.mockImplementationOnce(() => new Promise((resolve) => (finish = () => resolve(file('root/d/x')))));
  let running!: Promise<unknown>;
  await h.run(() => {
    running = h.api().transfer(file('root/x'), 'root/d', false);
  });
  return () =>
    h.run(async () => {
      finish();
      await running;
    });
}

test('a refused paste keeps the Cut clip', async () => {
  const h = mount();
  jest.mocked(list).mockResolvedValue([file('root/d/a.txt')] as never);
  await h.press('Cut', file('root/d/a.txt'));
  await h.press('Paste a.txt', dir('root/d') as never);
  expect(h.fs.copy).not.toHaveBeenCalled();
  expect(labels(h)).toContain('Paste a.txt');
});

test('a paste that fails to copy keeps the Cut clip', async () => {
  const h = mount();
  h.fs.copy.mockRejectedValueOnce(new Error('disk full'));
  await h.press('Cut');
  await h.press('Paste a.txt', dir('root/d') as never);
  expect(h.ctx.setError).toHaveBeenCalledWith('disk full');
  expect(labels(h)).toContain('Paste a.txt');
});

test('opening another folder drops the clip', async () => {
  const h = mount();
  await h.press('Copy');
  await h.run(() => h.api().pickFolder());
  expect(labels(h)).not.toContain('Paste a.txt');
});

test('closing the folder drops the clip', async () => {
  const h = mount();
  await h.press('Copy');
  await h.run(() => h.api().resetFolder());
  expect(labels(h)).not.toContain('Paste a.txt');
});

test('a cancelled folder picker keeps the tree and the clip', async () => {
  const h = mount();
  await h.press('New File...', dir('root/d') as never);
  h.fs.pickTree.mockRejectedValueOnce(new Error('CANCELLED'));
  await h.press('Copy');
  await h.run(() => expect(h.api().pickFolder()).rejects.toThrow('CANCELLED'));
  expect(labels(h)).toContain('Paste a.txt');
  jest.mocked(create).mockResolvedValue(file('root/d/n') as never);
  await h.run(() => h.api().createEntry('file', 'n'));
  expect(create).toHaveBeenCalledWith('root/d', 'n');
});

test('rename is refused while a transfer runs', async () => {
  const h = mount([], 'root/a.txt');
  const finish = await startTransfer(h);
  await h.run(() => h.api().renameEntry('b'));
  expect(h.fs.rename).not.toHaveBeenCalled();
  expect(h.ctx.setStatus).toHaveBeenCalledWith(BUSY_STATUS);
  await finish();
});

test('deleting a row is refused while a transfer runs', async () => {
  const h = mount();
  const finish = await startTransfer(h);
  await h.press('Delete');
  await h.run(() => h.api().deleteDialogProps.request!.onDelete());
  expect(h.fs.remove).not.toHaveBeenCalled();
  expect(h.ctx.setStatus).toHaveBeenCalledWith(BUSY_STATUS);
  await finish();
});

test('a delete asked outside the menu (command palette) is refused only while a transfer runs', async () => {
  const h = mount();
  const remove = jest.fn(async () => {});
  const finish = await startTransfer(h);
  await h.run(() => h.api().askDelete('Delete file?', 'a', remove));
  await h.run(() => h.api().deleteDialogProps.request!.onDelete());
  expect(remove).not.toHaveBeenCalled();
  await finish();
  await h.run(() => h.api().deleteDialogProps.request!.onDelete());
  expect(remove).toHaveBeenCalledTimes(1);
});

test('a failed delete shows the error', async () => {
  const h = mount();
  h.fs.remove.mockRejectedValueOnce(new Error('denied'));
  await h.press('Delete');
  await h.run(() => h.api().deleteDialogProps.request!.onDelete());
  expect(h.ctx.setError).toHaveBeenCalledWith('denied');
});

test('a moved file shown in the unfocused group gets its new uri there', async () => {
  const h = mount(['root/a', 'root/b'], 'root/a', 'root/b');
  await h.run(() => h.api().transfer(file('root/b'), 'root/d', true));
  expect(h.ctx.bufferUri.mock.calls).toEqual([['root/d/b', 1]]);
});
