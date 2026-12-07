/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View, type HostInstance, type ScrollViewInstance } from 'react-native';
import type { DebugStoppedDTO } from '../../host/debug';
import type { FileEntryDTO } from '../../host/files';
import type { ScmChangeDTO, ScmStateDTO } from '../../host/scm';
import type { ChromeTokens } from '../../host/themes';
import { ExtensionsView } from '../ExtensionsView';
import { ExplorerActions, FileTree } from '../FileTree';
import { Icon } from '../Icon';
import { ACTIVITY_LABEL, type ActivityId } from '../layout';
import { ScmView } from '../ScmView';
import type { SearchHit } from '../searchHits';
import { RestartExtHostAction, WebviewViewsPane, type ViewRow } from '../WebviewViewsPane';
import { shared } from './styles';

export type SearchPaneState = {
  query: string;
  onQuery: (query: string) => void;
  matchCase: boolean;
  onToggleCase: () => void;
  regex: boolean;
  onToggleRegex: () => void;
  note: string;
  hits: SearchHit[];
  onRun: () => void;
  onOpenHit: (hit: SearchHit) => void;
};

type Props = {
  tokens: ChromeTokens;
  landscape: boolean;
  sidebarOpen: boolean;
  activeActivity: ActivityId;
  workspaceName: string | undefined;
  entries: FileEntryDTO[];
  expanded: Record<string, boolean>;
  childrenByUri: Record<string, FileEntryDTO[]>;
  scm: ScmStateDTO;
  search: SearchPaneState;
  debugStopped: DebugStoppedDTO | undefined;
  breakLines: number[];
  /** Explorer row to scroll to; `onRevealed` clears it. */
  revealUri: string | null;
  onRevealed: () => void;
  onNew: (kind: 'file' | 'folder') => void;
  onRefresh: () => void;
  onCollapse: () => void;
  onClose: () => void;
  onOpenFile: (entry: FileEntryDTO) => void;
  onOpenDir: (entry: FileEntryDTO) => void;
  onOpenDiff: (change: ScmChangeDTO) => void;
  onOpenView: (view: ViewRow) => void;
  onShowExtensions: () => void;
  onStatus: (message: string) => void;
};

