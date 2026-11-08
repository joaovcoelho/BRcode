/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import ReactTestRenderer from 'react-test-renderer';
import {Alert, Image, StyleSheet, Text, View} from 'react-native';
import {ExtensionsView, confirmCode} from '../ExtensionsView';
import {COMPAT_NOTICE, Markdown, UNVERIFIED_LINE} from '../ExtensionDetail';

jest.mock('../../host/extensions', () => ({
  EXTENSION_CODE_WARNING: 'runs code',
  contributedViews: jest.fn(() => []),
  installExtension: jest.fn(),
  listExtensions: jest.fn(() => [
    {id: 'esbenp.prettier-vscode', version: '12.3.0', name: 'Prettier', enablement: 'enabled', location: ''},
    {id: 'brcode.brcode-snippets', version: '0.0.1', name: 'Snippets', enablement: 'enabled', location: ''},
  ]),
  pickVsix: jest.fn(),
  setEnablement: jest.fn(async () => {}),
  subscribeExtensions: jest.fn(() => () => {}),
  uninstallExtension: jest.fn(),
}));
jest.mock('../../host/app', () => ({openExternal: jest.fn(async () => {})}));
jest.mock('../../host/marketplace', () => ({
  DEFAULT_REGISTRY: 'https://open-vsx.org',
  checkUpdates: jest.fn(async () => ({'esbenp.prettier-vscode': '12.4.0'})),
  getMarketplaceDetail: jest.fn(),
  installFromMarketplace: jest.fn(),
  marketplaceConsent: jest.fn(() => 'allow'),
  registryUrl: jest.fn(() => 'https://open-vsx.org'),
  SORTS: [
    {id: 'relevance', label: 'Relevance'},
    {id: 'downloadCount', label: 'Downloads'},
    {id: 'rating', label: 'Rating'},
    {id: 'timestamp', label: 'Published date'},
  ],
  searchMarketplace: jest.fn(async () => ({rows: [], total: 0})),
  setMarketplaceConsent: jest.fn(async () => {}),
  subscribeConsent: jest.fn(() => () => {}),
}));
const ext = jest.requireMock('../../host/extensions');
const mkt = jest.requireMock('../../host/marketplace');
const app = jest.requireMock('../../host/app');

const DETAIL = {
  id: 'esbenp.prettier-vscode',
  name: 'Prettier - Code formatter',
  publisher: 'Prettier',
  version: '12.4.0',
  description: '',
  downloads: 9550888,
  verified: true,
  license: 'MIT',
  size: 3_500_000,
  readme: '# Prettier\n\nFormats code.',
};

async function render() {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(async () => {
    tree = ReactTestRenderer.create(<ExtensionsView />);
  });
  return tree;
}

async function press(tree: ReactTestRenderer.ReactTestRenderer, label: string) {
  await ReactTestRenderer.act(async () => tree.root.findByProps({accessibilityLabel: label}).props.onPress());
}

const has = (tree: ReactTestRenderer.ReactTestRenderer, props: object) => tree.root.findAllByProps(props).length > 0;

beforeEach(() => jest.clearAllMocks());

test('consent not granted: the Marketplace tab asks once and makes no request', async () => {
  mkt.marketplaceConsent.mockReturnValue('ask');
  const tree = await render();
  await press(tree, 'Marketplace tab');
  expect(has(tree, {testID: 'marketplace-consent'})).toBe(true);
  expect(has(tree, {testID: 'marketplace-search'})).toBe(false);
  await press(tree, 'Stay offline');
  expect(mkt.setMarketplaceConsent).toHaveBeenCalledWith('deny');
  expect(has(tree, {accessibilityLabel: 'Marketplace tab'})).toBe(false);
  expect(has(tree, {testID: 'install-vsix'})).toBe(true);
  for (const fn of [mkt.checkUpdates, mkt.searchMarketplace, mkt.getMarketplaceDetail, mkt.installFromMarketplace]) {
    expect(fn).not.toHaveBeenCalled();
  }
});

