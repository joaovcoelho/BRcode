/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import ReactTestRenderer from 'react-test-renderer';

let mockMode: unknown = 'afterDelay';
let mockThrow = false;
let mockAppListener: ((state: string) => void) | null = null;

jest.mock('react-native', () => ({
  AppState: {
    addEventListener: (_event: string, listener: (state: string) => void) => {
      mockAppListener = listener;
      return {remove: () => (mockAppListener = null)};
    },
  },
}));
jest.mock('../../host/configuration', () => ({
  getConfiguration: () => {
    if (mockThrow) {
      throw new Error('no services');
    }
    return mockMode;
  },
}));

import {
  AUTOSAVE_DELAY_MS,
  autoSaveMode,
  shouldAutoSave,
  useAutoSave,
  type AutoSaveState,
} from '../shell/useAutoSave';

const ready: AutoSaveState = {dirty: true, stale: false, untitled: false, saving: false};

beforeEach(() => {
  jest.useFakeTimers();
  mockMode = 'afterDelay';
  mockThrow = false;
});
afterEach(() => jest.useRealTimers());

function mount(state: AutoSaveState | null) {
  const save = jest.fn();
  const current = {state};
  let api!: ReturnType<typeof useAutoSave>;
  function Probe() {
    api = useAutoSave({getState: () => current.state, save});
    return null;
  }
  let renderer!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    renderer = ReactTestRenderer.create(<Probe />);
  });
  return {save, current, api: () => api, unmount: () => ReactTestRenderer.act(() => renderer.unmount())};
}

describe('shouldAutoSave decision table', () => {
  test.each([
    ['saves a dirty, fresh, named buffer', ready, true],
    ['skips a clean buffer', {...ready, dirty: false}, false],
    ['skips a stale buffer', {...ready, stale: true}, false],
    ['skips an untitled buffer', {...ready, untitled: true}, false],
    ['skips while a save is in flight', {...ready, saving: true}, false],
  ])('%s', (_name, state, expected) => {
    expect(shouldAutoSave(state)).toBe(expected);
  });
});

describe('autoSaveMode', () => {
  test('defaults to afterDelay and accepts the three values', () => {
    mockMode = undefined;
    expect(autoSaveMode()).toBe('afterDelay');
    mockMode = 'bogus';
    expect(autoSaveMode()).toBe('afterDelay');
    mockThrow = true;
    expect(autoSaveMode()).toBe('afterDelay');
    mockThrow = false;
    for (const mode of ['off', 'afterDelay', 'onFocusChange']) {
      mockMode = mode;
      expect(autoSaveMode()).toBe(mode);
    }
  });
});

describe('useAutoSave', () => {
  test('saves once, a second after the last edit', () => {
    const h = mount(ready);
    h.api().touch();
    jest.advanceTimersByTime(AUTOSAVE_DELAY_MS - 1);
    h.api().touch();
    jest.advanceTimersByTime(AUTOSAVE_DELAY_MS - 1);
    expect(h.save).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(h.save).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(AUTOSAVE_DELAY_MS * 3);
    expect(h.save).toHaveBeenCalledTimes(1);
  });

  test('skips every case that would need a dialog or toast', () => {
    for (const state of [
      {...ready, dirty: false},
      {...ready, stale: true},
      {...ready, untitled: true},
      null,
    ]) {
      const h = mount(state);
      h.api().touch();
      jest.advanceTimersByTime(AUTOSAVE_DELAY_MS);
      expect(h.save).not.toHaveBeenCalled();
    }
  });

  test('waits for a save in flight, then saves what was typed meanwhile', () => {
    const h = mount({...ready, saving: true});
    h.api().touch();
    jest.advanceTimersByTime(AUTOSAVE_DELAY_MS);
    expect(h.save).not.toHaveBeenCalled();
    h.current.state = ready;
    jest.advanceTimersByTime(AUTOSAVE_DELAY_MS);
    expect(h.save).toHaveBeenCalledTimes(1);
  });

  test('off never saves', () => {
    mockMode = 'off';
    const h = mount(ready);
    h.api().touch();
    jest.advanceTimersByTime(AUTOSAVE_DELAY_MS * 2);
    h.api().flush();
    expect(h.save).not.toHaveBeenCalled();
  });

  test('onFocusChange saves on flush, not on a timer', () => {
    mockMode = 'onFocusChange';
    const h = mount(ready);
    h.api().touch();
    jest.advanceTimersByTime(AUTOSAVE_DELAY_MS * 5);
    expect(h.save).not.toHaveBeenCalled();
    h.api().flush();
    expect(h.save).toHaveBeenCalledTimes(1);
  });

  test('flush saves a pending buffer at once and cancels the timer', () => {
    const h = mount(ready);
    h.api().touch();
    h.api().flush();
    expect(h.save).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(AUTOSAVE_DELAY_MS * 2);
    expect(h.save).toHaveBeenCalledTimes(1);
  });

  test('flush with no pending edit saves nothing', () => {
    const h = mount(ready);
    h.api().flush();
    expect(h.save).not.toHaveBeenCalled();
  });

  test('app background flushes a pending save; foreground does not', () => {
    const h = mount(ready);
    h.api().touch();
    ReactTestRenderer.act(() => mockAppListener?.('active'));
    expect(h.save).not.toHaveBeenCalled();
    ReactTestRenderer.act(() => mockAppListener?.('background'));
    expect(h.save).toHaveBeenCalledTimes(1);
  });

  test('unmount drops the timer and the AppState listener', () => {
    const h = mount(ready);
    h.api().touch();
    h.unmount();
    jest.advanceTimersByTime(AUTOSAVE_DELAY_MS * 2);
    expect(h.save).not.toHaveBeenCalled();
    expect(mockAppListener).toBeNull();
  });
});
