/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { useMemo, useRef, useState, type RefObject, type ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View, type HostInstance } from 'react-native';
import { Pressable } from '../Pressable';
import type { ChromeTokens } from '../../host/themes';
import type { ExtDiff } from '../../host/extDiffs';
import type { ExtWebviewDTO } from '../../host/extWebviews';
import type { HotExitDirty } from '../../host/hotExit';
import { completeItems } from '../../host/languageFeatures';
import type { WebviewDTO } from '../../host/webview';
import { DiffActions } from '../DiffActions';
import { ExtHostWebView, ExtWebView } from '../ExtWebView';
import { TAB_BAR_HEIGHT } from '../layout';
import { OpenViewContent, type ViewRow } from '../WebviewViewsPane';
import { FileIcon } from '../FileIcon';
import { Icon } from '../Icon';
import { HtmlPreview } from '../HtmlPreview';
import { ImagePreview, isPicture, type PictureInfo } from '../ImagePreview';
import { MarkdownPreview, usePreviewButton } from '../MarkdownPreview';
import { isPdfPreview, PdfPreview } from '../PdfPreview';
import type { RangeDTO, SaveAck } from '../monaco/protocol';
import { MonacoEditor, type MonacoHandle } from '../MonacoEditor';
import { SyncConflictToast } from '../SyncStatus';
import type { GroupId, Tab } from '../useEditorTabs';
import { WelcomeEditor } from '../WelcomeEditor';
import { useShared } from './styles';
import { ActionTray, useActionTray, type MenuItem } from './DropTray';
import {
  CLOSE_GROUP_WIDTH,
  CloseGroupButton,
  SecondStrip,
  SplitHandle,
  TAB_STRIP_HEIGHT,
  splitGeometry,
  stripFocus,
  type SplitUi,
} from './SplitEditor';
import { middleEllipsis, tabLabels } from './tabLabels';
import { hasPreview, isHtml, isSvg, tabKind, tabMenuItems } from './tabMenu';
import { ToastStack } from './ToastStack';
import { useChrome, type Chrome } from './useChrome';
import { useTabInSight } from './useTabInSight';

type Props = {
  tokens: ChromeTokens;
  monacoRef: RefObject<MonacoHandle | null>;
  tabs: Tab[];
  /** Opens counted per group, see useEditorTabs. */
  opened?: [number, number];
  /** Markdown and HTML tabs shown as a page, per group. */
  preview?: {
    on: [Record<string, true>, Record<string, true>];
    onShow: (uri: string, group: GroupId, on: boolean) => void;
    onOpenLink: (uri: string, group: GroupId) => void;
    onStuck: (tab: Tab, group: GroupId) => void;
    onBrowser: (tab: Tab) => void;
  };
  /** Pixel and file size of the picture a group shows, for the status bar; null when it shows none. */
  onPictureInfo?: (group: GroupId, info: PictureInfo | null) => void;
  /** The comparison on screen, from source control or from an extension. */
  diffName: string | null;
  /** Comparisons extensions opened; each keeps its tab until it is answered or closed. */
  extDiffs?: { list: ExtDiff[]; shownId?: string; onShow: (diff: ExtDiff) => void; onClose: (id: string) => void };
  webviewPanels: ExtWebviewDTO[];
  extPanelHandle: string | null;
  openViews: ViewRow[];
  activeViewId: string | null;
  selectedUri: string | null;
  dirty: boolean;
  dirtyBuffers: Record<string, HotExitDirty>;
  stale: Record<string, true>;
  pinned: Record<string, true>;
  error: string | null;
  toasts: string[];
  onDismissToast: (text: string) => void;
  activeWebview: WebviewDTO | null;
  onCloseDiff: () => void;
  onSelectPanel: (handle: string | null) => void;
  onSelectView: (viewType: string) => void;
  onCloseView: (viewType: string) => void;
  onClosePanel: (handle: string) => void;
  /** Code mode only: the second group, its drag handle and the Split Editor menu row. */
  splitUi?: SplitUi;
  onOpenTab: (tab: Tab, group?: GroupId) => void;
  onCloseTab: (uri: string, isDirty: boolean, group?: GroupId) => void;
  onCloseOthers: (uri: string, group?: GroupId) => void;
  onCloseToRight: (uri: string, group?: GroupId) => void;
  onTogglePin: (uri: string) => void;
  onCopyPath: (uri: string) => void;
  onRevealTab: (uri: string) => void;
  onKeepEdits: (uri: string) => void;
  onReloadFromDisk: (uri: string) => void;
  onWelcomeOpenFile: () => void;
  onQuickOpen: () => void;
  onNewFile: () => void;
  onDirty: (dirty: boolean, group?: GroupId) => void;
  onText: (text: string, ack: SaveAck) => void;
  onBufferText: (uri: string, text: string, versionId: number) => void;
  onSavedText?: (uri: string, text: string, versionId: number) => void;
  onCursor: (line: number, col: number, group?: GroupId) => void;
  onSelection: (selection: RangeDTO, visibleRange?: RangeDTO, group?: GroupId) => void;
  onToggleBreakpoint: (line: number, group?: GroupId) => void;
  onFocusChange: (focused: boolean, group?: GroupId) => void;
  onFocusGroup?: (group: GroupId) => void;
  onChord?: (chord: string) => boolean;
  chords?: string[];
  onReady: () => void;
  onOpenConflict: (entry: { uri: string; name: string }) => void;
  /** The Agents Window: no tab strip; `empty` covers the area when no session is open. */
  agents?: { empty: ReactNode | null };
};

