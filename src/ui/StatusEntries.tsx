/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { StyleSheet, View, type HostInstance } from 'react-native';
import { invokeMainThread } from '../host/extHost';
import { useStatusEntries, type StatusEntry } from '../services/statusEntries';
import type { MenuItem } from './shell/PopupMenu';
import { StatusItem } from './shell/StatusItem';

// The vendor stripIcons (base/common/iconLabels) pulls the codicon registry; the app bundle does not load vendor TS.
const ICON_SYNTAX = /\$\([\w-]+(~[\w-]+)?\)/g;

export const entryText = (text: string): string => text.replace(ICON_SYNTAX, '').trim();

/** One side of the extension items, highest priority first. */
export const sideEntries = (entries: StatusEntry[], alignLeft: boolean): StatusEntry[] =>
  entries.filter((e) => e.alignLeft === alignLeft).sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));

type Props = {
  alignLeft: boolean;
  hidden?: string[];
  openMenu?: (target: HostInstance | null, items: MenuItem[], touchX?: number) => void;
  onHide?: (id: string) => void;
};

/** The sidecar items of one side. The status bar scrolls them; hidden ids are skipped. */
export function StatusEntries({ alignLeft, hidden = [], openMenu, onHide }: Props) {
  const all = useStatusEntries((s) => s.entries);
  const entries = sideEntries(Object.values(all), alignLeft).filter((e) => !hidden.includes(e.id));
  if (!entries.length) {
    return null;
  }
  return (
    <View style={styles.area}>
      {entries.map((e) => {
        const text = entryText(e.text);
        const command = e.command;
        // Extension status commands are often registered in code only (or a __vsc delegate id with cached args), so the extension host runs them.
        const run = command
          ? () => void invokeMainThread('executeContributedCommand', { id: command.id, args: command.arguments ?? [] }).catch(() => undefined)
          : undefined;
        return (
          <StatusItem
            key={e.id}
            label={e.ariaLabel || `Status: ${text}`}
            text={text}
            color={typeof e.color === 'string' && e.color[0] === '#' ? e.color : undefined}
            onPress={run}
            onMenu={(target, touchX) =>
              openMenu?.(
                target,
                [...(run ? [{ label: e.name || text, onPress: run }] : []), { label: 'Hide', onPress: () => onHide?.(e.id) }],
                touchX,
              )
            }
          />
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  area: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
