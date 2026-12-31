/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {ActivityIndicator, StyleSheet, Text, View} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import {isPdfPreview, PdfPreview} from '../PdfPreview';

const mockStatus = new Set<(s: {state: string}) => void>();
let mockState = 'ready';
jest.mock('../../host/extHost', () => ({
  getExtHostStatus: () => ({state: mockState}),
  onExtHostStatus: (fn: (s: {state: string}) => void) => {
    mockStatus.add(fn);
    return () => mockStatus.delete(fn);
  },
}));
jest.mock('../../host/extensions', () => ({customEditorPatterns: () => ['*.secret.pdf']}));
const mockOpen = jest.fn();
const mockClose = jest.fn();
const mockReport = jest.fn();
jest.mock('../../host/extWebviews', () => ({
  openCustomEditor: (...a: unknown[]) => mockOpen(...a),
  closeCustomEditor: (h: string) => mockClose(h),
  reportCustomEditorState: (...a: unknown[]) => mockReport(...a),
}));
jest.mock('../ExtWebView', () => {
  const {View: Box} = jest.requireActual('react-native');
  return {ExtHostWebView: ({handle, stateKey}: {handle: string; stateKey: string}) => <Box testID={`page ${handle} ${stateKey}`} />};
});
let mockStat: {size: number; mtime: number} | null = {size: 100, mtime: 1};
jest.mock('../ImagePreview', () => ({NO_COPY: 'no copy', useFileStat: () => ({abs: '/data/ws/doc.pdf', stat: mockStat})}));

const act = ReactTestRenderer.act;
const TAB = {uri: 'saf:/ws/doc.pdf', name: 'doc.pdf'};

async function render(focused = true) {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = ReactTestRenderer.create(<PdfPreview tab={TAB} group={0} focused={focused} />);
  });
  const message = () => tree.root.findAllByType(Text).map(t => t.props.children).join('');
  const pages = () => tree.root.findAllByType(View).map(v => v.props.testID).filter(id => String(id).startsWith('page '));
  return {tree, message, pages};
}

beforeEach(() => {
  jest.clearAllMocks();
  mockStat = {size: 100, mtime: 1};
  mockState = 'ready';
  mockOpen.mockResolvedValue('custom-1');
});

test('the built-in preview takes a PDF that no installed extension claims', () => {
  expect(['a.pdf', 'TDD - BRcode.PDF'].every(isPdfPreview)).toBe(true);
  expect(['a.pdf.txt', 'a.png', 'my.secret.pdf'].some(isPdfPreview)).toBe(false);
});

test('opens VS Code\'s editor for the app\'s copy, tells it about the focus, and closes it with the tab', async () => {
  const {tree, pages} = await render();
  expect(mockOpen).toHaveBeenCalledWith('vscode.pdfPreview', '/data/ws/doc.pdf', 'doc.pdf');
  expect(pages()).toEqual(['page custom-1 0 saf:/ws/doc.pdf']);
  expect(mockReport).toHaveBeenLastCalledWith('custom-1', true);
  await act(async () => tree.update(<PdfPreview tab={TAB} group={0} focused={false} />));
  expect(mockReport).toHaveBeenLastCalledWith('custom-1', false);
  act(() => tree.unmount());
  expect(mockClose).toHaveBeenCalledWith('custom-1');
});

test('a file over 50 MB, and one with no copy, say why and open no editor', async () => {
  mockStat = {size: 60 * 1024 * 1024, mtime: 1};
  expect((await render()).message()).toBe('The PDF is too large to preview (limit 50 MB).');
  mockStat = null;
  expect((await render()).message()).toBe('no copy');
  expect(mockOpen).not.toHaveBeenCalled();
});

test('a tab restored before the extension host is ready opens when it is', async () => {
  mockState = 'starting';
  mockOpen.mockRejectedValueOnce(new Error('not ready'));
  const {pages, message} = await render();
  expect(pages()).toEqual([]);
  expect(message()).toBe('');
  await act(async () => mockStatus.forEach(fn => fn({state: 'ready'})));
  expect(pages()).toHaveLength(1);
});

test('while the editor opens there is a progress mark, not a message', async () => {
  mockOpen.mockReturnValue(new Promise(() => {}));
  const {tree, message} = await render();
  expect(tree.root.findByType(ActivityIndicator).props.accessibilityLabel).toBe('Opening doc.pdf');
  expect(message()).toBe('');
});

test.each([
  ['crashed', 'The PDF preview needs the extension host, and it is not running.'],
  ['ready', 'The PDF preview did not start.'],
])('with the host %s, a failed open says what happened and can be tried again', async (state, text) => {
  mockState = state;
  mockOpen.mockRejectedValueOnce(new Error('no answer'));
  const {tree, message, pages} = await render();
  expect(message()).toBe(`${text}Try again`);
  const button = tree.root.findAll(n => n.props.accessibilityLabel === 'Try again' && n.props.onPress)[0];
  expect(StyleSheet.flatten(button.props.style).minHeight).toBe(48);
  await act(async () => button.props.onPress());
  expect(pages()).toHaveLength(1);
});

test('a host that stops while the editor opens says so', async () => {
  mockState = 'starting';
  mockOpen.mockReturnValue(new Promise(() => {}));
  const {message} = await render();
  await act(async () => mockStatus.forEach(fn => fn({state: 'crashed'})));
  expect(message()).toContain('it is not running.');
});
