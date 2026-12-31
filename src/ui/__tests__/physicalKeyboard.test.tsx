/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import React from 'react';
import {AccessibilityInfo, Animated, DeviceEventEmitter, Dimensions, StyleSheet, TextInput as RNTextInput} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';

const keyboard = (name: string) => ({name, external: true, isVirtual: false, letters: true});
const mockNative = {
  showKeyboard: jest.fn(),
  hideKeyboard: jest.fn(),
  inputKeyboards: jest.fn((): object[] => []),
  openDeviceSetting: jest.fn(async () => {}),
};
jest.mock('../../../specs/NativeBRCoreApp', () => ({__esModule: true, default: mockNative}));
let mockSettings: Record<string, unknown> = {};
const mockConfigListeners = new Set<() => void>();
jest.mock('../../host/configuration', () => ({
  // As the app answers: null for a setting nobody set.
  getConfiguration: (key: string) => mockSettings[key] ?? null,
  onConfigurationChange: (listener: () => void) => {
    mockConfigListeners.add(listener);
    return () => mockConfigListeners.delete(listener);
  },
  updateConfiguration: jest.fn(async (key: string, value: unknown) => {
    mockSettings[key] = value;
    mockConfigListeners.forEach(listener => listener());
  }),
}));

import {
  answerKeyboard,
  deviceEntries,
  expectKeyboard,
  getPhysical,
  isKeyboard,
  isSuppressed,
  keyboardHeight,
  lift,
  physicalTap,
  threeTaps,
  watchKeyboards,
  closeCard,
  modalShown,
  pageFlag,
} from '../keyboard/physical';
import {PhysicalKeyboardCard} from '../keyboard/PhysicalKeyboardCard';
import {keyboardKeys, WAVE_MS} from '../keyboard/KeyboardArt';
import * as hints from '../overlays/hint';
import {ask, clearFocus, setFocus, showTapHint, toggle} from '../keyboard/controller';
import {TextInput} from '../TextInput';
import {parseWebMessage, WEBVIEW_FOCUS_JS} from '../monaco/protocol';

const {act} = ReactTestRenderer;
const DEVICES = 'brcode.keyboard.physicalKeyboard.devices';
const ENABLED = 'brcode.keyboard.physicalKeyboard.enabled';
let stop: () => void;

function connect(...names: string[]) {
  mockNative.inputKeyboards.mockReturnValue(names.map(keyboard));
  act(() => {
    DeviceEventEmitter.emit('brcodeInputDevices');
  });
}
const height = (dp: number) => act(() => keyboardHeight(dp));
const wait = (ms: number) => act(() => jest.advanceTimersByTime(ms));
/** Three quick taps on one field, then the request, as the surfaces do it. */
function frustrated(target = 'field') {
  let fired = false;
  act(() => {
    for (let i = 0; i < 3; i++) {
      wait(100);
      fired = physicalTap(target, 10, 600);
    }
    if (fired) {
      lift();
      expectKeyboard(true);
    }
  });
  return fired;
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockSettings = {};
  mockNative.inputKeyboards.mockReturnValue([]);
  stop = watchKeyboards();
});
afterEach(() => {
  height(0);
  connect();
  act(() => closeCard());
  stop();
  jest.useRealTimers();
});

test('US2-AC5: a mouse, volume keys and the built-in "qwerty2" keep nothing closed', () => {
  const mouse = {name: 'Mouse', external: true, isVirtual: false, letters: false};
  const volume = {name: 'Buttons', external: true, isVirtual: false, letters: false};
  const qwerty2 = {name: 'qwerty2', external: false, isVirtual: false, letters: true};
  const virtual = {name: 'Virtual', external: true, isVirtual: true, letters: true};
  expect([mouse, volume, qwerty2, virtual].filter(isKeyboard)).toEqual([]);
  mockNative.inputKeyboards.mockReturnValue([mouse, volume, qwerty2]);
  act(() => {
    DeviceEventEmitter.emit('brcodeInputDevices');
  });
  expect(isSuppressed()).toBe(false);
});