export function SidebarPane({
  tokens,
  landscape,
  sidebarOpen,
  activeActivity,
  workspaceName,
  entries,
  expanded,
  childrenByUri,
  scm,
  search,
  debugStopped,
  breakLines,
  revealUri,
  onRevealed,
  onNew,
  onRefresh,
  onCollapse,
  onClose,
  onOpenFile,
  onOpenDir,
  onOpenDiff,
  onOpenView,
  onShowExtensions,
  onStatus,
}: Props) {
  const scrollRef = useRef<ScrollViewInstance>(null);
  const contentRef = useRef<HostInstance>(null);
  // A child ref attaches before its parent's, so the content view is only set on the next frame.
  const scrollToRow = (row: HostInstance) =>
    requestAnimationFrame(() => {
      if (!contentRef.current) {
        onRevealed();
        return;
      }
      row.measureLayout(
        contentRef.current,
        (_x, y) => {
          scrollRef.current?.scrollTo({ y: Math.max(0, y - 44), animated: true });
          onRevealed();
        },
        onRevealed,
      );
    });
  return (
    <View
      testID="part-sidebar"
      pointerEvents={landscape && !sidebarOpen ? 'none' : 'auto'}
      style={[
        styles.sidebarPane,
        {backgroundColor: tokens.sidebar},
        landscape
          ? sidebarOpen
            ? styles.sidebarLandscape
            : styles.sidebarShut
          : styles.sidebarPortrait,
      ]}
    >
      <View style={styles.drawerHead}>
        <Text style={styles.drawerTitle} numberOfLines={1}>
          {activeActivity === 'explorer'
            ? workspaceName ?? ACTIVITY_LABEL.explorer
            : ACTIVITY_LABEL[activeActivity]}
        </Text>
        {activeActivity === 'explorer' ? (
          <ExplorerActions onNew={onNew} onRefresh={onRefresh} onCollapse={onCollapse} />
        ) : activeActivity === 'webviews' || activeActivity === 'extensions' ? (
          <RestartExtHostAction />
        ) : null}
        <Pressable onPress={onClose} style={shared.iconBtn} accessibilityLabel="Close sidebar">
          <Icon name="close" />
        </Pressable>
      </View>
      {activeActivity === 'explorer' ? (
        <ScrollView ref={scrollRef}>
          <View ref={contentRef}>
            <FileTree
              entries={entries}
              expanded={expanded}
              childrenByUri={childrenByUri}
              onOpenFile={onOpenFile}
              onOpenDir={onOpenDir}
              revealUri={revealUri}
              onReveal={scrollToRow}
            />
          </View>
        </ScrollView>
      ) : activeActivity === 'scm' ? (
        <ScmView scm={scm} onOpenDiff={onOpenDiff} onStatus={onStatus} />
      ) : activeActivity === 'search' ? (
        <View testID="activity-search" style={styles.placeholderBox}>
          <TextInput
            testID="search-query"
            value={search.query}
            onChangeText={search.onQuery}
            onSubmitEditing={search.onRun}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="Search"
            placeholderTextColor="#777"
            style={shared.input}
          />
          <View style={shared.cardRow}>
            <Pressable
              onPress={search.onToggleCase}
              style={shared.cardBtn}
              accessibilityLabel="Match Case"
              accessibilityState={{selected: search.matchCase}}
            >
              <Text style={shared.menuLabel}>{search.matchCase ? 'Aa · on' : 'Aa'}</Text>
            </Pressable>
            <Pressable
              onPress={search.onToggleRegex}
              style={shared.cardBtn}
              accessibilityLabel="Use Regular Expression"
              accessibilityState={{selected: search.regex}}
            >
              <Text style={shared.menuLabel}>{search.regex ? '.* · on' : '.*'}</Text>
            </Pressable>
            <Pressable onPress={search.onRun} style={shared.cardBtn}>
              <Text style={shared.menuLabel}>Search</Text>
            </Pressable>
          </View>
          {search.note ? <Text style={styles.searchNote}>{search.note}</Text> : null}
          <ScrollView testID="search-hits" keyboardShouldPersistTaps="handled">
            {search.hits.map((hit) => (
              <Pressable
                key={`${hit.uri}:${hit.line}:${hit.preview}`}
                style={shared.menuRow}
                onPress={() => search.onOpenHit(hit)}
              >
                <Text style={shared.menuLabel}>
                  {hit.name}:{hit.line}
                </Text>
                <Text style={styles.hitPreview} numberOfLines={1}>
                  {hit.preview}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      ) : activeActivity === 'debug' ? (
        <ScrollView testID="activity-debug" style={styles.placeholderBox}>
          <Text style={styles.placeholderText}>
            {debugStopped
              ? `${debugStopped.reason} · line ${debugStopped.line}`
              : 'Use Run in the title bar. Continue/Stop appear while stopped.'}
          </Text>
          {breakLines.map((bp) => (
            <Text key={bp} style={styles.placeholderText}>
              ● {bp}
            </Text>
          ))}
        </ScrollView>
      ) : activeActivity === 'webviews' ? (
        <WebviewViewsPane onOpen={onOpenView} onShowExtensions={onShowExtensions} />
      ) : (
        <ExtensionsView />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  sidebarPane: { backgroundColor: '#252526', paddingTop: 12, overflow: 'hidden' },
  sidebarPortrait: { flex: 1 },
  sidebarLandscape: { width: '36%' },
  sidebarShut: { width: 0 },
  drawerHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  drawerTitle: {
    color: '#fff',
    fontWeight: '700',
    paddingHorizontal: 16,
    marginBottom: 8,
    flex: 1,
  },
  placeholderBox: {flex: 1, paddingHorizontal: 16, paddingTop: 8},
  placeholderText: {color: '#888', fontSize: 15},
  searchNote: { color: '#9cdcfe', marginBottom: 8 },
  hitPreview: { color: '#888', fontSize: 13 },
});
