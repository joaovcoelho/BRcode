/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {Pressable, ScrollView, StyleSheet, Text, TextInput, View} from 'react-native';
import type {TestItemDTO} from '../host/testing';
import {Icon} from './Icon';
import {TerminalView} from './TerminalView';
import type {MarkerDTO} from './monaco/protocol';

export const PANEL_TABS = ['terminal', 'problems', 'output', 'debug', 'testing'] as const;
export type PanelTabId = (typeof PANEL_TABS)[number];

export const PANEL_TAB_LABEL: Record<PanelTabId, string> = {
  terminal: 'Terminal',
  problems: 'Problems',
  output: 'Output',
  debug: 'Debug Console',
  testing: 'Testing',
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
  // Shut panels stay mounted; their input must not take Android focus (it would
  // receive keystrokes when the editor unmounts to the welcome view).
  open?: boolean;
  activeTab: PanelTabId;
  onSelectTab: (tab: PanelTabId) => void;
  onClose: () => void;
  termCmd: string;
  termLog: string;
  onTermCmd: (cmd: string) => void;
  onRun: () => void;
  /** Terminal input focus drives the terminal-mode extra keys. */
  onTermFocus?: (focused: boolean) => void;
  termPlaceholder?: string;
  /** Session rendered by the native Termux view (T1); hides the line-mode input. */
  termNativeId?: string | null;
  termCtrlArmed?: boolean;
  onTermCtrlUsed?: () => void;
  termCwd?: string;
  showRestart?: boolean;
  onRestart?: () => void;
  markers?: MarkerDTO[];
  markersAvailable?: boolean;
  onProblemPress?: (marker: MarkerDTO) => void;
  outputName?: string;
  outputText?: string;
  outputAvailable?: boolean;
  debugText?: string;
  tests?: TestItemDTO[];
  testError?: string;
  testOutcomes?: {[id: string]: string};
  onRunTest?: (id: string) => void;
  onTestPress?: (item: TestItemDTO) => void;
}) {
  const {
    activeTab,
    onSelectTab,
    onClose,
    termCmd,
    termLog,
    onTermCmd,
    onRun,
    termPlaceholder = '',
    termCwd = '',
    showRestart = false,
    onRestart,
    markers = [],
    markersAvailable = true,
    onProblemPress,
    outputName = '',
    outputText = '',
    outputAvailable = true,
    debugText = '',
    tests = [],
    testError,
    testOutcomes = {},
    onRunTest,
    onTestPress,
  } = props;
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
              accessibilityRole="tab"
              accessibilityLabel={PANEL_TAB_LABEL[id]}
              accessibilityState={{selected: activeTab === id}}
            >
              <Text style={styles.tabLabel}>{PANEL_TAB_LABEL[id]}</Text>
            </Pressable>
          ))}
        </ScrollView>
        <Pressable onPress={onClose} style={styles.iconBtn} accessibilityRole="button" accessibilityLabel="Close panel">
          <Icon name="close" size={18} />
        </Pressable>
      </View>
      {activeTab === 'terminal' ? (
        <View testID="panel-terminal" style={styles.term}>
          {termCwd ? (
            <Text testID="term-cwd" style={styles.cwd} numberOfLines={1}>
              {termCwd}
            </Text>
          ) : null}
          <TerminalView
            text={termLog || termPlaceholder}
            nativeSessionId={props.termNativeId}
            editable={props.open !== false}
            ctrlArmed={props.termCtrlArmed}
            onCtrlUsed={props.onTermCtrlUsed}
          />
          <View style={styles.termInputRow}>
            {props.termNativeId ? null : (
              <>
                <TextInput
                  editable={props.open !== false}
                  value={termCmd}
                  onChangeText={onTermCmd}
                  onSubmitEditing={onRun}
                  submitBehavior="submit"
                  onFocus={() => props.onTermFocus?.(true)}
                  onBlur={() => props.onTermFocus?.(false)}
                  testID="term-input"
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={styles.termInput}
                  placeholder="echo hi"
                  placeholderTextColor="#777"
                />
                <Pressable
                  onPress={onRun}
                  style={styles.run}
                  accessibilityRole="button"
                  accessibilityLabel="Run terminal command"
                >
                  <Text style={styles.runLabel}>Run</Text>
                </Pressable>
              </>
            )}
            {showRestart ? (
              <Pressable
                testID="panel-terminal-restart"
                onPress={onRestart}
                style={styles.restart}
                accessibilityRole="button"
                accessibilityLabel="Restart terminal"
              >
                <Text style={styles.runLabel}>Restart</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : activeTab === 'problems' ? (
        <View testID="panel-problems" style={styles.list}>
          {!markersAvailable ? (
            <Text style={styles.empty}>Problems unavailable</Text>
          ) : markers.length === 0 ? (
            <Text style={styles.empty}>No problems</Text>
          ) : (
            markers.map((marker, i) => (
              <Pressable
                key={`${marker.line}:${marker.column}:${i}`}
                testID={`panel-problem-${i}`}
                onPress={() => onProblemPress?.(marker)}
                style={styles.row}
                accessibilityRole="button"
                accessibilityLabel={`${marker.severity} line ${marker.line} ${marker.message}`}
              >
                <Text style={styles.rowText}>
                  {marker.severity} · {marker.line} · {marker.message}
                </Text>
              </Pressable>
            ))
          )}
        </View>
      ) : activeTab === 'output' ? (
        <View testID="panel-output" style={styles.list}>
          {!outputAvailable ? (
            <Text style={styles.empty}>Output unavailable</Text>
          ) : (
            <>
              <Text testID="panel-output-name" style={styles.channel}>
                {outputName || 'output'}
              </Text>
              <ScrollView style={styles.termLog}>
                <Text testID="panel-output-text" style={styles.termText}>
                  {outputText}
                </Text>
              </ScrollView>
            </>
          )}
        </View>
      ) : activeTab === 'debug' ? (
        <View testID="panel-debug" style={styles.list}>
          <Text style={styles.empty}>{debugText || 'Debug console'}</Text>
        </View>
      ) : activeTab === 'testing' ? (
        <View testID="panel-testing" style={styles.list}>
          {testError ? (
            <Text style={styles.empty}>{testError}</Text>
          ) : tests.length === 0 ? (
            <Text style={styles.empty}>No tests</Text>
          ) : (
            tests.map(item => (
              <View key={item.id} style={styles.testRow}>
                <Pressable
                  testID={`panel-test-${item.id}`}
                  onPress={() => onTestPress?.(item)}
                  style={styles.testHit}
                  accessibilityRole="button"
                  accessibilityLabel={item.label}
                >
                  <Text style={styles.rowText}>
                    {item.label}
                    {testOutcomes[item.id] ? ` · ${testOutcomes[item.id]}` : ''}
                  </Text>
                </Pressable>
                <Pressable
                  testID={`panel-test-run-${item.id}`}
                  onPress={() => onRunTest?.(item.id)}
                  style={styles.run}
                  accessibilityRole="button"
                  accessibilityLabel={`Run ${item.label}`}
                >
                  <Text style={styles.runLabel}>Run</Text>
                </Pressable>
              </View>
            ))
          )}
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
  term: {flex: 1},
  cwd: {color: '#888', fontSize: 12, paddingHorizontal: 12, paddingTop: 4},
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
  restart: {
    backgroundColor: '#444',
    borderRadius: 4,
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: 12,
    justifyContent: 'center',
  },
  placeholder: {flex: 1, paddingHorizontal: 16, paddingTop: 8},
  placeholderText: {color: '#888', fontSize: 15},
  list: {flex: 1},
  row: {minHeight: 44, paddingHorizontal: 12, justifyContent: 'center'},
  rowText: {color: '#ccc', fontSize: 13},
  testRow: {flexDirection: 'row', alignItems: 'center', paddingRight: 8, gap: 8},
  testHit: {flex: 1, minHeight: 44, paddingHorizontal: 12, justifyContent: 'center'},
  empty: {color: '#888', fontSize: 15, paddingHorizontal: 16, paddingTop: 8},
  channel: {
    color: '#007acc',
    fontSize: 13,
    minHeight: 44,
    paddingHorizontal: 12,
    textAlignVertical: 'center',
  },
});