test('US2-AC1: a connected keyboard keeps a field quiet and without the tap hint', () => {
  connect('Brand-music-box');
  let tree!: ReactTestRenderer.ReactTestRenderer;
  act(() => {
    tree = ReactTestRenderer.create(<TextInput autoFocus />);
  });
  expect(tree.root.findByType(RNTextInput).props.showSoftInputOnFocus).toBe(false);
  const hint = jest.spyOn(hints, 'showHint');
  setFocus('terminal');
  showTapHint('terminal', 100);
  expect(hint).not.toHaveBeenCalled();
  act(() => connect());
  expect(tree.root.findByType(RNTextInput).props.showSoftInputOnFocus).toBeUndefined();
});

test('US2-AC3: asking opens it until it closes, then the rule applies again', () => {
  connect('Brand-music-box');
  act(() => toggle());
  expect(mockNative.showKeyboard).toHaveBeenCalledTimes(1);
  expect(isSuppressed()).toBe(false);
  height(300);
  wait(2000);
  expect(getPhysical().card).toBeNull();
  height(0);
  expect(isSuppressed()).toBe(true);
});

test('US2-AC4: removing the device neither opens nor closes the keyboard', () => {
  connect('Brand-music-box');
  connect();
  expect(isSuppressed()).toBe(false);
  expect(mockNative.showKeyboard).not.toHaveBeenCalled();
  expect(mockNative.hideKeyboard).not.toHaveBeenCalled();
});

test('US2-AC4: removed while the asked keyboard is still on its way: a new device starts afresh', () => {
  connect('Brand-music-box');
  act(() => toggle());
  connect();
  wait(2000);
  connect('Office Keys');
  expect([isSuppressed(), getPhysical().card]).toEqual([true, null]);
});

test('US2-AC6: a keyboard that connects while the user types leaves the open one until it closes', () => {
  height(300);
  connect('Brand-music-box');
  expect(isSuppressed()).toBe(false);
  expect(mockNative.hideKeyboard).not.toHaveBeenCalled();
  height(0);
  expect(isSuppressed()).toBe(true);
});

test('US2-AC7: with the switch off the button shows why, also with the thin bar up', () => {
  connect('Brand-music-box');
  act(() => setFocus('editor'));
  height(48);
  act(() => toggle());
  expect(mockNative.hideKeyboard).not.toHaveBeenCalled();
  wait(600);
  expect(getPhysical().card).toMatchObject({kind: 'blocked', name: 'Brand-music-box'});
});

test('US2-AC7: with no field in use Toggle Keyboard blames nobody', () => {
  connect('Brand-music-box');
  act(() => clearFocus('editor'));
  wait(1000);
  act(() => toggle());
  wait(2000);
  expect(getPhysical().card).toBeNull();
});

test('US2-AC7: an ordinary request shows the card once in each run', () => {
  connect('Brand-music-box');
  act(() => answerKeyboardFor('Brand-music-box', false));
  act(() => expectKeyboard());
  wait(2000);
  const first = getPhysical().card;
  act(() => closeCard());
  act(() => expectKeyboard());
  wait(2000);
  expect([first?.kind, getPhysical().card]).toEqual(['blocked', null]);
});

function answerKeyboardFor(name: string, value: boolean) {
  mockSettings[DEVICES] = {...(mockSettings[DEVICES] as object), [name]: value};
  mockConfigListeners.forEach(listener => listener());
}

test('US3-AC1: three taps open the keyboard and ask by name', () => {
  connect('Brand-music-box');
  expect(frustrated()).toBe(true);
  height(300);
  expect(getPhysical().card).toMatchObject({kind: 'ask', name: 'Brand-music-box'});
  let tree!: ReactTestRenderer.ReactTestRenderer;
  act(() => {
    tree = ReactTestRenderer.create(<PhysicalKeyboardCard />);
  });
  const shown = JSON.stringify(tree.toJSON());
  expect(shown).toContain('A physical input device \\"Brand-music-box\\" (HID) has been identified as your keyboard. Keep?');
  expect(shown).toContain("No: the on-screen keyboard opens again. The device's keys still type.");
  for (const label of ['Keep', 'No', 'Close']) {
    expect(tree.root.findAll(n => n.props.accessibilityLabel === label).length).toBeGreaterThan(0);
  }
  act(() => tree.unmount());
});

