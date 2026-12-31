/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import {expectHouse} from '../testing/expectHouse';
import {act, create, type ReactTestRenderer} from 'react-test-renderer';
import {StyleSheet, Text, type StyleProp, type TextStyle, type ViewStyle} from 'react-native';
import {chromeTokens} from '../../host/themes';
import {refreshChrome} from '../shell/useChrome';
import {TermsGate} from '../TermsGate';
import {TERMS_VERSION} from '../terms';

const DARK_TOKENS = chromeTokens('Dark 2026');
const LIGHT_TOKENS = chromeTokens('Light 2026');

const mockStore = new Map<string, unknown>();
let mockTheme: string | undefined;
jest.mock('../../host/configuration', () => ({
  storageGet: (k: string) => mockStore.get(k) ?? null,
  storageSet: async (k: string, v: unknown) => void mockStore.set(k, v),
  onConfigurationChange: () => () => {},
  getConfiguration: (key: string) => {
    if (key === 'window.autoDetectColorScheme') {
      return false;
    }
    return key === 'workbench.colorTheme' ? mockTheme : undefined;
  },
}));

function render(): ReactTestRenderer {
  let r!: ReactTestRenderer;
  act(() => {
    r = create(
      <TermsGate>
        <Text>editor</Text>
      </TermsGate>,
    );
  });
  return r;
}

const texts = (r: ReactTestRenderer) => r.root.findAllByType(Text).map(t => String(t.props.children));

describe('terms gate', () => {
  beforeEach(() => mockStore.clear());

  test('shows the terms until accepted, then the app, and remembers this version', () => {
    const r = render();
    expect(texts(r)).toContain('BRcode Terms of Use');
    expect(texts(r)).not.toContain('editor');
    expectHouse(r, 'Accept the terms'); // US4-AC2
    expectHouse(r, 'Decline the terms and close BRcode');
    act(() => r.root.findByProps({accessibilityLabel: 'Accept the terms'}).props.onPress());
    expect(texts(r)).toEqual(['editor']);
    expect(mockStore.get('brcode.terms.accepted')).toBe(TERMS_VERSION);
  });

  test('an older accepted version asks again', () => {
    mockStore.set('brcode.terms.accepted', '2000-01-01');
    expect(texts(render())).toContain('BRcode Terms of Use');
  });

  test('in a light theme the page, heading and body text use the light tokens', () => {
    mockTheme = 'Light 2026';
    act(() => refreshChrome());
    const r = render();
    const style = (node: {props: {style?: StyleProp<ViewStyle & TextStyle>}}) => StyleSheet.flatten(node.props.style)!;
    expect(style(r.root.findAll(n => n.props.testID === 'terms-gate')[0]).backgroundColor).toBe(LIGHT_TOKENS.bg);
    const heading = r.root.findAllByType(Text).find(t => t.props.children === 'BRcode Terms of Use')!;
    expect(style(heading).color).toBe(LIGHT_TOKENS.fg);
    expect(style(heading).color).not.toBe(DARK_TOKENS.fg);
    const body = r.root.findAllByType(Text).find(t => t.props.children !== 'BRcode Terms of Use' && style(t).color === LIGHT_TOKENS.fgDim);
    expect(body).toBeDefined();
    mockTheme = undefined;
    act(() => refreshChrome());
  });
});
