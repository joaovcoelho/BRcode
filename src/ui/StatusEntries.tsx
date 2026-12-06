/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { invokeMainThread } from '../host/extHost';
import { useStatusEntries, type StatusEntry } from '../services/statusEntries';

// The vendor stripIcons (base/common/iconLabels) pulls the codicon registry; the app bundle does not load vendor TS.
const ICON_SYNTAX = /\$\([\w-]+(~[\w-]+)?\)/g;

export const entryText = (text: string): string => text.replace(ICON_SYNTAX, '').trim();

/** One side of the extension items, highest priority first. */
export const sideEntries = (entries: StatusEntry[], alignLeft: boolean): StatusEntry[] =>
  entries.filter((e) => e.alignLeft === alignLeft).sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));

export function StatusEntries({ alignLeft }: { alignLeft: boolean }) {
  const all = useStatusEntries((s) => s.entries);
  const entries = sideEntries(Object.values(all), alignLeft);
  if (!entries.length) {
    return null;
  }
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.area} contentContainerStyle={styles.content}>
      {entries.map((e) => {
        const text = entryText(e.text);
        const command = e.command;
        return (
          <Pressable
            key={e.id}
            disabled={!command}
            accessibilityRole={command ? 'button' : undefined}
            accessibilityLabel={e.ariaLabel || `Status: ${text}`}
            hitSlop={{ top: 10, bottom: 10, left: 6, right: 6 }}
            // Extension status commands are often registered in code only (or a __vsc delegate id with cached args), so the extension host runs them.
            onPress={() => void invokeMainThread('executeContributedCommand', { id: command!.id, args: command!.arguments ?? [] }).catch(() => undefined)}
          >
            <Text numberOfLines={1} style={[styles.text, typeof e.color === 'string' && e.color[0] === '#' ? { color: e.color } : null]}>
              {text}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  area: { flexGrow: 0, flexShrink: 1 },
  content: { alignItems: 'center', gap: 12, paddingHorizontal: 6 },
  text: { color: '#fff', fontSize: 12 },
});