const STALE_TEXT = 'This file changed on disk since your unsaved edits.';
/** The whole sentence and both buttons fit from here on. */
const WIDE_BANNER_DP = 600;
/** The buttons look small and still take a 48 dp finger. */
const BANNER_SLOP = { top: 10, bottom: 10 };

export function EditorArea({
  tokens,
  monacoRef,
  tabs,
  opened,
  preview,
  onPictureInfo,
  diffName,
  extDiffs,
  webviewPanels,
  extPanelHandle,
  openViews,
  activeViewId,
  selectedUri,
  dirty,
  dirtyBuffers,
  stale,
  pinned,
  error,
  toasts,
  onDismissToast,
  activeWebview,
  onCloseDiff,
  onSelectPanel,
  onSelectView,
  onCloseView,
  onClosePanel,
  splitUi,
  onOpenTab,
  onCloseTab,
  onCloseOthers,
  onCloseToRight,
  onTogglePin,
  onCopyPath,
  onRevealTab,
  onKeepEdits,
  onReloadFromDisk,
  onWelcomeOpenFile,
  onQuickOpen,
  onNewFile,
  onDirty,
  onText,
  onBufferText,
  onSavedText,
  onCursor,
  onSelection,
  onToggleBreakpoint,
  onFocusChange,
  onFocusGroup,
  onChord,
  chords,
  onReady,
  onOpenConflict,
  agents,
}: Props) {
  const menu = useActionTray();
  const shownExtDiff = extDiffs?.list.find((d) => d.id === extDiffs.shownId);
  const retained = webviewPanels.filter((p) => p.retain);
  const shownPanel = activeViewId ? null : extPanelHandle;
  const covered = !!agents?.empty || !!activeViewId || retained.some((p) => p.handle === shownPanel);
  const { zb } = useChrome();
  const shared = useShared();
  const styles = useMemo(() => makeStyles(tokens, zb), [tokens, zb]);
  const tabRefs = useRef<Record<string, HostInstance | null>>({});
  const labels = tabLabels(tabs);
  const isDirty = (uri: string) => (uri === selectedUri ? dirty : !!dirtyBuffers[uri]);
  const [areaWidth, setAreaWidth] = useState(0);
  const split = !!splitUi?.split;
  const geo = split && splitUi ? splitGeometry(splitUi.fraction, areaWidth) : null;
  const activeUri0 = split && splitUi ? splitUi.active[0] : selectedUri;
  const focus0 = split && splitUi ? stripFocus(tokens, splitUi.focused === 0) : null;
  const shownTab =
    shownExtDiff?.id ??
    (diffName ? 'diff' : activeViewId ? `view:${activeViewId}` : extPanelHandle ? `panel:${extPanelHandle}` : activeUri0);
  const fileShown = !agents && !activeViewId && !extPanelHandle && !diffName && !activeWebview;
  const shownFile = (group: GroupId): Tab | undefined => {
    const uri = group === 0 ? activeUri0 : splitUi?.active[1];
    return fileShown ? (group === 0 ? tabs : splitUi?.tabs1)?.find((t) => t.uri === uri) : undefined;
  };
  const pageTab = (group: GroupId): Tab | undefined => {
    const tab = shownFile(group);
    return tab && hasPreview(tab.name) ? tab : undefined;
  };
  const previewed = (uri: string, group: GroupId) => !!preview?.on[group][uri];
  const previewOf = (group: GroupId) => {
    const tab = preview && pageTab(group);
    return {
      on: tab ? previewed(tab.uri, group) : null,
      onPress: () => tab && preview.onShow(tab.uri, group, !previewed(tab.uri, group)),
    };
  };
  const preview0 = previewOf(0);
  const previewButton = usePreviewButton(preview0.on, preview0.onPress);
  const strip = useTabInSight(shownTab, opened?.[0], previewButton.inset, (key) => tabRefs.current[key]);
  const overGroup = (group: GroupId) => [styles.over, geo && (group === 0 ? { right: undefined, width: geo.first } : { left: geo.secondLeft })];
  const previewLayer = (group: GroupId) => {
    const picture = shownFile(group);
    if (picture && isPicture(picture.name)) {
      return (
        <View key={`${group}:${picture.uri}`} style={overGroup(group)}>
          <ImagePreview tab={picture} group={group} onInfo={(info) => onPictureInfo?.(group, info)} />
        </View>
      );
    }
    if (picture && isPdfPreview(picture.name)) {
      return (
        <View key={`${group}:${picture.uri}`} style={overGroup(group)}>
          <PdfPreview tab={picture} group={group} focused={!splitUi?.split || splitUi.focused === group} />
        </View>
      );
    }
    const tab = preview && pageTab(group);
    return tab && previewed(tab.uri, group) ? (
      <View key={`${group}:${tab.uri}`} style={overGroup(group)}>
        {isSvg(tab.name) ? (
          <ImagePreview tab={tab} group={group} onInfo={(info) => onPictureInfo?.(group, info)} />
        ) : isHtml(tab.name) ? (
          <HtmlPreview tab={tab} group={group} onOpenLink={(uri) => preview.onOpenLink(uri, group)} onStuck={() => preview.onStuck(tab, group)} />
        ) : (
          <MarkdownPreview tab={tab} group={group} onOpenLink={(uri) => preview.onOpenLink(uri, group)} onChord={onChord} />
        )}
      </View>
    ) : null;
  };
  const closeOnly = (onClose: () => void): MenuItem[] => tabMenuItems('other').map((label) => ({ label, onPress: onClose }));
  const fileItems = (tab: Tab, group: GroupId = 0): MenuItem[] => {
    const actions: Record<string, () => void> = {
      Close: () => onCloseTab(tab.uri, isDirty(tab.uri), group),
      'Close Others': () => onCloseOthers(tab.uri, group),
      'Close to the Right': () => onCloseToRight(tab.uri, group),
      'Keep Open': () => onTogglePin(tab.uri),
      'Split Editor': () => splitUi?.onSplitTab(tab.uri),
      'Open Preview': () => {
        onOpenTab(tab, group);
        preview?.onShow(tab.uri, group, true);
      },
      'Open Source File': () => preview?.onShow(tab.uri, group, false),
      'Open in External Browser': () => preview?.onBrowser(tab),
      'Copy Path': () => onCopyPath(tab.uri),
      'Reveal in Explorer': () => onRevealTab(tab.uri),
    };
    // A tab already in group 1 has nowhere to split to.
    const row = preview && hasPreview(tab.name) ? (previewed(tab.uri, group) ? 'Open Source File' : 'Open Preview') : undefined;
    return tabMenuItems(tabKind(tab.uri), !!splitUi && group === 0, row, !!preview && isHtml(tab.name)).map((label) => ({
      label,
      onPress: actions[label],
      checked: label === 'Keep Open' ? !!pinned[tab.uri] : undefined,
    }));
  };
  const menuProps = (key: string, items: MenuItem[]) => ({
    onLongPress: () => menu.open(tabRefs.current[key] ?? null, items),
    accessibilityActions: [{ name: 'tabMenu', label: 'Tab menu' }],
    onAccessibilityAction: () => menu.open(tabRefs.current[key] ?? null, items),
  });
  const tabRef = (key: string) => (node: HostInstance | null) => {
    tabRefs.current[key] = node;
  };
  return (
    <View testID="part-editor" style={styles.editorCol} onLayout={(e) => setAreaWidth(e.nativeEvent.layout.width)}>
      {!agents && (tabs.length || diffName || extDiffs?.list.length || webviewPanels.length || openViews.length) ? (
        <View
          testID="tab-strip-0"
          accessibilityState={focus0?.accessibilityState}
          style={[
            styles.tabBar,
            geo && {width: geo.first - CLOSE_GROUP_WIDTH, maxHeight: TAB_STRIP_HEIGHT, minHeight: TAB_STRIP_HEIGHT},
            focus0?.style,
          ]}
        >
          <View style={styles.tabScroll}>
            <ScrollView
              horizontal
              ref={strip}
              contentContainerStyle={[styles.tabRow, { paddingRight: 4 + previewButton.inset }]}
            >
              {/* First, so the transient tab is on screen however many tabs are open. */}
              {extDiffs?.list.map((d) => (
                <View key={d.id} ref={tabRef(d.id)} style={[styles.tab, d === shownExtDiff && styles.tabActive]}>
                  <Pressable
                    onPress={() => extDiffs.onShow(d)}
                    accessibilityLabel={d.title}
                    style={styles.tabHit}
                    {...menuProps(d.id, closeOnly(() => extDiffs.onClose(d.id)))}
                  >
                    <Text style={styles.tabLabel} numberOfLines={1}>
                      {middleEllipsis(d.title)}
                    </Text>
                  </Pressable>
                  <Pressable onPress={() => extDiffs.onClose(d.id)} accessibilityLabel={`Close ${d.title}`} style={styles.tabClose}>
                    <Icon name="close" size={zb(16)} color={tokens.iconMuted} />
                  </Pressable>
                </View>
              ))}
              {diffName && !shownExtDiff ? (
                <View ref={tabRef('diff')} style={[styles.tab, styles.tabActive]}>
                  <Pressable style={styles.tabHit} {...menuProps('diff', closeOnly(onCloseDiff))}>
                    <Text style={styles.tabLabel} numberOfLines={1}>
                      {middleEllipsis(diffName)}
                    </Text>
                  </Pressable>
                  <Pressable onPress={onCloseDiff} accessibilityLabel={`Close ${diffName}`} style={styles.tabClose}>
                    <Icon name="close" size={zb(16)} color={tokens.iconMuted} />
                  </Pressable>
                </View>
              ) : null}
              {webviewPanels.map((p) => (
                <View key={p.handle} ref={tabRef(`panel:${p.handle}`)} style={[styles.tab, p.handle === extPanelHandle && styles.tabActive]}>
                  <Pressable
                    onPress={() => onSelectPanel(p.handle)}
                    style={styles.tabHit}
                    {...menuProps(`panel:${p.handle}`, closeOnly(() => onClosePanel(p.handle)))}
                  >
                    <Text style={styles.tabLabel} numberOfLines={1}>
                      {middleEllipsis(p.title)}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => onClosePanel(p.handle)}
                    accessibilityLabel={`Close ${p.title}`}
                    style={styles.tabClose}
                  >
                    <Icon name="close" size={zb(16)} color={tokens.iconMuted} />
                  </Pressable>
                </View>
              ))}
              {openViews.map((v) => (
                <View key={v.viewType} ref={tabRef(`view:${v.viewType}`)} style={[styles.tab, v.viewType === activeViewId && styles.tabActive]}>
                  <Pressable
                    onPress={() => onSelectView(v.viewType)}
                    accessibilityLabel={v.title}
                    style={styles.tabHit}
                    {...menuProps(`view:${v.viewType}`, closeOnly(() => onCloseView(v.viewType)))}
                  >
                    <Text style={styles.tabLabel} numberOfLines={1}>
                      {middleEllipsis(v.title)}
                    </Text>
                  </Pressable>
                  <Pressable onPress={() => onCloseView(v.viewType)} accessibilityLabel={`Close ${v.title}`} style={styles.tabClose}>
                    <Icon name="close" size={zb(16)} color={tokens.iconMuted} />
                  </Pressable>
                </View>
              ))}
              {tabs.map((tab) => {
                const tabDirty = isDirty(tab.uri);
                const closeName = labels[tab.uri] !== middleEllipsis(tab.name) ? labels[tab.uri] : tab.name;
                return (
                  <View key={tab.uri} ref={tabRef(tab.uri)} style={[styles.tab, !diffName && !extPanelHandle && !activeViewId && tab.uri === activeUri0 && styles.tabActive]}>
                    <Pressable
                      onPress={() => {
                        onSelectPanel(null);
                        onOpenTab(tab, 0);
                      }}
                      accessibilityLabel={`${tab.name}${previewed(tab.uri, 0) ? ', preview' : ''}${tabDirty ? ', unsaved' : ''}`}
                      style={[styles.tabHit, styles.tabLabelRow]}
                      {...menuProps(tab.uri, fileItems(tab, 0))}
                    >
                      <FileIcon bar name={tab.name} />
                      <Text style={[styles.tabLabel, styles.tabLabelText, pinned[tab.uri] && styles.tabPinned]} numberOfLines={1}>
                        {labels[tab.uri]}
                      </Text>
                      {tabDirty ? <Text style={styles.tabLabel}> •</Text> : null}
                    </Pressable>
                    <Pressable
                      onPress={() => onCloseTab(tab.uri, tabDirty, 0)}
                      accessibilityLabel={`Close ${closeName}`}
                      style={styles.tabClose}
                    >
                      <Icon name="close" size={zb(16)} color={tokens.iconMuted} />
                    </Pressable>
                  </View>
                );
              })}
            </ScrollView>
            {previewButton.button}
          </View>
        </View>
      ) : null}
      {geo && splitUi ? (
        <>
          <View style={[styles.closeGroup0, { left: geo.first - CLOSE_GROUP_WIDTH }]}>
            <CloseGroupButton group={0} onPress={() => splitUi.onCloseGroup(0)} />
          </View>
          <SecondStrip
            tokens={tokens}
            left={geo.secondLeft}
            width={geo.secondWidth}
            tabs={splitUi.tabs1}
            labels={tabLabels(splitUi.tabs1)}
            activeUri={splitUi.active[1]}
            opened={opened?.[1]}
            focused={splitUi.focused === 1}
            pinned={pinned}
            isDirty={isDirty}
            isPreviewed={(uri) => previewed(uri, 1)}
            preview={previewOf(1)}
            onOpen={(tab) => {
              onSelectPanel(null);
              onOpenTab(tab, 1);
            }}
            onClose={(tab, tabDirty) => onCloseTab(tab.uri, tabDirty, 1)}
            onMenu={(tab, node) => menu.open(node, fileItems(tab, 1))}
            onCloseGroup={() => splitUi.onCloseGroup(1)}
          />
        </>
      ) : null}
      {error ? <Text style={shared.err}>{error}</Text> : null}
      {selectedUri && stale[selectedUri] ? (
        <View testID="stale-banner" style={styles.banner}>
          <Text style={styles.bannerText} numberOfLines={1} accessibilityLabel={STALE_TEXT}>
            {areaWidth >= WIDE_BANNER_DP ? STALE_TEXT : 'Changed on disk'}
          </Text>
          <Pressable style={styles.bannerBtn} hitSlop={BANNER_SLOP} onPress={() => onKeepEdits(selectedUri)}>
            <Text style={styles.bannerBtnLabel}>Keep my edits</Text>
          </Pressable>
          <Pressable style={styles.bannerBtn} hitSlop={BANNER_SLOP} accessibilityLabel="Reload from disk" onPress={() => onReloadFromDisk(selectedUri)}>
            <Text style={styles.bannerBtnLabel}>{areaWidth >= WIDE_BANNER_DP ? 'Reload from disk' : 'Reload'}</Text>
          </Pressable>
        </View>
      ) : null}
      {shownExtDiff ? <DiffActions key={shownExtDiff.id} uri={shownExtDiff.uri} /> : null}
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
            <OpenViewContent view={v} visible={v.viewType === activeViewId} onClose={() => onCloseView(v.viewType)} />
          </View>
        ))}
        {/* The same for a panel whose extension asked to keep it alive; other panels load when shown. */}
        {retained.map((p) => (
          <View
            key={p.handle}
            testID={`panel-layer-${p.handle}`}
            style={p.handle === shownPanel ? styles.viewShown : styles.viewHidden}
            pointerEvents={p.handle === shownPanel ? 'auto' : 'none'}
            importantForAccessibility={p.handle === shownPanel ? 'auto' : 'no-hide-descendants'}
          >
            <ExtHostWebView handle={p.handle} />
          </View>
        ))}
        {agents?.empty ? <View style={styles.viewShown}>{agents.empty}</View> : null}
        <View
          testID="editor-main"
          style={covered ? styles.viewHidden : styles.viewShown}
          pointerEvents={covered ? 'none' : 'auto'}
          importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'}
        >
          {extPanelHandle && !retained.some((p) => p.handle === extPanelHandle) ? (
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
              onDirty={onDirty}
              onText={onText}
              onBufferText={onBufferText}
              onSavedText={onSavedText}
              onCursor={onCursor}
              onSelection={onSelection}
              onComplete={(requestId, position) => {
                void completeItems(position).then((items) => {
                  monacoRef.current?.completions(items, requestId);
                });
              }}
              onToggleBreakpoint={onToggleBreakpoint}
              onFocusChange={onFocusChange}
              onFocusGroup={onFocusGroup}
              onChord={onChord}
              chords={chords}
              covered={([0, 1] as const).filter((group) => {
                const file = shownFile(group);
                return !!file && (isPicture(file.name) || isPdfPreview(file.name) || previewed(file.uri, group));
              })}
              onReady={onReady}
            />
          )}
        </View>
        {geo && splitUi && !activeViewId && !extPanelHandle && !activeWebview && !diffName ? (
          <SplitHandle first={geo.first} total={areaWidth} onFraction={splitUi.onFraction} />
        ) : null}
        {previewLayer(0)}
        {geo ? previewLayer(1) : null}
      </View>
      <ToastStack toasts={toasts} onDismiss={onDismissToast} />
      <SyncConflictToast onOpen={onOpenConflict} />
      <ActionTray tray={menu} label="Tab menu" />
    </View>
  );
}

