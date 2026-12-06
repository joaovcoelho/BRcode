/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import ReactTestRenderer from 'react-test-renderer';

const mockWindow = {width: 1280, height: 800};
let mockSetting: unknown = 'auto';
const mockListeners = new Set<() => void>();

jest.mock('react-native', () => ({useWindowDimensions: () => mockWindow}));
jest.mock('../../../host/configuration', () => ({
  getConfiguration: () => mockSetting,
  onConfigurationChange: (listener: () => void) => {
    mockListeners.add(listener);
    return () => mockListeners.delete(listener);
  },
}));

import {useLayoutMode, type LayoutMode} from '../policy';

function render() {
  const seen: LayoutMode[] = [];
  function Probe() {
    seen.push(useLayoutMode());
    return null;
  }
  ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<Probe />);
  });
  return seen;
}

test('the hook follows the setting when it changes', () => {
  const seen = render();
  expect(seen[seen.length - 1]).toBe('code');
  mockSetting = 'agent';
  ReactTestRenderer.act(() => {
    mockListeners.forEach(listener => listener());
  });
  expect(seen[seen.length - 1]).toBe('agent');
});
