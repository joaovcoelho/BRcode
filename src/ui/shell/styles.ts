/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { StyleSheet } from 'react-native';

export const shared = StyleSheet.create({
  iconBtn: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  err: { color: '#f66', paddingHorizontal: 12, paddingVertical: 4 },
  menuRow: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16 },
  menuLabel: { color: '#eee', fontSize: 16 },
  input: {
    backgroundColor: '#1e1e1e',
    color: '#fff',
    minHeight: 44,
    paddingHorizontal: 10,
    borderRadius: 4,
    marginBottom: 8,
  },
  cardRow: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 12 },
  cardBtn: { minHeight: 44, paddingHorizontal: 16, justifyContent: 'center' },
  cardOk: {
    backgroundColor: '#007acc',
    borderRadius: 4,
    minHeight: 44,
    paddingHorizontal: 16,
    justifyContent: 'center',
  },
  primaryLabel: { color: '#fff', fontWeight: '700' },
});