// The tab strip keeps its height and tab sizes at every zoom level: only the labels and glyphs grow.
const makeStyles = (tokens: ChromeTokens, zb: Chrome['zb']) =>
  StyleSheet.create({
    editorCol: { flex: 1, minWidth: 0 },
    banner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 10,
      paddingVertical: 4,
      backgroundColor: tokens.bannerBg,
    },
    bannerText: { color: tokens.fg, flex: 1, fontSize: zb(13) },
    bannerBtn: { minHeight: 28, justifyContent: 'center', paddingHorizontal: 10, borderRadius: 4, backgroundColor: tokens.buttonBg },
    bannerBtnLabel: { color: tokens.buttonFg, fontSize: zb(12) },
    editor: { flex: 1, minWidth: 0 },
    closeGroup0: { position: 'absolute', top: 0 },
    viewShown: { flex: 1 },
    viewHidden: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: 0 },
    over: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
    tabScroll: { flex: 1, overflow: 'hidden' },
    tabBar: {
      flexDirection: 'row',
      maxHeight: TAB_BAR_HEIGHT,
      backgroundColor: tokens.tabBar,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: tokens.border,
    },
    tabRow: { alignItems: 'center', paddingHorizontal: 4 },
    tab: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: 36,
      paddingLeft: 10,
      marginRight: 4,
      backgroundColor: tokens.tabInactive,
      borderColor: tokens.tabBorder,
      borderWidth: StyleSheet.hairlineWidth,
      borderRadius: 4,
    },
    tabActive: {
      backgroundColor: tokens.tabActive,
      borderColor: tokens.accent,
    },
    tabHit: { maxWidth: 140, minHeight: 36, justifyContent: 'center' },
    tabLabelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', gap: 6, maxWidth: 162 },
    tabLabelText: { flexShrink: 1 },
    tabLabel: { color: tokens.tabFg, fontSize: zb(13) },
    tabPinned: { fontWeight: '700' },
    tabClose: { minWidth: 32, minHeight: 36, alignItems: 'center', justifyContent: 'center' },
  });
