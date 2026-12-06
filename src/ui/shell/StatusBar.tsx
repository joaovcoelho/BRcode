/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { StyleSheet, Text, View } from 'react-native';
import type { ChromeTokens } from '../../host/themes';
import { STATUS_BAR_HEIGHT } from '../layout';
import { languageLabel } from '../languageOf';
import { StatusEntries } from '../StatusEntries';
import { SyncStatus } from '../SyncStatus';

type Props = {
  tokens: ChromeTokens;
  hasFile: boolean;
  line: number;
  col: number;
  dirty: boolean;
  wrapOn: boolean;
  fontSize: number;
  lang: string;
  branch: string | null;
};

export function StatusBar({ tokens, hasFile, line, col, dirty, wrapOn, fontSize, lang, branch }: Props) {
  return (
    <View testID="part-status" style={[styles.statusBar, {backgroundColor: tokens.status}]}>
      {hasFile ? (
        <>
          <Text style={styles.statusText}>
            Ln {line}, Col {col}
          </Text>
          <Text style={styles.statusText}>{dirty ? 'Modified' : 'Saved'}</Text>
        </>
      ) : null}
      <StatusEntries alignLeft />
      <StatusEntries alignLeft={false} />
      <Text style={styles.statusText}>{wrapOn ? 'Wrap' : 'No wrap'}</Text>
      <Text style={styles.statusText}>{fontSize}px</Text>
      {hasFile ? <Text style={styles.statusText}>{languageLabel(lang)}</Text> : null}
      {branch ? <Text style={styles.statusText}>{branch}</Text> : null}
      <SyncStatus />
    </View>
  );
}

const styles = StyleSheet.create({
  statusBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 12,
    minHeight: STATUS_BAR_HEIGHT,
    alignItems: 'center',
    backgroundColor: '#007acc',
  },
  statusText: { color: '#fff', fontSize: 12 },
});
