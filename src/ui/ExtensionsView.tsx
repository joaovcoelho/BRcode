/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  EXTENSION_CODE_WARNING,
  installExtension,
  listExtensions,
  pickVsix,
  readInstalledInfo,
  readRowInfo,
  setEnablement,
  subscribeExtensions,
  uninstallExtension,
  type ExtensionDTO,
} from '../host/extensions';
import {
  checkUpdates,
  DEFAULT_REGISTRY,
  getMarketplaceDetail,
  installFromMarketplace,
  marketplaceConsent,
  registryUrl,
  searchMarketplace,
  setMarketplaceConsent,
  SORTS,
  subscribeConsent,
  type SortBy,
  type Consent,
  type MarketplaceDetail,
  type MarketplaceRow,
} from '../host/marketplace';
import { openExternal } from '../host/app';
import {
  COMPAT_NOTICE,
  AttentionCard,
  ExtensionDetail,
  hasRequests,
  UNVERIFIED_LINE,
  VerifiedBadge,
  formatCount,
} from './ExtensionDetail';
import { Icon } from './Icon';
import { useExtensionFocus } from '../services/extensionFocus';
import { usePanels } from '../services/panels';

/** Open VSX's own description (its README), trimmed. */
export const OPEN_VSX_ABOUT =
  'Open VSX is a vendor-neutral open-source alternative to the Visual Studio Marketplace. It provides a server application that manages VS Code extensions in a database, a web application similar to the VS Code Marketplace...';

/** `fraction` (0..1) draws a thin bar under a progress banner (marketplace downloads). */
type Banner = { kind: 'progress' | 'error' | 'info'; text: string; fraction?: number } | null;

