/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { useMemo } from 'react';
import { StyleSheet } from 'react-native';
import { DARK_TOKENS } from '../../host/themes';
import { useChrome, type Chrome } from './useChrome';

type Sizing = Pick<Chrome, 'tokens' | 'z' | 'tap'>;

function makeShared({ tokens, z, tap }: Sizing) {
  return StyleSheet.create({
    iconBtn: { minWidth: tap, minHeight: tap, alignItems: 'center', justifyContent: 'center' },
    err: { color: tokens.error, paddingHorizontal: z(12), paddingVertical: z(4) },
    menuRow: { minHeight: tap, justifyContent: 'center', paddingHorizontal: z(16) },
    menuLabel: { color: tokens.menuFg, fontSize: z(16) },
    input: {
      backgroundColor: tokens.inputBg,
      color: tokens.fg,
      minHeight: tap,
      paddingHorizontal: z(10),
      borderRadius: 4,
      marginBottom: z(8),
    },
    cardRow: { flexDirection: 'row', justifyContent: 'flex-end', gap: z(8), marginTop: z(12) },
    cardBtn: { minHeight: tap, paddingHorizontal: z(16), justifyContent: 'center' },
    cardOk: {
      backgroundColor: tokens.buttonBg,
      borderRadius: 4,
      minHeight: tap,
      paddingHorizontal: z(16),
      justifyContent: 'center',
    },
    primaryLabel: { color: tokens.buttonFg, fontWeight: '700', fontSize: z(14) },
  });
}

/** Dark, unzoomed styles for the files that do not read the theme yet. */
export const shared = makeShared({ tokens: DARK_TOKENS, z: (px) => px, tap: 44 });

export function useShared() {
  const { tokens, z, tap } = useChrome();
  return useMemo(() => makeShared({ tokens, z, tap }), [tokens, z, tap]);
}
