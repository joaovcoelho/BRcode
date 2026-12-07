/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import type {WorkspaceIdentity} from '../../core/workspace';
import type {FileEntryDTO} from '../../host/files';
import {parseHidden, withHidden} from '../../services/statusEntries';
import {MENU_WIDTH, menuHeight, placeMenu} from '../shell/menuPlacement';
import {middleEllipsis, parentFolderName, tabLabels} from '../shell/tabLabels';
import {closeAfterConfirm, copyTabPath, revealAncestors} from '../shell/tabActions';
import {dirtyNamesAmong, discardMessage, tabKind, tabMenuItems, tabsToClose} from '../shell/tabMenu';

describe('middleEllipsis', () => {
  test('a name of 20 characters or fewer is unchanged', () => {
    expect(middleEllipsis('index.ts')).toBe('index.ts');
    expect(middleEllipsis('a'.repeat(20))).toBe('a'.repeat(20));
  });

  test('a long name is cut to 20 characters and keeps its extension', () => {
    const out = middleEllipsis('verylongcomponentname.tsx');
    expect(out).toHaveLength(20);
    expect(out.endsWith('me.tsx')).toBe(true);
    expect(out).toContain('…');
    expect(out.startsWith('verylongcompo')).toBe(true);
  });

  test('a long name without an extension keeps both ends', () => {
    const out = middleEllipsis('abcdefghijklmnopqrstuvwxyz');
    expect(out).toHaveLength(20);
    expect(out.startsWith('abcdefghij')).toBe(true);
    expect(out.endsWith('rstuvwxyz')).toBe(true);
  });

  test('an extension longer than half the limit is treated as plain text', () => {
    const out = middleEllipsis('a.' + 'b'.repeat(30));
    expect(out).toHaveLength(20);
  });

  test('a dotfile has no extension to keep', () => {
    expect(middleEllipsis('.' + 'x'.repeat(30))).toHaveLength(20);
  });
});

describe('duplicate tab names', () => {
  const FILE = (path: string) => ({uri: `brcode-saf:/ws/${path}`, name: path.split('/').pop()!});

  test('a name that is unique keeps its plain label', () => {
    const tabs = [FILE('src/a.ts'), FILE('src/b.ts')];
    expect(tabLabels(tabs)).toEqual({[tabs[0].uri]: 'a.ts', [tabs[1].uri]: 'b.ts'});
  });

  test('two tabs with one name add the parent folder to both labels', () => {
    const tabs = [FILE('api/index.ts'), FILE('ui/index.ts'), FILE('README.md')];
    const labels = tabLabels(tabs);
    expect(labels[tabs[0].uri]).toBe('api/index.ts');
    expect(labels[tabs[1].uri]).toBe('ui/index.ts');
    expect(labels[tabs[2].uri]).toBe('README.md');
  });

  test('the label with a folder is still capped at 20 characters', () => {
    const tabs = [FILE('averyverylongfoldername/index.ts'), FILE('b/index.ts')];
    const labels = tabLabels(tabs);
    expect(labels[tabs[0].uri]).toHaveLength(20);
    expect(labels[tabs[0].uri].endsWith('ex.ts')).toBe(true);
  });

  test('closing one of two tabs drops the folder from the other label', () => {
    const a = FILE('api/index.ts');
    expect(tabLabels([a])[a.uri]).toBe('index.ts');
  });

  test.each([
    ['file:///data/ws/src/app.ts', 'src'],
    ['brcode-saf:/MyProject/src/app.ts', 'src'],
    ['content://com.android.externalstorage.documents/tree/primary%3AMy/document/primary%3AMy%2Fsrc%2Fapp.ts', 'src'],
    ['content://com.android.externalstorage.documents/tree/primary%3AMy/document/primary%3AMy%2Fapp.ts', 'My'],
    ['untitled:Untitled-1', ''],
    ['content://x/%E0%A4%A', 'x'],
  ])('parent folder of %s is %s', (uri, parent) => {
    expect(parentFolderName(uri)).toBe(parent);
  });
});

