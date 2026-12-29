/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { StyleSheet } from 'react-native';
import { useStyles, type Chrome } from './useChrome';

function makeShared({ tokens, z, tap }: Chrome) {
  return StyleSheet.create({
    iconBtn: { minWidth: tap, minHeight: tap, alignItems: 'center', justifyContent: 'center' },
    err: { color: tokens.error, paddingHorizontal: z(12), paddingVertical: z(4) },
    menuRow: { minHeight: tap, justifyContent: 'center', paddingHorizontal: z(16) },
    fileRow: { flexDirection: 'row', justifyContent: 'flex-start', alignItems: 'center', gap: z(6) },
    fileName: { flexShrink: 1 },
    menuLabel: { color: tokens.menuFg, fontSize: z(16) },
    input: {
      backgroundColor: tokens.inputBg,
      borderWidth: tokens.fieldBorderWidth,
      borderColor: tokens.outline,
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

export function useShared() {
  return useStyles(makeShared);
}