test('declined earlier: Installed only, no update check, and Allow online search brings the tab back', async () => {
  mkt.marketplaceConsent.mockReturnValue('deny');
  const tree = await render();
  expect(has(tree, {accessibilityLabel: 'Marketplace tab'})).toBe(false);
  expect(mkt.checkUpdates).not.toHaveBeenCalled();
  await press(tree, 'Allow online search');
  expect(mkt.setMarketplaceConsent).toHaveBeenCalledWith('allow');
  expect(has(tree, {accessibilityLabel: 'Marketplace tab'})).toBe(true);
  expect(has(tree, {testID: 'marketplace-search'})).toBe(true);
  expect(has(tree, {accessibilityLabel: 'Allow online search'})).toBe(false);
});

test('a consent change from the palette applies to the open view at once', async () => {
  mkt.marketplaceConsent.mockReturnValue('allow');
  const tree = await render();
  const changed = mkt.subscribeConsent.mock.calls[0][0] as () => void;
  await press(tree, 'Marketplace tab');
  mkt.marketplaceConsent.mockReturnValue('deny');
  await ReactTestRenderer.act(async () => changed());
  expect(has(tree, {accessibilityLabel: 'Marketplace tab'})).toBe(false);
  expect(has(tree, {testID: 'marketplace-consent'})).toBe(false);
  expect(has(tree, {testID: 'install-vsix'})).toBe(true);
  mkt.marketplaceConsent.mockReturnValue('allow');
  await ReactTestRenderer.act(async () => changed());
  expect(has(tree, {accessibilityLabel: 'Marketplace tab'})).toBe(true);
});

test('opening the view checks updates: a newer version shows Update, the same version nothing', async () => {
  mkt.marketplaceConsent.mockReturnValue('allow');
  const tree = await render();
  expect(mkt.checkUpdates).toHaveBeenCalledTimes(1);
  expect(has(tree, {accessibilityLabel: 'Update esbenp.prettier-vscode to 12.4.0'})).toBe(true);
  expect(tree.root.findAll(n => typeof n.props.accessibilityLabel === 'string' && n.props.accessibilityLabel.startsWith('Update brcode.')).length).toBe(0);
  mkt.installFromMarketplace.mockResolvedValueOnce({name: 'Prettier', version: '12.4.0'});
  await press(tree, 'Update esbenp.prettier-vscode to 12.4.0');
  expect(mkt.installFromMarketplace).toHaveBeenCalledWith('esbenp.prettier-vscode', confirmCode, expect.any(Function));
  expect(has(tree, {accessibilityLabel: 'Update esbenp.prettier-vscode to 12.4.0'})).toBe(false);
});

test('a failed load shows an error banner and the Installed tab stays usable', async () => {
  mkt.marketplaceConsent.mockReturnValue('allow');
  mkt.searchMarketplace.mockRejectedValueOnce(Object.assign(new Error('offline or unreachable: Network request failed'), {code: 'Network'}));
  const tree = await render();
  await press(tree, 'Marketplace tab');
  expect(tree.root.findByProps({testID: 'extensions-banner'}).props.accessibilityLabel).toContain('offline');
  await press(tree, 'Installed tab');
  await press(tree, 'Disable brcode.brcode-snippets');
  expect(ext.setEnablement).toHaveBeenCalledWith('brcode.brcode-snippets', 'disabled');
});

test('the detail shows the verified badge only when verified, else the unverified line', async () => {
  mkt.marketplaceConsent.mockReturnValue('allow');
  mkt.searchMarketplace.mockResolvedValueOnce({rows: [DETAIL], total: 1});
  mkt.getMarketplaceDetail.mockResolvedValueOnce(DETAIL).mockResolvedValueOnce({...DETAIL, verified: false});
  const tree = await render();
  await press(tree, 'Marketplace tab');
  expect(has(tree, {testID: 'verified-badge'})).toBe(true);
  await press(tree, 'Open esbenp.prettier-vscode');
  expect(has(tree, {testID: 'verified-badge'})).toBe(true);
  expect(has(tree, {testID: 'unverified-warning'})).toBe(false);
  expect(has(tree, {testID: 'extension-readme'})).toBe(true);
  expect(has(tree, {accessibilityLabel: 'Update esbenp.prettier-vscode'})).toBe(true);
  await press(tree, 'Back to results');
  await press(tree, 'Open esbenp.prettier-vscode');
  expect(has(tree, {testID: 'verified-badge'})).toBe(false);
  expect(has(tree, {testID: 'unverified-warning'})).toBe(true);
});

