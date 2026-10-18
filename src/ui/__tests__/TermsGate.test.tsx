/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import {act, create, type ReactTestRenderer} from 'react-test-renderer';
import {Text} from 'react-native';
import {TermsGate} from '../TermsGate';
import {TERMS_VERSION} from '../terms';

const mockStore = new Map<string, unknown>();
jest.mock('../../host/configuration', () => ({
  storageGet: (k: string) => mockStore.get(k) ?? null,
  storageSet: async (k: string, v: unknown) => void mockStore.set(k, v),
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
    act(() => r.root.findByProps({accessibilityLabel: 'Accept the terms'}).props.onPress());
    expect(texts(r)).toEqual(['editor']);
    expect(mockStore.get('brcode.terms.accepted')).toBe(TERMS_VERSION);
  });

  test('an older accepted version asks again', () => {
    mockStore.set('brcode.terms.accepted', '2000-01-01');
    expect(texts(render())).toContain('BRcode Terms of Use');
  });
});
