/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

const mockValues: {[key: string]: unknown} = {};
const mockReads: string[] = [];
const mockListeners = new Set<() => void>();
jest.mock('../../host/configuration', () => ({
  getConfiguration: (key: string) => {
    mockReads.push(key);
    return mockValues[key];
  },
  onConfigurationChange: (listener: () => void) => {
    mockListeners.add(listener);
    return () => mockListeners.delete(listener);
  },
}));

import ReactTestRenderer from 'react-test-renderer';
import {chromeTokens} from '../../host/themes';
import {refreshChrome, useChrome, useStyles, useThemeTokens, zoomFactor, type Chrome} from '../shell/useChrome';

const DARK_TOKENS = chromeTokens('Dark 2026');
const LIGHT_TOKENS = chromeTokens('Light 2026');

let latest!: Chrome;
let renders = 0;
function Probe() {
  latest = useChrome();
  renders += 1;
  return null;
}

const trees: ReactTestRenderer.ReactTestRenderer[] = [];
function render(el: React.ReactElement = <Probe />) {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(el);
  });
  trees.push(tree);
  return tree;
}

const fireConfigChange = () => ReactTestRenderer.act(() => mockListeners.forEach(listener => listener()));

beforeEach(() => {
  Object.keys(mockValues).forEach(key => delete mockValues[key]);
  ReactTestRenderer.act(() => refreshChrome());
  mockReads.length = 0;
  renders = 0;
});

afterEach(() => ReactTestRenderer.act(() => trees.splice(0).forEach(tree => tree.unmount())));

test.each([
  [0, 1],
  [1, 1.2],
  [2, 1.44],
  [-1, 1 / 1.2],
  [5, 1.2 ** 5],
  [-3, 1.2 ** -3],
])('zoomFactor(%d) is 1.2 ** level', (level, expected) => {
  expect(zoomFactor(level)).toBeCloseTo(expected, 10);
});

test('zoomFactor clamps to levels -3..+5 and ignores a non-number', () => {
  expect(zoomFactor(9)).toBe(zoomFactor(5));
  expect(zoomFactor(-9)).toBe(zoomFactor(-3));
  expect(zoomFactor(Number.NaN)).toBe(1);
});

test('useChrome scales sizes by window.zoomLevel and re-renders when it changes', () => {
  mockValues['window.zoomLevel'] = 0;
  fireConfigChange();
  render();
  expect(latest.z(16)).toBe(16);

  mockValues['window.zoomLevel'] = 2;
  fireConfigChange();
  expect(latest.z(16)).toBe(23);

  mockValues['window.zoomLevel'] = -1;
  fireConfigChange();
  expect(latest.z(16)).toBe(13);
});

test('a touch target grows with zoom and never shrinks below 44', () => {
  mockValues['window.zoomLevel'] = -3;
  fireConfigChange();
  render();
  expect(latest.tap).toBe(44);
  mockValues['window.zoomLevel'] = 2;
  fireConfigChange();
  expect(latest.tap).toBe(63);
});

test('the bar size helper stops growing at zoom level +2 and follows z below it', () => {
  mockValues['window.zoomLevel'] = -1;
  fireConfigChange();
  render();
  expect(latest.zb(16)).toBe(latest.z(16));
  mockValues['window.zoomLevel'] = 2;
  fireConfigChange();
  expect(latest.zb(16)).toBe(23);
  mockValues['window.zoomLevel'] = 5;
  fireConfigChange();
  expect(latest.zb(16)).toBe(23);
  expect(latest.z(16)).toBe(40);
});

test('a light theme and auto detect with a light OS scheme resolve to the light tokens', () => {
  mockValues['window.autoDetectColorScheme'] = false;
  mockValues['workbench.colorTheme'] = 'Light 2026';
  fireConfigChange();
  render();
  expect(latest.tokens).toBe(LIGHT_TOKENS);

  mockValues['workbench.colorTheme'] = 'Dark 2026';
  fireConfigChange();
  expect(latest.tokens).toBe(DARK_TOKENS);
});

test('the terminal font is the user value, clamped, and 13 when the user set none', () => {
  render();
  expect(latest.terminalFontSize).toBe(13);
  mockValues['terminal.integrated.fontSize'] = 20;
  fireConfigChange();
  expect(latest.terminalFontSize).toBe(20);
  mockValues['terminal.integrated.fontSize'] = 2;
  fireConfigChange();
  expect(latest.terminalFontSize).toBe(6);
});

test('the editor font is editor.fontSize, clamped, 14 when unset; a change re-renders the subscribers', () => {
  render();
  expect(latest.editorFontSize).toBe(14);
  mockValues['editor.fontSize'] = 18;
  fireConfigChange();
  expect(latest.editorFontSize).toBe(18);
  mockValues['editor.fontSize'] = 90;
  fireConfigChange();
  expect(latest.editorFontSize).toBe(40);
});

test('many renders read no configuration; a change reads it once and re-renders once', () => {
  const tree = render(
    <>
      <Probe />
      <Styled />
    </>,
  );
  const afterMount = mockReads.length;
  for (let i = 0; i < 20; i += 1) {
    ReactTestRenderer.act(() =>
      tree.update(
        <>
          <Probe />
          <Styled />
        </>,
      ),
    );
  }
  expect(mockReads.length).toBe(afterMount);

  const before = latest;
  const rendersBefore = renders;
  fireConfigChange();
  expect(mockReads.length).toBe(afterMount + 5);
  expect(latest).toBe(before);
  expect(renders).toBe(rendersBefore);

  mockValues['window.zoomLevel'] = 1;
  const readsBeforeZoom = mockReads.length;
  fireConfigChange();
  expect(mockReads.length).toBe(readsBeforeZoom + 5);
  expect(latest).not.toBe(before);
  expect(renders).toBe(rendersBefore + 1);
});

test('useStyles and useThemeTokens follow the same snapshot', () => {
  let seen!: {pad: number};
  let tokens!: typeof DARK_TOKENS;
  function Both() {
    seen = useStyles(({z}) => ({pad: z(10)}));
    tokens = useThemeTokens();
    return null;
  }
  render(<Both />);
  expect(seen.pad).toBe(10);
  expect(tokens).toBe(DARK_TOKENS);
  mockValues['window.zoomLevel'] = 2;
  mockValues['window.autoDetectColorScheme'] = false;
  mockValues['workbench.colorTheme'] = 'Light 2026';
  fireConfigChange();
  expect(seen.pad).toBe(14);
  expect(tokens).toBe(LIGHT_TOKENS);
});

function Styled() {
  useStyles(({z}) => ({pad: z(4)}));
  return null;
}