test('the code warning carries the unverified line only for an unverified publisher', () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const dto = {id: 'a.b', version: '1.0.0', name: 'B', enablement: 'enabled' as const, location: '', hasCode: true};
  confirmCode(dto, false).catch(() => {});
  confirmCode(dto).catch(() => {});
  expect(alert.mock.calls[0][1]).toBe(`${UNVERIFIED_LINE}\n\nruns code\n\n${COMPAT_NOTICE}`);
  expect(alert.mock.calls[1][1]).toBe(`runs code\n\n${COMPAT_NOTICE}`);
  alert.mockRestore();
});

test('README images stay off until tapped', async () => {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(async () => {
    tree = ReactTestRenderer.create(
      <Markdown text={'# T\n\n![logo](https://x.test/a.png) and <img alt="badge" src="https://x.test/b.svg">\n\n- item'} />,
    );
  });
  expect(tree.root.findAllByType(Image)).toHaveLength(0);
  expect(has(tree, {accessibilityLabel: 'Load image badge'})).toBe(true);
  await press(tree, 'Load image logo');
  expect(tree.root.findAllByType(Image).map(i => i.props.source.uri)).toEqual(['https://x.test/a.png']);
});

const row = (i: number) => ({...DETAIL, id: `p.e${i}`, name: `E${i}`, rating: 4.5, reviews: 8});
const page = (from: number) => ({rows: Array.from({length: 20}, (_, i) => row(from + i)), total: 19828});
const text = (tree: ReactTestRenderer.ReactTestRenderer, testID: string) =>
  ([] as unknown[]).concat(tree.root.findAllByProps({testID})[0].props.children).join('');

test('the Marketplace opens on the browse list with the count; sort, order and scroll reload or page', async () => {
  mkt.marketplaceConsent.mockReturnValue('allow');
  mkt.searchMarketplace.mockImplementation(async (_q: string, opts: {offset: number}) => page(opts.offset));
  const tree = await render();
  await press(tree, 'Marketplace tab');
  expect(mkt.searchMarketplace).toHaveBeenLastCalledWith('', {offset: 0, sortBy: 'relevance', sortOrder: 'desc'});
  expect(text(tree, 'marketplace-count')).toBe('All extensions: 19,828 extensions found');
  expect(has(tree, {accessibilityLabel: 'Open p.e0'})).toBe(true);
  expect(JSON.stringify(tree.toJSON())).toContain('rated 4.5 (8)');

  // Compact sort line: the label opens an anchored menu with a check on the active option.
  await press(tree, 'Sort by Relevance');
  expect(has(tree, {testID: 'sort-menu'})).toBe(true);
  expect(tree.root.findAllByProps({accessibilityLabel: 'Sort option Relevance'})[0].props.accessibilityState).toEqual({selected: true});
  expect(tree.root.findAllByProps({accessibilityLabel: 'Sort option Rating'})[0].props.accessibilityState).toEqual({selected: false});
  await press(tree, 'Close popup');
  expect(has(tree, {testID: 'sort-menu'})).toBe(false);
  await press(tree, 'Sort by Relevance');
  await press(tree, 'Sort option Downloads');
  expect(has(tree, {testID: 'sort-menu'})).toBe(false);
  expect(mkt.searchMarketplace).toHaveBeenLastCalledWith('', {offset: 0, sortBy: 'downloadCount', sortOrder: 'desc'});
  expect(has(tree, {accessibilityLabel: 'Sort by Downloads'})).toBe(true);
  await press(tree, 'Sort order descending');
  expect(mkt.searchMarketplace).toHaveBeenLastCalledWith('', {offset: 0, sortBy: 'downloadCount', sortOrder: 'asc'});

  const scroll = tree.root.findByProps({testID: 'activity-extensions'}).props.onScroll;
  await ReactTestRenderer.act(async () =>
    scroll({nativeEvent: {contentOffset: {y: 1700}, layoutMeasurement: {height: 800}, contentSize: {height: 2600}}}),
  );
  expect(mkt.searchMarketplace).toHaveBeenLastCalledWith('', {offset: 20, sortBy: 'downloadCount', sortOrder: 'asc'});
  expect(has(tree, {accessibilityLabel: 'Open p.e0'})).toBe(true);
  expect(has(tree, {accessibilityLabel: 'Open p.e39'})).toBe(true);
  // The end of a fling (no further onScroll) still loads the next page.
  const momentumEnd = tree.root.findByProps({testID: 'activity-extensions'}).props.onMomentumScrollEnd;
  await ReactTestRenderer.act(async () =>
    momentumEnd({nativeEvent: {contentOffset: {y: 4000}, layoutMeasurement: {height: 800}, contentSize: {height: 4800}}}),
  );
  expect(mkt.searchMarketplace).toHaveBeenLastCalledWith('', {offset: 40, sortBy: 'downloadCount', sortOrder: 'asc'});
  // Submit uses the submitted text even when onChangeText has not caught up.
  await ReactTestRenderer.act(async () =>
    tree.root.findByProps({testID: 'marketplace-search'}).props.onSubmitEditing({nativeEvent: {text: ' prettier '}}),
  );
  expect(mkt.searchMarketplace).toHaveBeenLastCalledWith('prettier', {offset: 0, sortBy: 'downloadCount', sortOrder: 'asc'});
  expect(text(tree, 'marketplace-count')).toBe('"prettier": 19,828 extensions found');
  mkt.searchMarketplace.mockReset();
});

