/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { useReducer, useRef, useState } from 'react';
import {
  Animated,
  PanResponder,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type AccessibilityActionEvent,
  type HostInstance,
  type ScrollViewInstance,
} from 'react-native';
import { Pressable } from '../Pressable';
import type { DebugStoppedDTO } from '../../host/debug';
import type { FileEntryDTO } from '../../host/files';
import type { ScmChangeDTO, ScmStateDTO } from '../../host/scm';
import type { ChromeTokens } from '../../host/themes';
import { ExtensionsView } from '../ExtensionsView';
import { FileIcon } from '../FileIcon';
import { ExplorerActions, FileTree } from '../FileTree';
import { Icon } from '../Icon';
import { ACTIVITY_LABEL, type ActivityId } from '../layout';
import {
  SASH_GUTTER,
  SIDEBAR_MAX_FRACTION,
  SIDEBAR_MIN_WIDTH,
  clampSidebarWidth,
  rememberSidebarWidth,
  sessionSidebarWidth,
  stepWidth,
} from '../overlays/drawerGestures';
import { RemoteExplorer } from '../remote/RemoteExplorer';
import { ScmView } from '../ScmView';
import type { SearchHit } from '../searchHits';
import type { ExtWebviewDTO } from '../../host/extWebviews';
import { AgentPane } from '../AgentPane';
import { RestartExtHostAction, WebviewViewsPane, type ViewRow } from '../WebviewViewsPane';
import { useTreeLines } from '../useTreeLines';
import { ActionTray, useActionTray, type MenuItem } from './DropTray';
import { ExplorerSectionHeader, useExplorerSection } from './ExplorerSection';
import { useTreeDrag } from './treeDrag';
import { useShared } from './styles';
import { useChrome, useStyles, type Chrome } from './useChrome';
import { usePreviewed } from './PageLayers';
import { useTouched } from './useTouched';
import { TextInput } from '../TextInput';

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

