/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useRef} from 'react';
import {ScrollView, StyleSheet, Text, TextInput, View} from 'react-native';
import {Pressable} from './Pressable';
import type {TestItemDTO} from '../host/testing';
import {Icon} from './Icon';
import {clearFocus, setFocus, type Target} from './keyboard/controller';
import {TerminalView} from './TerminalView';
import {TerminalTabs} from './shell/TerminalTabs';
import type {MarkerDTO} from './monaco/protocol';
import {useChrome, useStyles, type Chrome} from './shell/useChrome';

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
  /** Extra-keys strokes while the line-mode input has the focus. */
  onTermKey?: Target;
  termPlaceholder?: string;
  /** Session rendered by the native Termux view (T1); hides the line-mode input. */
  termNativeId?: string | null;
  termCtrlArmed?: boolean;
  termAltArmed?: boolean;
  termShiftArmed?: boolean;
  termLockedMods?: number;
  onTermCtrlUsed?: () => void;
  termCwd?: string;
  showRestart?: boolean;
  onRestart?: () => void;
  onNewTerminal?: () => void;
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
  const {tokens, z} = useChrome();
  const onTermKey = useRef(props.onTermKey);
  onTermKey.current = props.onTermKey;
  const styles = useStyles(makeStyles);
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
          <Icon name="close" size={z(18)} />
        </Pressable>
      </View>
      {activeTab === 'terminal' ? (
        <View testID="panel-terminal" style={styles.term}>
          <TerminalTabs onNew={() => props.onNewTerminal?.()} />
          {termCwd ? (
            <Text testID="term-cwd" style={styles.cwd} numberOfLines={1}>
              {termCwd}
            </Text>
          ) : null}
          <TerminalView
            // A new view per session, so none inherits another shell's screen.
            key={props.termNativeId ?? 'line'}
            text={termLog || termPlaceholder}
            nativeSessionId={props.termNativeId}
            editable={props.open !== false}
            ctrlArmed={props.termCtrlArmed}
            altArmed={props.termAltArmed}
            shiftArmed={props.termShiftArmed}
            lockedMods={props.termLockedMods}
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
                  onFocus={() => setFocus('terminal', undefined, stroke => onTermKey.current?.(stroke))}
                  onBlur={() => clearFocus('terminal')}
                  testID="term-input"
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={styles.termInput}
                  placeholder="echo hi"
                  placeholderTextColor={tokens.placeholder}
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
                <Text style={styles.restartLabel}>Restart</Text>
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

const makeStyles = ({tokens, z, tap, terminalFontSize}: Chrome) =>
  StyleSheet.create({
    body: {flex: 1},
    bar: {flexDirection: 'row', alignItems: 'center'},
    tabs: {flex: 1},
    tabRow: {alignItems: 'center', paddingLeft: z(4)},
    tab: {minHeight: tap, paddingHorizontal: z(12), justifyContent: 'center'},
    tabOn: {borderBottomWidth: 2, borderBottomColor: tokens.accent},
    tabLabel: {color: tokens.fgDim, fontSize: z(13)},
    iconBtn: {minWidth: tap, minHeight: tap, alignItems: 'center', justifyContent: 'center'},
    term: {flex: 1},
    cwd: {color: tokens.fgMuted, fontSize: z(12), paddingHorizontal: z(12), paddingTop: z(4)},
    termLog: {flex: 1, paddingHorizontal: z(12)},
    termText: {color: tokens.terminalFg, fontFamily: 'monospace', fontSize: z(terminalFontSize)},
    termInputRow: {flexDirection: 'row', gap: z(8), padding: z(8), alignItems: 'center'},
    termInput: {
      flex: 1,
      backgroundColor: tokens.terminalInput,
      borderWidth: tokens.fieldBorderWidth,
      borderColor: tokens.outline,
      color: tokens.fg,
      minHeight: tap,
      paddingHorizontal: z(10),
      borderRadius: 4,
    },
    run: {
      backgroundColor: tokens.buttonBg,
      borderRadius: 4,
      minHeight: tap,
      paddingHorizontal: z(16),
      justifyContent: 'center',
    },
    runLabel: {color: tokens.buttonFg, fontWeight: '700', fontSize: z(14)},
    restart: {
      backgroundColor: tokens.hover,
      borderRadius: 4,
      minHeight: tap,
      minWidth: tap,
      paddingHorizontal: z(12),
      justifyContent: 'center',
    },
    restartLabel: {color: tokens.fg, fontWeight: '700', fontSize: z(14)},
    placeholder: {flex: 1, paddingHorizontal: z(16), paddingTop: z(8)},
    placeholderText: {color: tokens.fgMuted, fontSize: z(15)},
    list: {flex: 1},
    row: {minHeight: tap, paddingHorizontal: z(12), justifyContent: 'center'},
    rowText: {color: tokens.fgDim, fontSize: z(13)},
    testRow: {flexDirection: 'row', alignItems: 'center', paddingRight: z(8), gap: z(8)},
    testHit: {flex: 1, minHeight: tap, paddingHorizontal: z(12), justifyContent: 'center'},
    empty: {color: tokens.fgMuted, fontSize: z(15), paddingHorizontal: z(16), paddingTop: z(8)},
    channel: {
      color: tokens.accent,
      fontSize: z(13),
      minHeight: tap,
      paddingHorizontal: z(12),
      textAlignVertical: 'center',
    },
  });