test('the Marketplace shows the Open VSX title, its (i) card with the link, and the compatibility notice', async () => {
  mkt.marketplaceConsent.mockReturnValue('allow');
  const tree = await render();
  await press(tree, 'Marketplace tab');
  expect(JSON.stringify(tree.toJSON())).toContain('"Open VSX"');
  expect(text(tree, 'compat-notice')).toBe(COMPAT_NOTICE);
  expect(has(tree, {testID: 'openvsx-info'})).toBe(false);
  await press(tree, 'About Open VSX');
  expect(JSON.stringify(tree.toJSON())).toContain('vendor-neutral open-source alternative');
  expect(has(tree, {testID: 'openvsx-info'})).toBe(true);
  await press(tree, 'Open open-vsx.org in the browser');
  expect(app.openExternal).toHaveBeenCalledWith('https://open-vsx.org');
  // A tap outside (or on the icon, under the layer) closes the balloon.
  await press(tree, 'Close popup');
  expect(has(tree, {testID: 'openvsx-info'})).toBe(false);
});

test('a search submitted while the browse load is pending wins; the stale browse page is dropped', async () => {
  mkt.marketplaceConsent.mockReturnValue('allow');
  let finishBrowse!: (p: unknown) => void;
  mkt.searchMarketplace
    .mockImplementationOnce(() => new Promise(resolve => (finishBrowse = resolve)))
    .mockResolvedValueOnce({rows: [DETAIL], total: 3});
  const tree = await render();
  await press(tree, 'Marketplace tab');
  await ReactTestRenderer.act(async () =>
    tree.root.findByProps({testID: 'marketplace-search'}).props.onSubmitEditing({nativeEvent: {text: 'prettier'}}),
  );
  expect(mkt.searchMarketplace).toHaveBeenLastCalledWith('prettier', {offset: 0, sortBy: 'relevance', sortOrder: 'desc'});
  await ReactTestRenderer.act(async () => finishBrowse(page(0)));
  expect(text(tree, 'marketplace-count')).toBe('"prettier": 3 extensions found');
  expect(has(tree, {accessibilityLabel: 'Open esbenp.prettier-vscode'})).toBe(true);
  expect(has(tree, {accessibilityLabel: 'Open p.e0'})).toBe(false);
  expect(has(tree, {testID: 'extensions-banner'})).toBe(false);
});