const SIDEBAR_HEADER_HEIGHT = 48;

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
  /** The Explorer's current row. */
  currentUri: string | null;
  onNew: (kind: 'file' | 'folder') => void;
  onRefresh: () => void | Promise<void>;
  onCollapse: () => void;
  /** The Explorer context menu of a row in groups, shown on a long press. */
  explorerMenu?: (entry: FileEntryDTO, parentUri: string) => MenuItem[][];
  explorerRootUri?: string;
  /** A row dragged onto folder `dir`. */
  onMove?: (entry: FileEntryDTO, dir: string) => void;
  onClose: () => void;
  onOpenFile: (entry: FileEntryDTO) => void;
  onOpenDir: (entry: FileEntryDTO) => void;
  onOpenDiff: (change: ScmChangeDTO) => void;
  onOpenView: (view: ViewRow) => void;
  /** Open view tabs and the active one, for the Agent sessions list. */
  openViews: ViewRow[];
  activeViewId: string | null;
  onCloseView: (viewType: string) => void;
  webviewPanels: ExtWebviewDTO[];
  extPanelHandle: string | null;
  onSelectPanel: (handle: string) => void;
  /** Absent while the Agents Window is open. */
  onOpenAgentsWindow?: () => void;
  onSelectView: (viewType: string) => void;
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
  currentUri,
  onNew,
  onRefresh,
  onCollapse,
  explorerMenu,
  explorerRootUri,
  onMove,
  onClose,
  onOpenFile,
  onOpenDir,
  onOpenDiff,
  onOpenView,
  openViews,
  activeViewId,
  onCloseView,
  webviewPanels,
  extPanelHandle,
  onSelectPanel,
  onOpenAgentsWindow,
  onSelectView,
  onShowExtensions,
  onStatus,
}: Props) {
  const windowWidth = useWindowDimensions().width;
  const { z } = useChrome();
  const shared = useShared();
  const styles = useStyles(makeStyles);
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const width = dragWidth ?? sessionSidebarWidth(windowWidth);
  const live = useRef({ width, windowWidth });
  live.current = { width, windowWidth };
  const startWidth = useRef(0);
  const resizer = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        startWidth.current = live.current.width;
      },
      onPanResponderMove: (_e, g) =>
        setDragWidth(clampSidebarWidth(startWidth.current + g.dx, live.current.windowWidth)),
      onPanResponderEnd: (_e, g) => {
        rememberSidebarWidth(startWidth.current + g.dx, live.current.windowWidth);
        setDragWidth(null);
      },
    }),
  ).current;
  const onHandleAction = (event: AccessibilityActionEvent) => {
    const { actionName } = event.nativeEvent;
    if (actionName !== 'increment' && actionName !== 'decrement') {
      return;
    }
    const direction = actionName === 'increment' ? 1 : -1;
    rememberSidebarWidth(
      stepWidth(live.current.width, live.current.windowWidth, direction, clampSidebarWidth),
      live.current.windowWidth,
    );
    rerender();
  };

  const revealed = usePreviewed() ? null : revealUri;
  const section = useExplorerSection(revealed);
  const { touched, touch: handleTouch } = useTouched();
  const { lines, touch } = useTreeLines();
  const rowTray = useActionTray();
  const treeDrag = useTreeDrag({
    rootUri: explorerRootUri ?? '',
    onMove: (entry, dir) => onMove?.(entry, dir),
    onMenu: (entry, parentUri, row) =>
      rowTray.open(
        row as Parameters<typeof rowTray.open>[0],
        explorerMenu?.(entry, parentUri) ?? [],
      ),
  });
  const [refreshing, setRefreshing] = useState(false);
  const pullRefresh = () => {
    setRefreshing(true);
    void Promise.resolve(onRefresh()).finally(() => setRefreshing(false));
  };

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
          scrollRef.current?.scrollTo({ y: Math.max(0, y - z(44)), animated: true });
          onRevealed();
        },
        onRevealed,
      );
    });

  const pane = (
    <View
      testID="part-sidebar"
      pointerEvents={landscape && !sidebarOpen ? 'none' : 'auto'}
      style={[
        styles.sidebarPane,
        { backgroundColor: tokens.sidebar },
        styles.grow,
        landscape && (sidebarOpen ? { width } : styles.sidebarShut),
      ]}
    >
      <View style={styles.drawerHead}>
        <Text style={styles.drawerTitle} numberOfLines={1}>
          {ACTIVITY_LABEL[activeActivity]}
        </Text>
        {activeActivity === 'agent' ||
          activeActivity === 'webviews' ||
          activeActivity === 'extensions' ? (
          <>
            {activeActivity === 'agent' && onOpenAgentsWindow ? (
              <Pressable testID="open-agents-window" accessibilityRole="button" accessibilityLabel="Open Agents Window" style={[shared.iconBtn, styles.agentsWindow]} onPress={onOpenAgentsWindow}>
                <Icon name="multiple-windows" size={z(20)} />
              </Pressable>
            ) : null}
            <RestartExtHostAction />
          </>
        ) : null}
        <Pressable
          onPress={onClose}
          style={shared.iconBtn}
          accessibilityRole="button"
          accessibilityLabel={landscape ? 'Collapse sidebar' : 'Close sidebar'}
        >
          <Icon name={landscape ? 'chevron-left' : 'close'} size={z(24)} />
        </Pressable>
      </View>
      {activeActivity === 'explorer' && workspaceName ? (
        <ExplorerSectionHeader name={workspaceName} closed={section.closed} onToggle={() => section.close(!section.closed)}>
          <ExplorerActions
            onNew={(kind) => {
              section.close(false);
              onNew(kind);
            }}
            onRefresh={onRefresh}
            onCollapse={onCollapse}
          />
        </ExplorerSectionHeader>
      ) : null}
      {activeActivity === 'explorer' ? (
        <View
          ref={treeDrag.container}
          style={[styles.grow, treeDrag.overRoot && styles.rootTarget]}
          {...treeDrag.responder}
        >
          <ScrollView
            ref={scrollRef}
            {...touch}
            scrollEnabled={treeDrag.scrollEnabled}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={pullRefresh}
                enabled={treeDrag.scrollEnabled}
              />
            }
          >
            <View ref={contentRef}>
              {section.closed ? null : <FileTree
                lines={lines}
                entries={entries}
                expanded={expanded}
                childrenByUri={childrenByUri}
                onOpenFile={onOpenFile}
                onOpenDir={onOpenDir}
                revealUri={revealed}
                currentUri={currentUri}
                onReveal={scrollToRow}
                rootUri={explorerRootUri}
                onLongPress={explorerMenu ? treeDrag.hold : undefined}
                drag={explorerMenu ? treeDrag.drag : undefined}
              />}
            </View>
          </ScrollView>
          {treeDrag.dragging ? (
            <Animated.View
              pointerEvents="none"
              style={[
                styles.ghost,
                treeDrag.blocked && styles.ghostBlocked,
                { transform: treeDrag.ghost.getTranslateTransform() },
              ]}
            >
              {treeDrag.dragging.type === 'directory' ? <Icon name="folder" size={z(16)} /> : <FileIcon name={treeDrag.dragging.name} />}
              <Text style={styles.ghostText} numberOfLines={1}>
                {treeDrag.dragging.name}
              </Text>
            </Animated.View>
          ) : null}
          <ActionTray tray={rowTray} label="Explorer actions" />
        </View>
      ) : activeActivity === 'scm' ? (
        <ScmView scm={scm} onOpenDiff={onOpenDiff} onStatus={onStatus} />
      ) : activeActivity === 'search' ? (
        <View testID="activity-search" style={styles.placeholderBox}>
          <TextInput
            testID="search-query"
            value={search.query}
            onChangeText={search.onQuery}
            onSubmitEditing={search.onRun}
            placeholder="Search"
            accessibilityLabel="Search in files"
            placeholderTextColor={tokens.placeholder}
            style={shared.input}
          />
          <View style={shared.cardRow}>
            <Pressable
              onPress={search.onToggleCase}
              style={shared.cardBtn}
              accessibilityLabel="Match Case"
              accessibilityState={{ selected: search.matchCase }}
            >
              <Text style={shared.menuLabel}>{search.matchCase ? 'Aa · on' : 'Aa'}</Text>
            </Pressable>
            <Pressable
              onPress={search.onToggleRegex}
              style={shared.cardBtn}
              accessibilityLabel="Use Regular Expression"
              accessibilityState={{ selected: search.regex }}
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
                <View style={shared.fileRow}>
                  <FileIcon name={hit.name} />
                  <Text style={[shared.menuLabel, shared.fileName]}>
                    {hit.name}:{hit.line}
                  </Text>
                </View>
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
      ) : activeActivity === 'agent' ? (
        <AgentPane
          onOpen={onOpenView}
          onShowExtensions={onShowExtensions}
          openViews={openViews}
          activeViewId={activeViewId}
          onSelectView={onSelectView}
          onCloseView={onCloseView}
          webviewPanels={webviewPanels}
          extPanelHandle={extPanelHandle}
          onSelectPanel={onSelectPanel}
          onOpenFile={onOpenFile}
        />
      ) : activeActivity === 'remote' ? (
        <RemoteExplorer shown={sidebarOpen} onLeave={landscape ? undefined : onClose} />
      ) : activeActivity === 'webviews' ? (
        <WebviewViewsPane onOpen={onOpenView} onShowExtensions={onShowExtensions} />
      ) : (
        <ExtensionsView />
      )}
    </View>
  );

  if (!landscape) {
    return pane;
  }
  return (
    <View style={[styles.landscapeWrap, { width: sidebarOpen ? width + SASH_GUTTER : 0 }]}>
      {pane}
      {sidebarOpen ? (
        <View
          testID="sidebar-resize"
          accessibilityLabel="Resize sidebar"
          accessibilityRole="adjustable"
          accessibilityValue={{
            min: SIDEBAR_MIN_WIDTH,
            max: Math.floor(windowWidth * SIDEBAR_MAX_FRACTION),
            now: width,
          }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={onHandleAction}
          hitSlop={{ left: 16 }}
          style={styles.handle}
          {...handleTouch}
          {...resizer.panHandlers}
        >
          <View style={[styles.handleLine, touched && { backgroundColor: tokens.accent }]} />
        </View>
      ) : null}
    </View>
  );
}

