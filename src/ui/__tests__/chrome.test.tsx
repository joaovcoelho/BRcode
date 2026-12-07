/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

const mockValues: {[key: string]: unknown} = {};
const mockListeners = new Set<() => void>();
jest.mock('../../host/configuration', () => ({
  getConfiguration: (key: string) => mockValues[key],
  onConfigurationChange: (listener: () => void) => {
    mockListeners.add(listener);
    return () => mockListeners.delete(listener);
  },
}));

import ReactTestRenderer from 'react-test-renderer';
import {DARK_TOKENS, LIGHT_TOKENS} from '../../host/themes';
import {useChrome, zoomFactor, type Chrome} from '../shell/useChrome';

let latest!: Chrome;
function Probe() {
  latest = useChrome();
  return null;
}

function render(el: React.ReactElement = <Probe />) {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(el);
  });
  return tree;
}

beforeEach(() => {
  Object.keys(mockValues).forEach(key => delete mockValues[key]);
});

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
  render();
  expect(latest.z(16)).toBe(16);

  mockValues['window.zoomLevel'] = 2;
  ReactTestRenderer.act(() => mockListeners.forEach(listener => listener()));
  expect(latest.z(16)).toBe(23);

  mockValues['window.zoomLevel'] = -1;
  ReactTestRenderer.act(() => mockListeners.forEach(listener => listener()));
  expect(latest.z(16)).toBe(13);
});

test('a touch target grows with zoom and never shrinks below 44', () => {
  mockValues['window.zoomLevel'] = -3;
  render();
  expect(latest.tap).toBe(44);
  mockValues['window.zoomLevel'] = 2;
  render();
  expect(latest.tap).toBe(63);
});

test('a light theme and auto detect with a light OS scheme resolve to the light tokens', () => {
  mockValues['window.autoDetectColorScheme'] = false;
  mockValues['workbench.colorTheme'] = 'Default Light Modern';
  render();
  expect(latest.tokens).toBe(LIGHT_TOKENS);

  mockValues['workbench.colorTheme'] = 'Default Dark Modern';
  render();
  expect(latest.tokens).toBe(DARK_TOKENS);
});