test('a double tap on Update runs one download and one code warning; the button is disabled meanwhile', async () => {
  mkt.marketplaceConsent.mockReturnValue('allow');
  mkt.searchMarketplace.mockResolvedValueOnce({rows: [DETAIL], total: 1});
  mkt.getMarketplaceDetail.mockResolvedValueOnce(DETAIL);
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  mkt.installFromMarketplace.mockImplementation(async (_id: string, confirm: (e: object, v: boolean) => Promise<boolean>) => {
    await confirm({id: DETAIL.id, name: 'Prettier', version: '12.4.0', hasCode: true}, true);
    return {name: 'Prettier', version: '12.4.0'};
  });
  const tree = await render();
  await press(tree, 'Marketplace tab');
  await press(tree, 'Open esbenp.prettier-vscode');
  const action = () => tree.root.findByProps({testID: 'extension-detail-action'});
  expect(action().props.disabled).toBe(false);
  // The size (HEAD of the VSIX) shows before the download starts.
  expect(has(tree, {children: 'Update (3.3 MB)'})).toBe(true);
  // Not awaited: the first install waits on the code warning.
  const tap = () => ReactTestRenderer.act(async () => {
    action().props.onPress();
  });
  await tap();
  expect(action().props.disabled).toBe(true);
  await tap();
  expect(mkt.installFromMarketplace).toHaveBeenCalledTimes(1);
  expect(alert).toHaveBeenCalledTimes(1);
  const buttons = alert.mock.calls[0][2] as Array<{text: string; onPress: () => void}>;
  await ReactTestRenderer.act(async () => buttons.find(b => b.text === 'Install')!.onPress());
  expect(action().props.disabled).toBe(false);
  expect(tree.root.findByProps({testID: 'extensions-banner'}).props.accessibilityLabel).toBe('Installed Prettier 12.4.0');
  mkt.installFromMarketplace.mockReset();
  alert.mockRestore();
});

describe('Markdown (VS Code marked parser)', () => {
  const MD = [
    'Setext Title',
    '============',
    '',
    '## Atx Title',
    '',
    '*a* and **b** and `c` and ~~d~~',
    '',
    '> q',
    '',
    '3. x',
    '4. y',
    '',
    '- top',
    '  - nested',
    '',
    '```js',
    'let z = 1;',
    '```',
    '',
    '[bad](javascript:alert(1)) [good](https://x.test)',
    '',
    '<script>alert(1)</script>',
    '',
    '| h1 | h2 |',
    '|----|----|',
    '| c1 | c2 |',
    '',
    '---',
  ].join('\n');

  const textOf = (n: ReactTestRenderer.ReactTestInstance): string =>
    n.children.map(c => (typeof c === 'string' ? c : textOf(c))).join('');

  const renderMd = () => {
    let tree!: ReactTestRenderer.ReactTestRenderer;
    ReactTestRenderer.act(() => {
      tree = ReactTestRenderer.create(<Markdown text={MD} />);
    });
    return tree;
  };
  const styleOf = (tree: ReactTestRenderer.ReactTestRenderer, label: string) =>
    StyleSheet.flatten(tree.root.findAll(n => n.type === Text && textOf(n) === label)[0].props.style);

  test('headings, emphasis, quote, lists, code', () => {
    const tree = renderMd();
    expect(styleOf(tree, 'Setext Title').fontSize).toBe(22);
    expect(styleOf(tree, 'Atx Title').fontSize).toBe(20);
    expect(styleOf(tree, 'a').fontStyle).toBe('italic');
    expect(styleOf(tree, 'b').fontWeight).toBe('bold');
    expect(styleOf(tree, 'c').fontFamily).toBe('monospace');
    expect(styleOf(tree, 'let z = 1;').fontFamily).toBe('monospace');
    expect(StyleSheet.flatten(tree.root.findAll(n => n.type === View && StyleSheet.flatten(n.props.style)?.borderLeftWidth === 3)[0].props.style)).toBeTruthy();
    const json = JSON.stringify(tree.toJSON());
    expect(json).toContain('"3."');
    expect(json).toContain('"4."');
    expect(json).toContain('nested');
    expect(json).toContain('c2');
  });

  test('only http, https and mailto links open; raw html stays text', () => {
    const tree = renderMd();
    const links = tree.root.findAll(n => n.type === Text && typeof n.props.onPress === 'function');
    expect(links.map(l => textOf(l))).toEqual(['good']);
    expect(JSON.stringify(tree.toJSON())).toContain('<script>alert(1)</script>');
    expect(tree.root.findAllByType(Image)).toHaveLength(0);
  });
});
