/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import ReactTestRenderer from 'react-test-renderer';
import {Alert, Image} from 'react-native';
import {ExtensionsView, confirmCode} from '../ExtensionsView';
import {Markdown, UNVERIFIED_LINE} from '../ExtensionDetail';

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
jest.mock('../../host/marketplace', () => ({
  checkUpdates: jest.fn(async () => ({'esbenp.prettier-vscode': '12.4.0'})),
  getMarketplaceDetail: jest.fn(),
  installFromMarketplace: jest.fn(),
  marketplaceConsent: jest.fn(() => 'allow'),
  registryUrl: jest.fn(() => 'https://open-vsx.org'),
  searchMarketplace: jest.fn(async () => []),
  setMarketplaceConsent: jest.fn(async () => {}),
  subscribeConsent: jest.fn(() => () => {}),
}));
const ext = jest.requireMock('../../host/extensions');
const mkt = jest.requireMock('../../host/marketplace');

const DETAIL = {
  id: 'esbenp.prettier-vscode',
  name: 'Prettier - Code formatter',
  publisher: 'Prettier',
  version: '12.4.0',
  description: '',
  downloads: 9550888,
  verified: true,
  license: 'MIT',
  versions: ['12.4.0', '12.3.0'],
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
  expect(mkt.installFromMarketplace).toHaveBeenCalledWith('esbenp.prettier-vscode', confirmCode);
  expect(has(tree, {accessibilityLabel: 'Update esbenp.prettier-vscode to 12.4.0'})).toBe(false);
});

test('a failed search shows an error banner and the Installed tab stays usable', async () => {
  mkt.marketplaceConsent.mockReturnValue('allow');
  mkt.searchMarketplace.mockRejectedValueOnce(Object.assign(new Error('offline or unreachable: Network request failed'), {code: 'Network'}));
  const tree = await render();
  await press(tree, 'Marketplace tab');
  await ReactTestRenderer.act(async () => tree.root.findByProps({testID: 'marketplace-search'}).props.onSubmitEditing());
  expect(tree.root.findByProps({testID: 'extensions-banner'}).props.accessibilityLabel).toContain('offline');
  await press(tree, 'Installed tab');
  await press(tree, 'Disable brcode.brcode-snippets');
  expect(ext.setEnablement).toHaveBeenCalledWith('brcode.brcode-snippets', 'disabled');
});

test('the detail shows the verified badge only when verified, else the unverified line', async () => {
  mkt.marketplaceConsent.mockReturnValue('allow');
  mkt.searchMarketplace.mockResolvedValueOnce([DETAIL]);
  mkt.getMarketplaceDetail.mockResolvedValueOnce(DETAIL).mockResolvedValueOnce({...DETAIL, verified: false});
  const tree = await render();
  await press(tree, 'Marketplace tab');
  await ReactTestRenderer.act(async () => tree.root.findByProps({testID: 'marketplace-search'}).props.onSubmitEditing());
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
  expect(alert.mock.calls[0][1]).toBe(`${UNVERIFIED_LINE}\n\nruns code`);
  expect(alert.mock.calls[1][1]).toBe('runs code');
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
