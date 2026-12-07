/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import type { RefObject } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { ChromeTokens } from '../../host/themes';
import type { ExtWebviewDTO } from '../../host/extWebviews';
import { disposeExtWebviewPanel } from '../../host/extWebviews';
import type { HotExitDirty } from '../../host/hotExit';
import { completeItems } from '../../host/languageFeatures';
import type { WebviewDTO } from '../../host/webview';
import { ExtHostWebView, ExtWebView } from '../ExtWebView';
import { OpenViewContent, type ViewRow } from '../WebviewViewsPane';
import { Icon } from '../Icon';
import type { RangeDTO, SaveAck } from '../monaco/protocol';
import { MonacoEditor, type MonacoHandle } from '../MonacoEditor';
import { SyncConflictToast } from '../SyncStatus';
import type { Tab } from '../useEditorTabs';
import { WelcomeEditor } from '../WelcomeEditor';
import { shared } from './styles';
import { ToastStack } from './ToastStack';

type Props = {
  tokens: ChromeTokens;
  monacoRef: RefObject<MonacoHandle | null>;
  tabs: Tab[];
  diffName: string | null;
  webviewPanels: ExtWebviewDTO[];
  extPanelHandle: string | null;
  openViews: ViewRow[];
  activeViewId: string | null;
  selectedUri: string | null;
  dirty: boolean;
  dirtyBuffers: Record<string, HotExitDirty>;
  stale: Record<string, true>;
  error: string | null;
  toasts: string[];
  onDismissToast: (text: string) => void;
  activeWebview: WebviewDTO | null;
  saveArmed: boolean;
  onCloseDiff: () => void;
  onSelectPanel: (handle: string | null) => void;
  onSelectView: (viewType: string) => void;
  onCloseView: (viewType: string) => void;
  onOpenTab: (tab: Tab) => void;
  onCloseTab: (uri: string, isDirty: boolean) => void;
  onKeepEdits: (uri: string) => void;
  onReloadFromDisk: (uri: string) => void;
  onWelcomeOpenFile: () => void;
  onQuickOpen: () => void;
  onNewFile: () => void;
  onDirty: (dirty: boolean) => void;
  onText: (text: string, ack: SaveAck) => void;
  onBufferText: (uri: string, text: string, versionId: number) => void;
  onCursor: (line: number, col: number) => void;
  onSelection: (selection: RangeDTO, visibleRange?: RangeDTO) => void;
  onToggleBreakpoint: (line: number) => void;
  onFocusChange: (focused: boolean) => void;
  onReady: () => void;
  onOpenConflict: (entry: { uri: string; name: string }) => void;
};