test('US3-AC1: a keyboard that opens slowly is not blamed on Android, and the question still comes', () => {
  connect('Brand-music-box');
  expect(frustrated()).toBe(true);
  act(() => ask());
  wait(1200);
  expect(getPhysical().card).toBeNull();
  height(300);
  expect(getPhysical().card).toMatchObject({kind: 'ask', name: 'Brand-music-box'});
});

test('US3-AC1: a very late keyboard takes the blame back and asks', () => {
  connect('Brand-music-box');
  frustrated();
  act(() => ask());
  wait(2000);
  expect(getPhysical().card).toMatchObject({kind: 'blocked'});
  height(300);
  expect(getPhysical().card).toMatchObject({kind: 'ask'});
});

test('US3-AC2: Keep saves true, and later three taps open it without a card', () => {
  connect('Brand-music-box');
  frustrated();
  height(300);
  act(() => void answerKeyboard(true));
  expect(mockSettings[DEVICES]).toEqual({'Brand-music-box': true});
  expect(getPhysical().card).toBeNull();
  height(0);
  expect(isSuppressed()).toBe(true);
  expect(frustrated()).toBe(true);
  height(300);
  expect(getPhysical().card).toBeNull();
});

test('US3-AC3: No saves false and the keyboard opens as without one', () => {
  connect('Brand-music-box');
  frustrated();
  height(300);
  act(() => void answerKeyboard(false));
  height(0);
  expect(mockSettings[DEVICES]).toEqual({'Brand-music-box': false});
  expect(isSuppressed()).toBe(false);
});

test('US3-AC4: a double tap, slow taps and far taps ask for nothing', () => {
  const run = (times: number[], xs: number[] = []) =>
    times.reduce(
      (s, t, i) => {
        const next = threeTaps(s.taps, {target: 'f', x: xs[i] ?? 0, y: 0, t});
        return {taps: next.taps, fired: s.fired || next.fired};
      },
      {taps: [] as Parameters<typeof threeTaps>[0], fired: false},
    ).fired;
  expect(run([0, 200])).toBe(false);
  expect(run([0, 1000, 2000])).toBe(false);
  expect(run([0, 100, 200], [0, 60, 0])).toBe(false);
  expect(run([0, 700, 1400], [0, 40, 20])).toBe(true);
});

test('US3-AC5: close saves no answer, and the next three taps ask again', () => {
  connect('Brand-music-box');
  frustrated();
  height(300);
  act(() => closeCard());
  expect(mockSettings[DEVICES]).toBeUndefined();
  height(0);
  frustrated();
  height(300);
  expect(getPhysical().card?.kind).toBe('ask');
});

test('US3-AC6: two keyboards are asked one at a time, and a card leaves with its device', () => {
  connect('Office Keys', 'Brand-music-box');
  frustrated();
  height(300);
  expect(getPhysical().card?.name).toBe('Brand-music-box');
  act(() => void answerKeyboard(false));
  height(0);
  expect(isSuppressed()).toBe(true);
  frustrated();
  height(300);
  expect(getPhysical().card?.name).toBe('Office Keys');
  connect('Brand-music-box');
  expect(getPhysical().card).toBeNull();
});

test('US3-AC7: with the switch off, three taps show why and ask nothing; later they ask', () => {
  connect('Brand-music-box');
  frustrated();
  height(48);
  wait(2000);
  expect(getPhysical().card?.kind).toBe('blocked');
  expect(mockSettings[DEVICES]).toBeUndefined();
  height(0);
  frustrated();
  height(300);
  expect(getPhysical().card?.kind).toBe('ask');
});

test('US4-AC1: the general setting off applies at once, with no question', () => {
  connect('Brand-music-box');
  act(() => {
    mockSettings[ENABLED] = false;
    mockConfigListeners.forEach(listener => listener());
  });
  expect(isSuppressed()).toBe(false);
  expect(frustrated()).toBe(false);
});