describe('tab menu items per kind', () => {
  test('a file tab has every row', () => {
    expect(tabMenuItems(tabKind('brcode-saf:/ws/a.ts'))).toEqual([
      'Close',
      'Close Others',
      'Close to the Right',
      'Keep Open',
      'Copy Path',
      'Reveal in Explorer',
    ]);
  });

  test('an untitled tab has no path to copy or reveal', () => {
    expect(tabMenuItems(tabKind('untitled:Untitled-1'))).toEqual([
      'Close',
      'Close Others',
      'Close to the Right',
      'Keep Open',
    ]);
  });

  test('diff, panel and view tabs only close', () => {
    expect(tabMenuItems('other')).toEqual(['Close']);
    expect(tabMenuItems('other', true)).toEqual(['Close']);
  });

  test('Split Editor shows in code mode only, never on portrait', () => {
    expect(tabMenuItems('file')).not.toContain('Split Editor');
    expect(tabMenuItems('untitled')).not.toContain('Split Editor');
    expect(tabMenuItems('file', true)).toEqual([
      'Close',
      'Close Others',
      'Close to the Right',
      'Keep Open',
      'Split Editor',
      'Copy Path',
      'Reveal in Explorer',
    ]);
    expect(tabMenuItems('untitled', true)).toContain('Split Editor');
    expect(tabMenuItems('untitled', true)).not.toContain('Copy Path');
  });
});

describe('Close Others and Close to the Right', () => {
  const tabs = ['a', 'b', 'c', 'd'].map(n => ({uri: `u:${n}`, name: `${n}.ts`}));

  test('Close Others closes every other tab', () => {
    expect(tabsToClose(tabs, {}, 'u:b', 'others')).toEqual(['u:a', 'u:c', 'u:d']);
  });

  test('Close to the Right closes the tabs after the pressed one', () => {
    expect(tabsToClose(tabs, {}, 'u:b', 'right')).toEqual(['u:c', 'u:d']);
    expect(tabsToClose(tabs, {}, 'u:d', 'right')).toEqual([]);
  });

  test('Keep Open tabs stay', () => {
    expect(tabsToClose(tabs, {'u:c': true}, 'u:a', 'others')).toEqual(['u:b', 'u:d']);
    expect(tabsToClose(tabs, {'u:d': true}, 'u:a', 'right')).toEqual(['u:b', 'u:c']);
  });

  test('an unknown tab closes nothing', () => {
    expect(tabsToClose(tabs, {}, 'u:zzz', 'others')).toEqual([]);
  });

  test('dirty tabs among the closed ones are listed by name', () => {
    const dirty = new Set(['u:a', 'u:d']);
    const uris = tabsToClose(tabs, {}, 'u:b', 'others');
    expect(dirtyNamesAmong(tabs, uris, u => dirty.has(u))).toEqual(['a.ts', 'd.ts']);
    expect(dirtyNamesAmong(tabs, ['u:c'], u => dirty.has(u))).toEqual([]);
  });

  test('one confirm lists all dirty tabs and closes only after Discard', () => {
    const run = jest.fn();
    const confirm = jest.fn();
    closeAfterConfirm(['u:a', 'u:d'], ['a.ts', 'd.ts'], run, confirm);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm.mock.calls[0][0]).toBe(discardMessage(['a.ts', 'd.ts']));
    expect(confirm.mock.calls[0][0]).toContain('a.ts, d.ts');
    expect(run).not.toHaveBeenCalled();
    confirm.mock.calls[0][1]();
    expect(run).toHaveBeenCalledTimes(1);
  });

  test('no dirty tab closes without a confirm, and nothing to close does nothing', () => {
    const run = jest.fn();
    const confirm = jest.fn();
    closeAfterConfirm(['u:a'], [], run, confirm);
    expect(run).toHaveBeenCalledTimes(1);
    expect(confirm).not.toHaveBeenCalled();
    closeAfterConfirm([], [], run, confirm);
    expect(run).toHaveBeenCalledTimes(1);
  });
});

