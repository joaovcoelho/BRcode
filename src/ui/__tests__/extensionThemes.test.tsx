/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

const mockStorage: {[key: string]: unknown} = {};
const mockConfig: {[key: string]: unknown} = {};
const mockUpdate = jest.fn((..._args: unknown[]) => Promise.resolve());
jest.mock('../../host/configuration', () => ({
  getConfiguration: (key: string) => mockConfig[key],
  updateConfiguration: (...args: unknown[]) => mockUpdate(...args),
  onConfigurationChange: () => () => {},
  storageGet: (key: string) => mockStorage[key] ?? null,
  storageSet: (key: string, value: unknown) => {
    mockStorage[key] = JSON.parse(JSON.stringify(value));
    return Promise.resolve();
  },
}));
jest.mock('../../host/extHost', () => ({invokeMainThread: () => Promise.resolve(undefined)}));
jest.mock('../../host/quickInput', () => {
  let state: {prompt?: unknown} = {};
  return {useExtensionPrompts: {getState: () => state, setState: (next: object) => (state = {...state, ...next})}};
});

const theme = (id: string, background: string) => ({
  id,
  label: `${id} label`,
  type: 'dark',
  colors: {...require('../../host/generated/themes.json').themes['Dark Modern'].colors, 'editor.background': background},
  rules: [{token: 'comment', foreground: '#607080'}],
});

/** The app as it starts: new modules, the same storage. */
function start() {
  let app!: {
    themes: typeof import('../../host/themes');
    extension: typeof import('../../host/extensionThemes');
    settings: typeof import('../../host/settingsModel');
    chrome: typeof import('../shell/useChrome');
    select: typeof import('../shell/selectTheme');
    prompts: typeof import('../../host/quickInput');
    React: typeof import('react');
    renderer: typeof import('react-test-renderer');
  };
  jest.isolateModules(() => {
    app = {
      themes: require('../../host/themes'),
      extension: require('../../host/extensionThemes'),
      settings: require('../../host/settingsModel'),
      chrome: require('../shell/useChrome'),
      select: require('../shell/selectTheme'),
      prompts: require('../../host/quickInput'),
      React: require('react'),
      renderer: require('react-test-renderer'),
    };
  });
  const seen: Array<{themeId: string; bg: string}> = [];
  function Probe() {
    const {themeId, tokens} = app.chrome.useChrome();
    seen.push({themeId, bg: tokens.bg});
    return null;
  }
  app.renderer.act(() => {
    app.renderer.create(app.React.createElement(Probe));
  });
  const send = (themes: unknown) => app.renderer.act(() => app.extension.receiveExtensionThemes(themes));
  return {...app, seen, send};
}

beforeEach(() => {
  Object.keys(mockStorage).forEach(key => delete mockStorage[key]);
  Object.keys(mockConfig).forEach(key => delete mockConfig[key]);
});

test('an extension theme is listed and in the settings after it arrives, and gone after it goes', () => {
  const app = start();
  app.send([theme('night', '#101020'), theme('Dark+', '#ff0000')]);
  const setting = () => app.settings.cachedSettingsModel().settings.find(s => s.key === 'workbench.colorTheme')!;
  expect(setting().enum).toEqual([...app.settings.OFFERED_THEMES, 'night']);
  expect(setting().enumItemLabels!.slice(-1)).toEqual(['night label']);
  app.select.selectTheme();
  const prompt = app.prompts.useExtensionPrompts.getState().prompt as any;
  expect(prompt.items.map((item: any) => item.label)).toEqual([...app.settings.OFFERED_THEMES, 'night label']);
  prompt.send({event: 'selection', handles: [app.settings.OFFERED_THEMES.length]});
  expect(mockUpdate).toHaveBeenLastCalledWith('workbench.colorTheme', 'night', 'user');
  // A built-in id stays built in.
  expect(app.themes.themeOf('Dark+').colors['editor.background']).not.toBe('#ff0000');

  app.send([]);
  expect(setting().enum).toEqual(app.settings.OFFERED_THEMES);
  expect(setting().enumItemLabels).toBeUndefined();
});

test('the chosen theme applies on arrival, updates in place, and is there from the first frame of the next start', () => {
  mockConfig['workbench.colorTheme'] = 'night';
  const first = start();
  expect(first.seen.at(-1)!.themeId).toBe('Dark 2026');
  first.send([theme('night', '#101020'), theme('other', '#000000')]);
  expect(first.seen.at(-1)).toEqual({themeId: 'night', bg: '#101020'});
  const renders = first.seen.length;
  first.send([theme('night', '#101020'), theme('other', '#000000')]);
  expect(first.seen).toHaveLength(renders);
  first.send([theme('night', '#222222'), theme('other', '#000000')]);
  expect(first.seen.at(-1)).toEqual({themeId: 'night', bg: '#222222'});

  const next = start();
  expect(next.seen[0]).toEqual({themeId: 'night', bg: '#222222'});
  expect(next.themes.editorTheme('night').rules).toEqual([{token: 'comment', foreground: '#607080'}]);
  expect(next.themes.extensionThemeList().map(t => t.label)).toEqual(['night label', 'other label']);
  expect(next.themes.extensionTheme('other')).toBeUndefined();

  // Its extension was removed.
  next.send([theme('other', '#000000')]);
  expect(next.seen.at(-1)!.themeId).toBe('Dark 2026');
  expect(start().seen[0].themeId).toBe('Dark 2026');
});

test('a stored value of the wrong shape is ignored', () => {
  mockStorage['themes.extension'] = {list: 'x', chosen: {id: 'night'}};
  mockConfig['workbench.colorTheme'] = 'night';
  expect(start().seen[0].themeId).toBe('Dark 2026');
});
