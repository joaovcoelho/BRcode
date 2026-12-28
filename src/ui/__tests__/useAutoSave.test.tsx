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

import {saveRequest, 
  AUTOSAVE_DELAY_MS,
  autoSaveMode,
  changedOnDisk,
  isInternalPath,
  shouldAutoSave,
  silentReplyMatches,
  useAutoSave,
  type AutoSaveState,
} from '../shell/useAutoSave';

const ready: AutoSaveState = {dirty: true, stale: false, untitled: false, saving: false, internal: false};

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
    ['skips the app own .brcode files', {...ready, internal: true}, false],
  ])('%s', (_name, state, expected) => {
    expect(shouldAutoSave(state)).toBe(expected);
  });
});

describe('silentReplyMatches', () => {
  test('an autosave reply must name the file the request was for', () => {
    expect(silentReplyMatches('content://a', 'content://a')).toBe(true);
    expect(silentReplyMatches('content://a', 'content://b')).toBe(false);
    expect(silentReplyMatches('content://a', null)).toBe(false);
    expect(silentReplyMatches('content://a', undefined)).toBe(false);
    expect(silentReplyMatches(null, undefined)).toBe(false);
    expect(silentReplyMatches(null, null)).toBe(false);
  });
});

describe('isInternalPath', () => {
  test.each([
    ['file:///ws/.brcode/settings.json', true],
    ['content://tree/primary%3Aws%2F.brcode%2Fcache%2Fa.json', true],
    ['file:///ws/src/a.ts', false],
    ['file:///ws/.brcode', false],
    ['file:///ws/.brcode-conflict/a.ts', false],
    ['file:///ws/%E0%A4%A/.brcode/a', true],
  ])('%s', (uri, expected) => {
    expect(isInternalPath(uri)).toBe(expected);
  });
});

describe('changedOnDisk', () => {
  const buffer = {text: 'x', baseSize: 3, baseMtime: 1};
  test('compares the disk stat with the buffer base', async () => {
    const stat = (now: {size: number; mtime: number | null} | null) => jest.fn(async () => now);
    expect(await changedOnDisk('u', buffer, stat({size: 3, mtime: 1}))).toBe(false);
    expect(await changedOnDisk('u', buffer, stat({size: 4, mtime: 1}))).toBe(true);
    expect(await changedOnDisk('u', buffer, stat({size: 3, mtime: 2}))).toBe(true);
    expect(await changedOnDisk('u', buffer, stat(null))).toBe(true);
  });

  test('a buffer with no base record is not judged', async () => {
    const stat = jest.fn(async () => null);
    expect(await changedOnDisk('u', undefined, stat)).toBe(false);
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
      {...ready, internal: true},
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

  test('cancel drops a pending timer and a pending flush', () => {
    const h = mount(ready);
    h.api().touch();
    h.api().cancel();
    jest.advanceTimersByTime(AUTOSAVE_DELAY_MS * 2);
    h.api().flush();
    expect(h.save).not.toHaveBeenCalled();
    h.api().touch();
    jest.advanceTimersByTime(AUTOSAVE_DELAY_MS);
    expect(h.save).toHaveBeenCalledTimes(1);
  });

  test('focus loss flushes an onFocusChange buffer once', () => {
    mockMode = 'onFocusChange';
    const h = mount(ready);
    h.api().touch();
    h.api().flush();
    h.api().flush();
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

describe('saveRequest', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  test('an answer before the next draw is taken, and the next save can start', () => {
    const saving = saveRequest();
    saving.ask();
    expect(saving.running()).toBe(true);
    expect(saving.answer()).toBe(true);
    expect(saving.running()).toBe(false);
  });

  test('a save that never gets its answer does not stop later saves', () => {
    const saving = saveRequest();
    saving.ask();
    jest.advanceTimersByTime(5000);
    expect(saving.running()).toBe(false);
  });

  test('text nobody asked for is not saved', () => {
    expect(saveRequest().answer()).toBe(false);
  });
});