test('US4-AC2: ticking the box keeps the keyboard closed at the next tap', () => {
  mockSettings[DEVICES] = {'Brand-music-box': false};
  connect('Brand-music-box');
  expect(isSuppressed()).toBe(false);
  act(() => answerKeyboardFor('Brand-music-box', true));
  expect(isSuppressed()).toBe(true);
});

test('US4-AC4: nameless, twin and removed devices', () => {
  connect('', 'Twin', 'Twin');
  expect(deviceEntries(getPhysical().devices, {'Gone': false})).toEqual([
    {name: 'Unnamed device', checked: true},
    {name: 'Twin', checked: true},
    {name: 'Gone', checked: false},
  ]);
});

test('US2-AC1: a page field is held closed and its tap reports without giving the keyboard back', () => {
  const run = (physical: boolean, up = false) => {
    const on: Record<string, (e: unknown) => void> = {};
    const posted: string[] = [];
    const window = {brcodePhysical: physical, brcodeKeyboardUp: up, ReactNativeWebView: {postMessage: (m: string) => posted.push(m)}};
    const field = {tagName: 'INPUT', inputMode: 'text'} as {tagName: string; inputMode: string; brcodeInputMode?: string};
    // eslint-disable-next-line no-new-func -- the page script runs as the page runs it
    new Function('window', 'document', WEBVIEW_FOCUS_JS)(window, {addEventListener: (type: string, fn: (e: unknown) => void) => (on[type] = fn)});
    for (const type of ['pointerdown', 'focusin', 'click']) {
      on[type]({target: field});
    }
    return [field.inputMode, posted.filter(m => m.includes('brcodeKeyboardTap')).length];
  };
  expect(run(true)).toEqual(['none', 1]);
  expect(run(false)).toEqual(['text', 0]);
  // A keyboard that is already open is not closed by the tap.
  expect(run(true, true)).toEqual(['text', 1]);
});

test('US2-AC1: the editor page leaves the tap to the app while a physical keyboard is connected', () => {
  const {html} = require('../../../scripts/copy-monaco') as {html: string};
  expect(html).toContain("post({ type: 'physicalTap' }, g);");
  expect(parseWebMessage(JSON.stringify({type: 'physicalTap'}))).toEqual({type: 'physicalTap'});
});

test('US3-AC1: the third tap on a focused field turns its keyboard on by focusing it again', () => {
  connect('Brand-music-box');
  const focused = {blur: jest.fn(), focus: jest.fn()};
  const current = jest.spyOn(RNTextInput.State, 'currentlyFocusedInput').mockReturnValue(focused as never);
  let tree!: ReactTestRenderer.ReactTestRenderer;
  act(() => {
    tree = ReactTestRenderer.create(<TextInput />);
  });
  const press = () => act(() => tree.root.findByType(RNTextInput).props.onPressIn({nativeEvent: {pageX: 5, pageY: 5}}));
  press();
  press();
  expect(focused.focus).not.toHaveBeenCalled();
  press();
  expect(tree.root.findByType(RNTextInput).props.showSoftInputOnFocus).toBeUndefined();
  // React Native runs a focus before the props of the same frame reach the view.
  expect(focused.focus).not.toHaveBeenCalled();
  wait(100);
  expect([focused.blur.mock.calls.length, focused.focus.mock.calls.length]).toEqual([1, 1]);
  current.mockRestore();
  act(() => tree.unmount());
});

test('US3-AC1: the topmost dialog draws the card, else the root', () => {
  connect('Brand-music-box');
  frustrated();
  height(300);
  let done!: () => void;
  act(() => {
    done = modalShown(7);
  });
  const drawn = (host?: number) => {
    let tree!: ReactTestRenderer.ReactTestRenderer;
    act(() => {
      tree = ReactTestRenderer.create(<PhysicalKeyboardCard host={host} />);
    });
    const shown = tree.toJSON() !== null;
    act(() => tree.unmount());
    return shown;
  };
  expect([drawn(), drawn(7)]).toEqual([false, true]);
  act(() => done());
  expect(drawn()).toBe(true);
});