describe('Copy Path', () => {
  const identity: WorkspaceIdentity = {
    id: 'ab',
    folders: [{uri: 'brcode-saf:/MyProject', name: 'MyProject', index: 0}],
    posixRoot: 'file:///files/workspaces/ab',
    safTreeUri: 'content://com.android.externalstorage.documents/tree/primary%3AMyProject',
    policy: 'mirror',
  };
  const relativeOf = (_id: WorkspaceIdentity, uri: string) => (uri.startsWith('brcode-saf:/MyProject/') ? uri.slice('brcode-saf:/MyProject/'.length) : null);

  test('copies the path relative to the workspace, not the uri', () => {
    const copy = jest.fn();
    expect(copyTabPath('brcode-saf:/MyProject/src/app.ts', identity, relativeOf, copy)).toBe('Path copied');
    expect(copy).toHaveBeenCalledWith('src/app.ts');
  });

  test('a path outside the workspace, or no workspace, copies nothing', () => {
    const copy = jest.fn();
    expect(copyTabPath('brcode-saf:/Other/a.ts', identity, relativeOf, copy)).toBe('No path to copy');
    expect(copyTabPath('brcode-saf:/MyProject/a.ts', null, relativeOf, copy)).toBe('No path to copy');
    expect(copy).not.toHaveBeenCalled();
  });

  test('a name with % that makes the relative path throw copies nothing and does not throw', () => {
    const copy = jest.fn();
    const throwing = () => {
      throw new URIError('URI malformed');
    };
    expect(copyTabPath('brcode-saf:/MyProject/100%.txt', identity, throwing, copy)).toBe('No path to copy');
    expect(copy).not.toHaveBeenCalled();
  });
});

describe('Reveal in Explorer', () => {
  const dir = (name: string): FileEntryDTO => ({uri: `d:${name}`, name, type: 'directory'});
  const file = (name: string): FileEntryDTO => ({uri: `f:${name}`, name, type: 'file'});
  const tree: Record<string, FileEntryDTO[]> = {'d:src': [dir('ui'), file('index.ts')], 'd:ui': [file('Tab.tsx')]};
  const listDir = jest.fn(async (uri: string) => tree[uri]);

  test('lists every ancestor folder from the root and returns the file', async () => {
    const out = await revealAncestors([file('README.md'), dir('src')], ['src', 'ui', 'Tab.tsx'], listDir);
    expect(out.dirs.map(d => d.uri)).toEqual(['d:src', 'd:ui']);
    expect(out.dirs[1].kids).toEqual(tree['d:ui']);
    expect(out.target).toEqual(file('Tab.tsx'));
  });

  test('a file at the root needs no folders', async () => {
    const out = await revealAncestors([file('README.md')], ['README.md'], listDir);
    expect(out).toEqual({dirs: [], target: file('README.md')});
  });

  test('a missing segment returns no target', async () => {
    const out = await revealAncestors([dir('src')], ['src', 'gone', 'x.ts'], listDir);
    expect(out.target).toBeNull();
    expect(out.dirs.map(d => d.uri)).toEqual(['d:src']);
  });

  test('a file in the middle of the path stops the walk', async () => {
    const out = await revealAncestors([file('src')], ['src', 'x.ts'], listDir);
    expect(out).toEqual({dirs: [], target: null});
  });
});

describe('popup placement', () => {
  const screen = {width: 400, height: 800};
  const size = {width: MENU_WIDTH, height: menuHeight(6)};

  test('opens under the pressed element at the touch x', () => {
    expect(placeMenu({x: 100, top: 40, bottom: 76}, size, screen)).toEqual({left: 100, top: 76});
  });

  test('flips above the element when the bottom would leave the screen', () => {
    const pos = placeMenu({x: 100, top: 776, bottom: 800}, size, screen);
    expect(pos.top).toBe(776 - size.height);
    expect(pos.top + size.height).toBeLessThanOrEqual(776);
  });

  test('keeps inside the screen at the right and left edges', () => {
    expect(placeMenu({x: 390, top: 40, bottom: 76}, size, screen).left).toBe(400 - MENU_WIDTH - 8);
    expect(placeMenu({x: -20, top: 40, bottom: 76}, size, screen).left).toBe(8);
  });

  test('a menu taller than the room above is pulled back onto the screen', () => {
    const pos = placeMenu({x: 0, top: 100, bottom: 700}, {width: MENU_WIDTH, height: 780}, screen);
    expect(pos.top).toBeGreaterThanOrEqual(8);
    expect(pos.top + 780).toBeLessThanOrEqual(800);
  });
});

describe('hidden status items setting', () => {
  test('parseHidden keeps only strings and tolerates anything else', () => {
    expect(parseHidden(['a', 1, 'b', null])).toEqual(['a', 'b']);
    expect(parseHidden(undefined)).toEqual([]);
    expect(parseHidden('a')).toEqual([]);
  });

  test('withHidden adds once and removes', () => {
    expect(withHidden([], 'a', true)).toEqual(['a']);
    expect(withHidden(['a'], 'a', true)).toEqual(['a']);
    expect(withHidden(['a', 'b'], 'a', false)).toEqual(['b']);
    expect(withHidden(['b'], 'a', false)).toEqual(['b']);
  });
});