/** The install-time warning for an extension with a `main` (TERMS.md section 4), plus a line for an unverified publisher. */
export function confirmCode(ext: ExtensionDTO, verified = true): Promise<boolean> {
  return new Promise((resolve) =>
    Alert.alert(
      `Install ${ext.name}?`,
      [verified ? '' : UNVERIFIED_LINE, EXTENSION_CODE_WARNING, COMPAT_NOTICE]
        .filter(Boolean)
        .join('\n\n'),
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Install', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    ),
  );
}

export function ExtensionsView(): React.JSX.Element {
  const [extensions, setExtensions] = useState<ExtensionDTO[]>(listExtensions);
  const [banner, setBanner] = useState<Banner>(null);
  const [tab, setTab] = useState<'installed' | 'marketplace'>('installed');
  const [consent, setConsent] = useState<Consent>(marketplaceConsent);
  const [updates, setUpdates] = useState<{ [id: string]: string }>({});
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<MarketplaceRow[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [shown, setShown] = useState({
    query: '',
    sortBy: 'relevance' as SortBy,
    order: 'desc' as 'asc' | 'desc',
  });
  // An append (next page) in flight; a replacement (search, sort) always runs and wins via `seq`.
  const loading = useRef(false);
  const seq = useRef(0);
  // Marketplace installs/updates in flight: a second tap on the same id is ignored.
  const inFlight = useRef(new Set<string>());
  const [busyIds, setBusyIds] = useState<string[]>([]);
  const [detail, setDetail] = useState<MarketplaceDetail | null>(null);
  const [localDetail, setLocalDetail] = useState<MarketplaceDetail | null>(null);
  // Anchored popups (sort menu, Open VSX balloon): anchor box in rootRef coordinates.
  const [popup, setPopup] = useState<null | { kind: 'sort' | 'about' | 'ext'; id?: string; at: Box }>(
    null,
  );
  const [filter, setFilter] = useState('');
  const [rootWidth, setRootWidth] = useState(320);
  const [rootHeight, setRootHeight] = useState(0);
  const rootRef = useRef<ViewRef>(null);
  const sortRef = useRef<ViewRef>(null);
  const infoRef = useRef<ViewRef>(null);

  useEffect(() => subscribeExtensions(() => setExtensions(listExtensions())), []);
  // The palette commands change consent while the view is open.
  useEffect(() => subscribeConsent(() => setConsent(marketplaceConsent())), []);
  // T4: the update check runs only here, when the view opens (or consent was just granted).
  useEffect(() => {
    if (consent === 'allow') {
      checkUpdates(listExtensions()).then(setUpdates, () => {});
    }
  }, [consent]);

  /** `current` false: a newer request superseded this one, so it leaves the banner alone. */
  const run = async (progress: string, job: () => Promise<string>, current = () => true) => {
    setBanner({ kind: 'progress', text: progress });
    try {
      const text = await job();
      if (current()) {
        setBanner({ kind: 'info', text });
      }
    } catch (err) {
      if (!current()) {
        return;
      }
      const code = (err as { code?: string }).code;
      setBanner(
        code === 'CANCELLED' || code === 'Cancelled'
          ? null
          : { kind: 'error', text: err instanceof Error ? err.message : String(err) },
      );
    }
  };

  const install = () =>
    run('Installing extension', async () => {
      const ext = await installExtension(await pickVsix(), confirmCode);
      return `Installed ${ext.name} ${ext.version}`;
    });

  const decide = async (value: 'allow' | 'deny') => {
    await setMarketplaceConsent(value);
    setConsent(value);
    setTab(value === 'deny' ? 'installed' : 'marketplace');
  };

  /** offset 0 replaces the list (new query or sort), otherwise appends the next page. */
  const load = async (offset: number, next = shown) => {
    if (offset && loading.current) {
      return;
    }
    const mine = ++seq.current;
    const current = () => mine === seq.current;
    loading.current = true;
    await run(offset ? 'Loading more' : 'Loading extensions', async () => {
      const page = await searchMarketplace(next.query, {
        offset,
        sortBy: next.sortBy,
        sortOrder: next.order,
      });
      if (!current()) {
        return '';
      }
      setShown(next);
      setTotal(page.total);
      setResults((prev) => {
        const base = offset ? prev : [];
        const have = new Set(base.map((r) => r.id));
        return base.concat(page.rows.filter((r) => !have.has(r.id)));
      });
      return '';
    }, current);
    if (current()) {
      loading.current = false;
    }
  };

  // The browse list (empty query) loads once the Marketplace tab is open with consent.
  const browsing = tab === 'marketplace' && consent === 'allow';
  useEffect(() => {
    if (browsing && total === null) {
      load(0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [browsing]);

  // The submitted text, not `query`: fast input (adb, IMEs) can submit before the last onChangeText.
  const search = (text: string) => load(0, { ...shown, query: text.trim() });

  const onScroll = (e: {
    nativeEvent: {
      contentOffset: { y: number };
      layoutMeasurement: { height: number };
      contentSize: { height: number };
    };
  }) => {
    const { contentOffset, layoutMeasurement, contentSize } = e.nativeEvent;
    const nearEnd = contentOffset.y + layoutMeasurement.height >= contentSize.height - 400;
    if (browsing && !detail && nearEnd && total !== null && results.length < total) {
      load(results.length);
    }
  };

  const open = (id: string) =>
    run(`Loading ${id}`, async () => {
      setDetail(await getMarketplaceDetail(id));
      return '';
    });

  const openInstalled = (ext: ExtensionDTO) =>
    run(`Loading ${ext.id}`, async () => {
      const info = await readInstalledInfo(ext);
      setLocalDetail({
        id: ext.id,
        name: ext.name,
        publisher: ext.id.split('.')[0],
        version: ext.version,
        description: info.description,
        readme: info.readme,
        downloads: 0,
        reviews: 0,
        verified: false,
        license: '',
      });
      return '';
    });

  // A request chip asked for this extension: its Installed row shows what it needs.
  const focusId = useExtensionFocus((s) => s.extensionId);
  const waiting = usePanels((s) => s.waiting);
  useEffect(() => {
    if (focusId) {
      useExtensionFocus.getState().focus(undefined);
      setTab('installed');
      setLocalDetail(null);
    }
  }, [focusId]);

  const installMarket = async (id: string) => {
    if (inFlight.current.has(id)) {
      return;
    }
    inFlight.current.add(id);
    setBusyIds([...inFlight.current]);
    await run(`Downloading ${id}`, async () => {
      const ext = await installFromMarketplace(id, confirmCode, (text, fraction) =>
        setBanner({ kind: 'progress', text, fraction }),
      );
      setUpdates(({ [id]: _done, ...rest }) => rest);
      return `Installed ${ext.name} ${ext.version}`;
    });
    inFlight.current.delete(id);
    setBusyIds([...inFlight.current]);
  };

  const uninstall = (ext: ExtensionDTO) =>
    run('Uninstalling', async () => {
      await uninstallExtension(ext.id);
      return `Uninstalled ${ext.name}`;
    });

  const toggle = (ext: ExtensionDTO) => {
    const enabled = ext.enablement === 'enabled';
    return run(enabled ? 'Disabling' : 'Enabling', async () => {
      await setEnablement(ext.id, enabled ? 'disabled' : 'enabled');
      return `${enabled ? 'Disabled' : 'Enabled'} ${ext.name}`;
    });
  };

  /** Opens at once (measuring is async), then moves next to the anchor. */
  const openPopup = (
    kind: 'sort' | 'about' | 'ext',
    anchor: React.RefObject<ViewRef | null>,
    id?: string,
  ) => {
    setPopup({ kind, id, at: { x: 0, y: 0, w: 0, h: 0 } });
    rootRef.current?.measureInWindow((rx, ry) =>
      anchor.current?.measureInWindow((x, y, w, h) =>
        setPopup((p) =>
          p && p.kind === kind && p.id === id ? { ...p, at: { x: x - rx, y: y - ry, w, h } } : p,
        ),
      ),
    );
  };

  /** Under the anchor, kept inside the view so the last rows do not push the menu off screen. */
  const menuAt = (at: Box, items: number) => ({
    top: Math.max(8, Math.min(at.y + at.h + 4, rootHeight - items * MENU_ITEM_H - 16)),
    left: Math.max(8, at.x + at.w - MENU_W),
  });

  const needle = filter.trim().toLowerCase();
  const visible = extensions.filter(
    (e) => e.name.toLowerCase().includes(needle) || e.id.toLowerCase().includes(needle),
  );
  const menuExt = popup?.kind === 'ext' ? extensions.find((e) => e.id === popup.id) : undefined;

  const sortLabel = SORTS.find((s) => s.id === shown.sortBy)?.label ?? 'Relevance';

  const tabButton = (id: 'installed' | 'marketplace', label: string) => (
    <Pressable
      key={id}
      style={[styles.tab, tab === id ? styles.tabOn : null]}
      accessibilityRole="tab"
      accessibilityLabel={`${label} tab`}
      accessibilityState={{ selected: tab === id }}
      onPress={() => {
        setTab(id);
        setLocalDetail(null);
      }}
    >
      <Text style={styles.label}>{label}</Text>
    </Pressable>
  );

  const installedOf = (id: string) =>
    extensions.find((e) => e.id.toLowerCase() === id.toLowerCase());

  const detailView = (d: MarketplaceDetail, local: boolean, close: () => void) => (
    <ExtensionDetail
      detail={d}
      local={local}
      installedVersion={installedOf(d.id)?.version}
      updateTo={updates[installedOf(d.id)?.id ?? '']}
      busy={busyIds.includes(d.id)}
      onBack={close}
      onInstall={() => installMarket(d.id)}
      onUninstall={() => {
        uninstall(installedOf(d.id)!);
        if (local) {
          close();
        }
      }}
    />
  );

  return (
    <View
      ref={rootRef}
      style={styles.root}
      onLayout={(e) => {
        setRootWidth(e.nativeEvent.layout.width);
        setRootHeight(e.nativeEvent.layout.height);
      }}
    >
      <ScrollView
        testID="activity-extensions"
        style={styles.box}
        keyboardShouldPersistTaps="handled"
        onScroll={onScroll}
        // A throttled onScroll can miss the end of a fling; these carry the final offset.
        onMomentumScrollEnd={onScroll}
        onScrollEndDrag={onScroll}
        scrollEventThrottle={250}
      >
        <View style={styles.tabs}>
          {tabButton('installed', 'Installed')}
          {consent === 'deny' ? null : tabButton('marketplace', 'Marketplace')}
        </View>
        {banner && banner.text ? (
          <View
            style={[
              styles.banner,
              banner.kind === 'error'
                ? styles.error
                : banner.kind === 'progress'
                ? styles.progress
                : null,
            ]}
          >
            <Text testID="extensions-banner" accessibilityLabel={banner.text} style={styles.bannerText}>
              {banner.text}
            </Text>
            {banner.kind === 'progress' && banner.fraction !== undefined ? (
              <View style={styles.track}>
                <View style={[styles.fill, { width: `${Math.round(banner.fraction * 100)}%` }]} />
              </View>
            ) : null}
          </View>
        ) : null}
        {tab === 'marketplace' && consent !== 'deny' ? (
          consent !== 'allow' ? (
            <View testID="marketplace-consent">
              <Text style={styles.label}>Connect to {registryUrl()}?</Text>
              <Text style={styles.muted}>
                BRcode works offline. Searching and installing extensions connects to this registry,
                only while you use this tab; installed extensions are checked for updates when this
                view opens. Asked once; change it later with the palette (Marketplace: Stay
                Offline).
              </Text>
              <View style={styles.actions}>
                <Pressable
                  style={styles.action}
                  accessibilityRole="button"
                  accessibilityLabel="Allow marketplace network access"
                  onPress={() => decide('allow')}
                >
                  <Text style={styles.actionText}>Allow</Text>
                </Pressable>
                <Pressable
                  style={styles.action}
                  accessibilityRole="button"
                  accessibilityLabel="Stay offline"
                  onPress={() => decide('deny')}
                >
                  <Text style={styles.actionText}>Stay offline</Text>
                </Pressable>
              </View>
            </View>
          ) : detail ? (
            detailView(detail, false, () => setDetail(null))
          ) : (
            <View>
              <View style={styles.rowHead}>
                <Text style={styles.title}>
                  {registryUrl() === DEFAULT_REGISTRY ? 'Open VSX' : registryUrl()}
                </Text>
                {registryUrl() === DEFAULT_REGISTRY ? (
                  <Pressable
                    ref={infoRef}
                    style={styles.iconButton}
                    accessibilityRole="button"
                    accessibilityLabel="About Open VSX"
                    onPress={() => openPopup('about', infoRef)}
                  >
                    <Icon name="info" size={18} color={MUTED} />
                  </Pressable>
                ) : null}
              </View>
              <TextInput
                testID="marketplace-search"
                accessibilityLabel="Search Open VSX"
                style={styles.input}
                value={query}
                onChangeText={setQuery}
                onSubmitEditing={(e) => search(e.nativeEvent.text ?? query)}
                placeholder="Search Open VSX"
                placeholderTextColor="#888"
                returnKeyType="search"
                autoCapitalize="none"
                autoCorrect={false}
              />
              <Text testID="compat-notice" style={styles.notice}>
                {COMPAT_NOTICE}
              </Text>
              <View style={styles.sortLine}>
                <Text testID="marketplace-count" style={[styles.muted, styles.grow]}>
                  {total === null
                    ? ''
                    : `${shown.query ? `"${shown.query}": ` : 'All extensions: '}${thousands(
                        total,
                      )} extensions found`}
                </Text>
                <Pressable
                  ref={sortRef}
                  hitSlop={SLOP}
                  style={styles.sortButton}
                  accessibilityRole="button"
                  accessibilityLabel={`Sort by ${sortLabel}`}
                  onPress={() => openPopup('sort', sortRef)}
                >
                  <Text style={styles.desc}>Sort by </Text>
                  <Text style={styles.descStrong}>{sortLabel}</Text>
                  <Icon name="chevron-down" size={14} color={MUTED} />
                </Pressable>
                <Pressable
                  hitSlop={SLOP}
                  style={styles.sortButton}
                  accessibilityRole="button"
                  accessibilityLabel={`Sort order ${
                    shown.order === 'desc' ? 'descending' : 'ascending'
                  }`}
                  onPress={() =>
                    load(0, { ...shown, order: shown.order === 'desc' ? 'asc' : 'desc' })
                  }
                >
                  <Icon
                    name={shown.order === 'desc' ? 'arrow-down' : 'arrow-up'}
                    size={16}
                    color={MUTED}
                  />
                </Pressable>
              </View>
              {results.map((row) => (
                <Pressable
                  key={row.id}
                  testID={`market-${row.id}`}
                  style={styles.item}
                  accessibilityRole="button"
                  accessibilityLabel={`Open ${row.id}`}
                  onPress={() => open(row.id)}
                >
                  <View style={styles.rowHead}>
                    {row.iconUrl ? (
                      <Image source={{ uri: row.iconUrl }} style={styles.icon} />
                    ) : null}
                    <Text style={styles.label}>
                      {row.name} {row.version}
                    </Text>
                  </View>
                  <Text style={styles.muted}>
                    {row.publisher} · {formatCount(row.downloads)} downloads
                    {row.rating !== undefined
                      ? ` · rated ${row.rating.toFixed(1)} (${row.reviews})`
                      : ''}
                  </Text>
                  <VerifiedBadge verified={row.verified} />
                </Pressable>
              ))}
            </View>
          )
        ) : localDetail ? (
          detailView(localDetail, true, () => setLocalDetail(null))
        ) : (
          <View>
            <AttentionCard />
            <View style={styles.rowHead}>
              <TextInput
                testID="installed-filter"
                accessibilityLabel="Filter installed extensions"
                style={[styles.input, styles.grow]}
                value={filter}
                onChangeText={setFilter}
                placeholder="Filter installed extensions"
                placeholderTextColor="#888"
                autoCapitalize="none"
                autoCorrect={false}
              />
              <Pressable
                testID="install-vsix"
                style={styles.iconButton}
                onPress={install}
                accessibilityRole="button"
                accessibilityLabel="Install from VSIX"
              >
                <Icon name="add" size={20} color={MUTED} />
              </Pressable>
            </View>
            {consent === 'deny' ? (
              <Pressable
                style={styles.row}
                accessibilityRole="button"
                accessibilityLabel="Allow online search"
                onPress={() => decide('allow')}
              >
                <Text style={styles.link}>Allow online search (Open VSX)</Text>
              </Pressable>
            ) : null}
            {visible.length === 0 ? (
              <Text style={styles.muted}>
                {extensions.length === 0 ? 'No extensions' : 'No matching extensions'}
              </Text>
            ) : null}
            {visible.map((ext) => (
              <InstalledRow
                key={ext.id}
                ext={ext}
                updateTo={updates[ext.id]}
                busy={busyIds.includes(ext.id)}
                attention={hasRequests(ext.id, waiting)}
                onOpen={() => openInstalled(ext)}
                onUpdate={() => installMarket(ext.id)}
                onMore={(anchor) => openPopup('ext', anchor, ext.id)}
              />
            ))}
          </View>
        )}
      </ScrollView>
      {popup ? (
        <Pressable
          testID="popup-layer"
          style={StyleSheet.absoluteFill}
          accessibilityRole="button"
          accessibilityLabel="Close popup"
          onPress={() => setPopup(null)}
        >
          {popup.kind === 'ext' ? (
            menuExt ? (
              <View
                testID="extension-menu"
                onStartShouldSetResponder={() => true}
                style={[styles.menu, menuAt(popup.at, 2)]}
              >
                {[
                  menuExt.enablement === 'enabled' ? 'Disable' : 'Enable',
                  'Uninstall',
                ].map((action) => (
                  <Pressable
                    key={action}
                    style={styles.menuItem}
                    accessibilityRole="button"
                    accessibilityLabel={`${action} ${menuExt.id}`}
                    onPress={() => {
                      setPopup(null);
                      if (action === 'Uninstall') {
                        uninstall(menuExt);
                      } else {
                        toggle(menuExt);
                      }
                    }}
                  >
                    <Text style={styles.menuText}>{action}</Text>
                  </Pressable>
                ))}
              </View>
            ) : null
          ) : popup.kind === 'sort' ? (
            <View
              testID="sort-menu"
              onStartShouldSetResponder={() => true}
              style={[styles.menu, menuAt(popup.at, SORTS.length)]}
            >
              {SORTS.map((sort) => (
                <Pressable
                  key={sort.id}
                  style={styles.menuItem}
                  accessibilityRole="button"
                  accessibilityLabel={`Sort option ${sort.label}`}
                  accessibilityState={{ selected: shown.sortBy === sort.id }}
                  onPress={() => {
                    setPopup(null);
                    load(0, { ...shown, sortBy: sort.id });
                  }}
                >
                  <View style={styles.check}>
                    {shown.sortBy === sort.id ? <Icon name="check" size={14} /> : null}
                  </View>
                  <Text style={styles.menuText}>{sort.label}</Text>
                </Pressable>
              ))}
            </View>
          ) : (
            <Balloon at={popup.at} width={Math.min(300, rootWidth - 16)} rootWidth={rootWidth} />
          )}
        </Pressable>
      ) : null}
    </View>
  );
}

type Box = { x: number; y: number; w: number; h: number };
type ViewRef = React.ComponentRef<typeof View>;

/** The Open VSX info balloon under the (i), its pointer aimed at the icon. */
function Balloon({ at, width, rootWidth }: { at: Box; width: number; rootWidth: number }) {
  const left = Math.min(Math.max(8, at.x + at.w / 2 - 24), rootWidth - width - 8);
  return (
    <View
      testID="openvsx-info"
      onStartShouldSetResponder={() => true}
      style={[styles.balloon, { top: at.y + at.h + 8, left, width }]}
    >
      <View style={[styles.pointer, { left: Math.max(8, at.x + at.w / 2 - left - 6) }]} />
      <Text style={styles.muted}>{OPEN_VSX_ABOUT}</Text>
      <Pressable
        hitSlop={SLOP}
        style={styles.balloonLink}
        accessibilityRole="link"
        accessibilityLabel="Open open-vsx.org in the browser"
        onPress={() => openExternal(DEFAULT_REGISTRY).catch(() => {})}
      >
        <Text style={styles.link}>{DEFAULT_REGISTRY}</Text>
      </Pressable>
    </View>
  );
}

/** One Installed row: icon, name, description, publisher and version; Update pill and a menu button. */
function InstalledRow(props: {
  ext: ExtensionDTO;
  updateTo?: string;
  busy: boolean;
  attention: boolean;
  onOpen: () => void;
  onUpdate: () => void;
  onMore: (anchor: React.RefObject<ViewRef | null>) => void;
}) {
  const { ext, updateTo, busy } = props;
  const [info, setInfo] = useState({ description: '', icon: '' });
  const [iconFailed, setIconFailed] = useState(false);
  const moreRef = useRef<ViewRef>(null);
  const enabled = ext.enablement === 'enabled';

  useEffect(() => {
    let live = true;
    setIconFailed(false);
    readRowInfo(ext).then(
      (next) => live && setInfo(next),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [ext]);

  return (
    <View
      testID={`extension-${ext.id}`}
      style={[styles.extRow, enabled ? null : styles.extOff]}
    >
      <Pressable
        style={styles.extMain}
        accessibilityRole="button"
        accessibilityLabel={ext.name}
        onPress={props.onOpen}
      >
        {info.icon && !iconFailed ? (
          <Image
            source={{ uri: info.icon }}
            style={styles.extIcon}
            onError={() => setIconFailed(true)}
          />
        ) : (
          <View style={[styles.extIcon, styles.extPlaceholder]}>
            <Text style={styles.label}>{ext.name.charAt(0).toUpperCase()}</Text>
          </View>
        )}
        <View style={styles.grow}>
          <Text numberOfLines={1} style={styles.extName}>
            {ext.name}
          </Text>
          {info.description ? (
            <Text numberOfLines={1} style={styles.desc}>
              {info.description}
            </Text>
          ) : null}
          <View style={styles.rowHead}>
            <Text numberOfLines={1} style={[styles.desc, styles.shrink]}>
              {ext.id.split('.')[0]} · v{ext.version}
            </Text>
            {enabled ? null : <Text style={styles.tag}>Disabled</Text>}
            {props.attention ? <Text style={styles.tagWarn}>Needs attention</Text> : null}
          </View>
        </View>
      </Pressable>
      {updateTo ? (
        <Pressable
          hitSlop={SLOP}
          style={styles.pill}
          accessibilityRole="button"
          accessibilityLabel={`Update ${ext.id} to ${updateTo}`}
          disabled={busy}
          accessibilityState={{ disabled: busy }}
          onPress={props.onUpdate}
        >
          <Text style={styles.pillText}>Update</Text>
        </Pressable>
      ) : null}
      <Pressable
        ref={moreRef}
        style={styles.iconButton}
        accessibilityRole="button"
        accessibilityLabel={`More actions for ${ext.name}`}
        onPress={() => props.onMore(moreRef)}
      >
        <Icon name="kebab-vertical" size={18} color={MUTED} />
      </Pressable>
    </View>
  );
}

const MUTED = '#9d9d9d';
const MENU_W = 180;
const MENU_ITEM_H = 44;
const SLOP = { top: 14, bottom: 14, left: 14, right: 14 };

const styles = StyleSheet.create({
  box: { flex: 1, paddingHorizontal: 16, paddingTop: 8 },
  row: { minHeight: 44, justifyContent: 'center' },
  label: { color: '#eee', fontSize: 16 },
  muted: { color: '#888', fontSize: 14 },
  banner: { backgroundColor: '#2d2d30', padding: 8, marginVertical: 4 },
  bannerText: { color: '#eee' },
  progress: { backgroundColor: '#007acc' },
  error: { backgroundColor: '#5a1d1d' },
  track: { height: 4, marginTop: 8, borderRadius: 2, backgroundColor: 'rgba(0,0,0,0.35)' },
  fill: { height: 4, borderRadius: 2, backgroundColor: '#fff' },
  item: {
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#333',
  },
  actions: { flexDirection: 'row', gap: 8, marginTop: 4 },
  action: {
    minHeight: 44,
    minWidth: 88,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#3a3d41',
  },
  actionText: { color: '#eee', fontSize: 15 },
  link: { color: '#3794ff', fontSize: 16 },
  root: { flex: 1 },
  grow: { flex: 1 },
  sortLine: { flexDirection: 'row', alignItems: 'center', gap: 8, marginVertical: 6 },
  sortButton: { flexDirection: 'row', alignItems: 'center', minHeight: 24 },
  desc: { color: MUTED, fontSize: 13 },
  descStrong: { color: '#cccccc', fontSize: 13, marginRight: 2 },
  menu: {
    position: 'absolute',
    width: MENU_W,
    backgroundColor: '#252526',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#454545',
    paddingVertical: 4,
    elevation: 8,
  },
  menuItem: { flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingHorizontal: 8 },
  check: { width: 22 },
  menuText: { color: '#cccccc', fontSize: 14 },
  balloon: {
    position: 'absolute',
    backgroundColor: '#252526',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#454545',
    padding: 10,
    elevation: 8,
  },
  pointer: {
    position: 'absolute',
    top: -6,
    width: 12,
    height: 12,
    backgroundColor: '#252526',
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: '#454545',
    transform: [{ rotate: '45deg' }],
  },
  balloonLink: { marginTop: 6, alignSelf: 'flex-start' },
  title: { color: '#eee', fontSize: 18, fontWeight: '600' },
  iconButton: { minWidth: 44, minHeight: 44, justifyContent: 'center', alignItems: 'center' },
  notice: { color: '#cca700', fontSize: 13, marginVertical: 4 },
  tabs: { flexDirection: 'row', gap: 8, marginBottom: 4 },
  tab: {
    minHeight: 44,
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  tabOn: { borderBottomColor: '#007acc' },
  input: {
    minHeight: 44,
    color: '#eee',
    backgroundColor: '#3c3c3c',
    paddingHorizontal: 8,
    fontSize: 16,
    marginVertical: 4,
  },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  icon: { width: 32, height: 32 },
  shrink: { flexShrink: 1 },
  extRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 64,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#333',
  },
  extOff: { opacity: 0.55 },
  extMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64 },
  extIcon: { width: 40, height: 40, borderRadius: 4 },
  extPlaceholder: { backgroundColor: '#3a3d41', justifyContent: 'center', alignItems: 'center' },
  extName: { color: '#eee', fontSize: 15, fontWeight: '600' },
  tag: { color: '#ccc', fontSize: 11, backgroundColor: '#3a3d41', paddingHorizontal: 4 },
  tagWarn: { color: '#cca700', fontSize: 11 },
  pill: {
    minHeight: 28,
    paddingHorizontal: 12,
    justifyContent: 'center',
    backgroundColor: '#007acc',
    borderRadius: 14,
  },
  pillText: { color: '#fff', fontSize: 13 },
});

function thousands(n: number): string {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}