const makeStyles = ({ tokens, z }: Chrome) =>
  StyleSheet.create({
    sidebarPane: { backgroundColor: tokens.sidebar, paddingTop: z(12), overflow: 'hidden' },
    agentsWindow: { minWidth: 48, minHeight: 48 },
    grow: { flex: 1 },
    // Sits above and left of the finger so the row under it stays visible.
    ghost: {
      position: 'absolute',
      top: -z(40),
      left: z(8),
      flexDirection: 'row',
      alignItems: 'center',
      gap: z(6),
      paddingHorizontal: z(10),
      paddingVertical: z(6),
      borderRadius: z(6),
      backgroundColor: tokens.menuTile,
      borderWidth: 1,
      borderColor: tokens.accent,
      elevation: 6,
    },
    ghostBlocked: { opacity: 0.4, borderColor: tokens.outline },
    rootTarget: { borderWidth: 1, borderColor: tokens.accent },
    ghostText: { color: tokens.menuFg, fontSize: z(13), maxWidth: z(200) },
    sidebarShut: { width: 0 },
    // flex: its parent is a column, and without a height the lists collapse.
    landscapeWrap: { flex: 1, zIndex: 1 },
    // shortcut: 28 dp touch target instead of 44 dp so the sash never covers editor or header controls; TalkBack users resize with the adjustable actions.
    handle: {
      position: 'absolute',
      top: z(SIDEBAR_HEADER_HEIGHT),
      bottom: 0,
      right: 0,
      width: SASH_GUTTER,
      alignItems: 'center',
    },
    handleLine: { width: 2, flex: 1, backgroundColor: tokens.grip },
    drawerHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    drawerTitle: {
      color: tokens.fg,
      fontWeight: '700',
      fontSize: z(14),
      paddingHorizontal: z(16),
      marginBottom: z(8),
      flex: 1,
    },
    placeholderBox: { flex: 1, paddingHorizontal: z(16), paddingTop: z(8) },
    placeholderText: { color: tokens.fgMuted, fontSize: z(15) },
    searchNote: { color: tokens.link, marginBottom: z(8), fontSize: z(14) },
    hitPreview: { color: tokens.fgMuted, fontSize: z(13) },
  });