test('US3-AC1: three taps on a keyboard another way opened keep it open and ask', () => {
  connect('Brand-music-box');
  height(300);
  expect(isSuppressed()).toBe(true);
  expect(pageFlag()).toContain('brcodeKeyboardUp=true');
  expect(frustrated()).toBe(false);
  expect(getPhysical().card).toMatchObject({kind: 'ask', name: 'Brand-music-box'});
  expect(isSuppressed()).toBe(false);
  expect([mockNative.showKeyboard.mock.calls.length, mockNative.hideKeyboard.mock.calls.length]).toEqual([0, 0]);
  height(0);
  expect(isSuppressed()).toBe(true);
});

test('US3-AC1: the card lies over the drawer and stays clear of the row of page buttons', () => {
  connect('Brand-music-box');
  frustrated();
  height(300);
  let tree!: ReactTestRenderer.ReactTestRenderer;
  act(() => {
    tree = ReactTestRenderer.create(<PhysicalKeyboardCard area={{bottom: 48}} />);
  });
  const layer = tree.root.findAll(n => n.props.pointerEvents === 'box-none')[0];
  expect(StyleSheet.flatten(layer.props.style)).toMatchObject({zIndex: 30, elevation: 30, bottom: 48});
  act(() => tree.unmount());
});

// Jest has no native driver: run the same timings on the script, and count them.
const realTiming = Animated.timing;
const timing = jest.fn((value: Animated.Value, config: Animated.TimingAnimationConfig) => realTiming(value, {...config, useNativeDriver: false}));
const durations = () => timing.mock.calls.map(c => c[1].duration);

/** The question card after three taps, on a screen of this size and font. */
async function welcome(size = {width: 411, height: 914}, fontScale = 1, keyboardDp = 0) {
  Object.assign(Animated, {timing});
  Dimensions.set({window: {...size, scale: 1, fontScale}, screen: {...size, scale: 1, fontScale}});
  connect('Brand-music-box');
  let tree!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = ReactTestRenderer.create(<PhysicalKeyboardCard />);
  });
  frustrated();
  // The keyboard is there before the card.
  act(() => DeviceEventEmitter.emit('keyboardDidShow', {endCoordinates: {height: keyboardDp}}));
  height(300);
  return tree;
}
const hosts = (tree: ReactTestRenderer.ReactTestRenderer, id: string) => tree.root.findAll(n => n.props.testID === id && typeof n.type === 'string');
const tap = (tree: ReactTestRenderer.ReactTestRenderer, label: string) =>
  act(() => tree.root.findAll(n => n.props.accessibilityLabel === label && typeof n.props.onPress === 'function')[0].props.onPress());
const card = (tree: ReactTestRenderer.ReactTestRenderer) => hosts(tree, 'keyboard-card').length;
const opacityOf = (tree: ReactTestRenderer.ReactTestRenderer, id: string) => hosts(tree, id).map(n => StyleSheet.flatten(n.props.style).opacity);

test('US5-AC1: 7, 6 and 5 keys and a space bar, lit from left to right, the top right one staying', () => {
  const keys = keyboardKeys();
  expect([5, 13, 21, 29].map(y => keys.filter(k => k.y === y).length)).toEqual([7, 6, 5, 1]);
  expect(keys.filter(k => k.y === 5).map(k => k.x)).toEqual([5, 13, 21, 29, 37, 45, 53]);
  expect(keys[keys.length - 1]).toMatchObject({x: 17, width: 30, start: 250});
  const byPlace = [...keys].sort((a, b) => a.x + a.width / 2 - (b.x + b.width / 2)).map(k => k.start);
  expect(byPlace).toEqual([...byPlace].sort((a, b) => a - b));
  expect([byPlace[0], byPlace[byPlace.length - 1]]).toEqual([0, 500]);
  expect(keys.filter(k => k.stays)).toEqual([expect.objectContaining({x: 53, y: 5})]);
  // The wave starts 200 ms after the card: all is still by 1.1 s.
  expect(200 + WAVE_MS).toBeLessThanOrEqual(1100);
});