export function EditorArea({
  tokens,
  monacoRef,
  tabs,
  diffName,
  webviewPanels,
  extPanelHandle,
  openViews,
  activeViewId,
  selectedUri,
  dirty,
  dirtyBuffers,
  stale,
  error,
  toasts,
  onDismissToast,
  activeWebview,
  saveArmed,
  onCloseDiff,
  onSelectPanel,
  onSelectView,
  onCloseView,
  onOpenTab,
  onCloseTab,
  onKeepEdits,
  onReloadFromDisk,
  onWelcomeOpenFile,
  onQuickOpen,
  onNewFile,
  onDirty,
  onText,
  onBufferText,
  onCursor,
  onSelection,
  onToggleBreakpoint,
  onFocusChange,
  onReady,
  onOpenConflict,
}: Props) {
  return (
    <View testID="part-editor" style={styles.editorCol}>
      {tabs.length || diffName || webviewPanels.length || openViews.length ? (
        <ScrollView horizontal style={[styles.tabBar, {backgroundColor: tokens.sidebar}]} contentContainerStyle={styles.tabRow}>
          {/* First, so the transient tab is on screen however many tabs are open. */}
          {diffName ? (
            <View style={[styles.tab, styles.tabActive]}>
              <Text style={[styles.tabLabel, styles.tabHit]} numberOfLines={1}>
                {diffName}
              </Text>
              <Pressable onPress={onCloseDiff} accessibilityLabel={`Close ${diffName}`} style={styles.tabClose}>
                <Icon name="close" size={16} color="#888888" />
              </Pressable>
            </View>
          ) : null}
          {webviewPanels.map((p) => (
            <View key={p.handle} style={[styles.tab, p.handle === extPanelHandle && styles.tabActive]}>
              <Pressable onPress={() => onSelectPanel(p.handle)} style={styles.tabHit}>
                <Text style={styles.tabLabel} numberOfLines={1}>
                  {p.title}
                </Text>
              </Pressable>
              <Pressable
                onPress={() => disposeExtWebviewPanel(p.handle)}
                accessibilityLabel={`Close ${p.title}`}
                style={styles.tabClose}
              >
                <Icon name="close" size={16} color="#888888" />
              </Pressable>
            </View>
          ))}
          {openViews.map((v) => (
            <View key={v.viewType} style={[styles.tab, v.viewType === activeViewId && styles.tabActive]}>
              <Pressable onPress={() => onSelectView(v.viewType)} accessibilityLabel={v.title} style={styles.tabHit}>
                <Text style={styles.tabLabel} numberOfLines={1}>
                  {v.title}
                </Text>
              </Pressable>
              <Pressable onPress={() => onCloseView(v.viewType)} accessibilityLabel={`Close ${v.title}`} style={styles.tabClose}>
                <Icon name="close" size={16} color="#888888" />
              </Pressable>
            </View>
          ))}
          {tabs.map((tab) => (
            <View key={tab.uri} style={[styles.tab, !diffName && !extPanelHandle && !activeViewId && tab.uri === selectedUri && styles.tabActive]}>
              <Pressable
                onPress={() => {
                  onSelectPanel(null);
                  onOpenTab(tab);
                }}
                style={styles.tabHit}
              >
                <Text style={styles.tabLabel} numberOfLines={1}>
                  {tab.name}
                  {(tab.uri === selectedUri ? dirty : !!dirtyBuffers[tab.uri]) ? ' •' : ''}
                </Text>
              </Pressable>
              <Pressable
                onPress={() =>
                  onCloseTab(tab.uri, tab.uri === selectedUri ? dirty : !!dirtyBuffers[tab.uri])
                }
                accessibilityLabel={`Close ${tab.name}`}
                style={styles.tabClose}
              >
                <Icon name="close" size={16} color="#888888" />
              </Pressable>
            </View>
          ))}
        </ScrollView>
      ) : null}
      {error ? <Text style={shared.err}>{error}</Text> : null}
      {selectedUri && stale[selectedUri] ? (
        <View testID="stale-banner" style={styles.banner}>
          <Text style={styles.bannerText}>This file changed on disk since your unsaved edits.</Text>
          <Pressable style={styles.bannerBtn} onPress={() => onKeepEdits(selectedUri)}>
            <Text style={styles.bannerBtnLabel}>Keep my edits</Text>
          </Pressable>
          <Pressable style={styles.bannerBtn} onPress={() => onReloadFromDisk(selectedUri)}>
            <Text style={styles.bannerBtnLabel}>Reload from disk</Text>
          </Pressable>
        </View>
      ) : null}
      <View style={styles.editor}>
        {/* Mounted for as long as the tab is open: hiding keeps the size, so the WebView keeps its state and layout. */}
        {openViews.map((v) => (
          <View
            key={v.viewType}
            testID={`view-layer-${v.viewType}`}
            style={v.viewType === activeViewId ? styles.viewShown : styles.viewHidden}
            pointerEvents={v.viewType === activeViewId ? 'auto' : 'none'}
            importantForAccessibility={v.viewType === activeViewId ? 'auto' : 'no-hide-descendants'}
          >
            <OpenViewContent view={v} onClose={() => onCloseView(v.viewType)} />
          </View>
        ))}
        <View
          testID="editor-main"
          style={activeViewId ? styles.viewHidden : styles.viewShown}
          pointerEvents={activeViewId ? 'none' : 'auto'}
          importantForAccessibility={activeViewId ? 'no-hide-descendants' : 'auto'}
        >
          {extPanelHandle ? (
            <ExtHostWebView handle={extPanelHandle} />
          ) : activeWebview ? (
            <ExtWebView dto={activeWebview} />
          ) : !selectedUri && !diffName ? (
            <WelcomeEditor
              onOpenFile={onWelcomeOpenFile}
              onQuickOpen={onQuickOpen}
              onNewFile={onNewFile}
            />
          ) : (
            <MonacoEditor
              ref={monacoRef}
              saveArmed={saveArmed}
              onDirty={onDirty}
              onText={onText}
              onBufferText={onBufferText}
              onCursor={onCursor}
              onSelection={onSelection}
              onComplete={(requestId, position) => {
                void completeItems(position).then((items) => {
                  monacoRef.current?.completions(items, requestId);
                });
              }}
              onToggleBreakpoint={onToggleBreakpoint}
              onFocusChange={onFocusChange}
              onReady={onReady}
            />
          )}
        </View>
      </View>
      <ToastStack toasts={toasts} onDismiss={onDismissToast} />
      <SyncConflictToast onOpen={onOpenConflict} />
    </View>
  );
}

const styles = StyleSheet.create({
  editorCol: { flex: 1, minWidth: 0 },
  banner: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: '#5a3e00',
  },
  bannerText: { color: '#fff', flexBasis: '100%' },
  bannerBtn: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, backgroundColor: '#007acc' },
  bannerBtnLabel: { color: '#fff', fontWeight: '600' },
  editor: { flex: 1, minWidth: 0 },
  viewShown: { flex: 1 },
  viewHidden: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: 0 },
  tabBar: {
    maxHeight: 40,
    backgroundColor: '#252526',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#111',
  },
  tabRow: { alignItems: 'center', paddingHorizontal: 4 },
  tab: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 36,
    paddingLeft: 10,
    marginRight: 4,
    backgroundColor: '#2d2d2d',
    borderRadius: 4,
  },
  tabActive: {
    backgroundColor: '#1e1e1e',
    borderColor: '#007acc',
    borderWidth: StyleSheet.hairlineWidth,
  },
  tabHit: { maxWidth: 140, minHeight: 36, justifyContent: 'center' },
  tabLabel: { color: '#ccc', fontSize: 13 },
  tabClose: { minWidth: 32, minHeight: 36, alignItems: 'center', justifyContent: 'center' },
});
