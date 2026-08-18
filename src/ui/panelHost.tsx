/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {Pressable, ScrollView, StyleSheet, Text, TextInput, View} from 'react-native';

export const PANEL_TABS = ['terminal', 'problems', 'output', 'debug'] as const;
export type PanelTabId = (typeof PANEL_TABS)[number];

export const PANEL_TAB_LABEL: Record<PanelTabId, string> = {
  terminal: 'Terminal',
  problems: 'Problems',
  output: 'Output',
  debug: 'Debug Console',
};

export function toggleTerminalPanel(
  open: boolean,
  tab: PanelTabId,
): {open: boolean; tab: PanelTabId} {
  if (open && tab === 'terminal') {
    return {open: false, tab};
  }
  return {open: true, tab: 'terminal'};
}

export function PanelHost(props: {
  activeTab: PanelTabId;
  onSelectTab: (tab: PanelTabId) => void;
  onClose: () => void;
  termCmd: string;
  termLog: string;
  onTermCmd: (cmd: string) => void;
  onRun: () => void;
}) {
  const {activeTab, onSelectTab, onClose, termCmd, termLog, onTermCmd, onRun} = props;
  return (
    <View testID="part-panel-body" style={styles.body}>
      <View style={styles.bar}>
        <ScrollView horizontal style={styles.tabs} contentContainerStyle={styles.tabRow}>
          {PANEL_TABS.map(id => (
            <Pressable
              key={id}
              testID={`panel-tab-${id}`}
              onPress={() => onSelectTab(id)}
              style={[styles.tab, activeTab === id && styles.tabOn]}
              accessibilityLabel={PANEL_TAB_LABEL[id]}
              accessibilityState={{selected: activeTab === id}}
            >
              <Text style={styles.tabLabel}>{PANEL_TAB_LABEL[id]}</Text>
            </Pressable>
          ))}
        </ScrollView>
        <Pressable onPress={onClose} style={styles.iconBtn} accessibilityLabel="Close panel">
          <Text style={styles.icon}>✕</Text>
        </Pressable>
      </View>
      {activeTab === 'terminal' ? (
        <View testID="panel-terminal" style={styles.term}>
          <ScrollView style={styles.termLog}>
            <Text style={styles.termText}>
              {termLog || 'In-app probe. Cwd is the app files dir.'}
            </Text>
          </ScrollView>
          <View style={styles.termInputRow}>
            <TextInput
              value={termCmd}
              onChangeText={onTermCmd}
              onSubmitEditing={onRun}
              autoCapitalize="none"
              autoCorrect={false}
              style={styles.termInput}
              placeholder="echo hi"
              placeholderTextColor="#777"
            />
            <Pressable onPress={onRun} style={styles.run}>
              <Text style={styles.runLabel}>Run</Text>
            </Pressable>
          </View>
        </View>
      ) : (
        <View testID={`panel-placeholder-${activeTab}`} style={styles.placeholder}>
          <Text style={styles.placeholderText}>{PANEL_TAB_LABEL[activeTab]}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  body: {flex: 1},
  bar: {flexDirection: 'row', alignItems: 'center'},
  tabs: {flex: 1},
  tabRow: {alignItems: 'center', paddingLeft: 4},
  tab: {minHeight: 44, paddingHorizontal: 12, justifyContent: 'center'},
  tabOn: {borderBottomWidth: 2, borderBottomColor: '#007acc'},
  tabLabel: {color: '#ccc', fontSize: 13},
  iconBtn: {minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center'},
  icon: {color: '#ccc', fontSize: 18},
  term: {flex: 1},
  termLog: {flex: 1, paddingHorizontal: 12},
  termText: {color: '#ccc', fontFamily: 'monospace', fontSize: 13},
  termInputRow: {flexDirection: 'row', gap: 8, padding: 8, alignItems: 'center'},
  termInput: {
    flex: 1,
    backgroundColor: '#111',
    color: '#fff',
    minHeight: 44,
    paddingHorizontal: 10,
    borderRadius: 4,
  },
  run: {
    backgroundColor: '#007acc',
    borderRadius: 4,
    minHeight: 44,
    paddingHorizontal: 16,
    justifyContent: 'center',
  },
  runLabel: {color: '#fff', fontWeight: '700'},
  placeholder: {flex: 1, paddingHorizontal: 16, paddingTop: 8},
  placeholderText: {color: '#888', fontSize: 15},
});