test('US5-AC1: the card arrives, and after 1.1 s only the top right key is lit and nothing runs', async () => {
  const tree = await welcome();
  expect(hosts(tree, 'key')).toHaveLength(19);
  expect(opacityOf(tree, 'keyboard-card')).toEqual([0]);
  wait(1100);
  expect(opacityOf(tree, 'keyboard-card')).toEqual([1]);
  expect(opacityOf(tree, 'key-light').filter(o => o !== 0)).toEqual([1]);
  expect(jest.getTimerCount()).toBe(0);
  act(() => tree.unmount());
});

test('US5-AC2: "Keep" saves at the tap, then the card is gone within 450 ms', async () => {
  const tree = await welcome();
  wait(1100);
  timing.mockClear();
  tap(tree, 'Keep');
  expect(mockSettings[DEVICES]).toEqual({'Brand-music-box': true});
  expect(card(tree)).toBe(1);
  expect(durations()).toEqual([440]);
  wait(450);
  expect(card(tree)).toBe(0);
  // The last frame is flushed as the card goes.
  wait(16);
  expect(jest.getTimerCount()).toBe(0);
  act(() => tree.unmount());
});

test.each(['No', 'Close'])('US5-AC3: "%s" fades the card out with no key lighting', async label => {
  const tree = await welcome();
  wait(1100);
  timing.mockClear();
  tap(tree, label);
  expect(durations()).toEqual([150]);
  wait(100);
  expect(opacityOf(tree, 'key-light').filter(o => o !== 0)).toEqual([1]);
  wait(100);
  expect(card(tree)).toBe(0);
  act(() => tree.unmount());
});

test('US5-AC3: the card about Android has no drawing and no motion', async () => {
  connect('Brand-music-box');
  let tree!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = ReactTestRenderer.create(<PhysicalKeyboardCard />);
  });
  act(() => expectKeyboard(true));
  Object.assign(Animated, {timing});
  timing.mockClear();
  wait(2000);
  expect([card(tree), hosts(tree, 'key').length]).toEqual([1, 0]);
  tap(tree, 'Close');
  expect(card(tree)).toBe(0);
  expect(timing).not.toHaveBeenCalled();
  act(() => tree.unmount());
});

test('US5-AC4: with animations removed nothing starts, and the screen reader skips the drawing', async () => {
  jest.mocked(AccessibilityInfo.isReduceMotionEnabled).mockResolvedValueOnce(true);
  timing.mockClear();
  const tree = await welcome();
  expect(opacityOf(tree, 'keyboard-card')).toEqual([1]);
  expect(opacityOf(tree, 'key-light').filter(o => o !== 0)).toEqual([1]);
  expect(hosts(tree, 'keyboard-art')[0].props.importantForAccessibility).toBe('no-hide-descendants');
  tap(tree, 'Keep');
  expect(card(tree)).toBe(0);
  expect(timing).not.toHaveBeenCalled();
  act(() => tree.unmount());
});

test.each([
  ['large text', {width: 411, height: 914}, 1.5],
  ['sideways', {width: 800, height: 360}, 1],
])('US5-AC5: %s leaves the drawing out, the words and buttons stay', async (_name, size, fontScale) => {
  const tree = await welcome(size, fontScale);
  expect([card(tree), hosts(tree, 'key').length]).toEqual([1, 0]);
  expect(JSON.stringify(tree.toJSON())).toContain('has been identified as your keyboard. Keep?');
  act(() => tree.unmount());
});

test('US5-AC5: sideways the card is flat: the buttons stand beside the last line', async () => {
  const tree = await welcome({width: 914, height: 411}, 1, 263);
  const text = tree.root.findAll(n => n.props.children === "No: the on-screen keyboard opens again. The device's keys still type.")[0];
  let row = text.parent;
  while (row && !StyleSheet.flatten(row.props.style as never)) {
    row = row.parent;
  }
  expect(StyleSheet.flatten(row!.props.style as never)).toMatchObject({flexDirection: 'row'});
  act(() => tree.unmount());
});
