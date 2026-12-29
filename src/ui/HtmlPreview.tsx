/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useEffect, useRef, useState} from 'react';
import {AppState, StyleSheet, Text, View} from 'react-native';
import {WebView} from 'react-native-webview';
import NativeBRCoreApp from '../../specs/NativeBRCoreApp';
import {asFileUri, posixRootPath, toAbs} from '../core/files';
import {openExternal} from '../host/app';
import {onExtHostStatus, setWorkspaceTrust} from '../host/extHost';
import {allowPageScripts, hasScripts, newPageAddress, onPageScripts, pageAddress, pageScripts, revokePageScripts, type AllowedPage} from '../host/pageScripts';
import {getWorkspaceIdentity, toFileUri} from '../host/workspace';
import {useLiveText} from './MarkdownPreview';
import {CardModal} from './overlays/CardModal';
import {Pressable} from './Pressable';
import {useShared} from './shell/styles';
import {useChrome} from './shell/useChrome';
import type {GroupId, Tab} from './useEditorTabs';

const AnyWebView = WebView as unknown as React.ComponentType<Record<string, unknown>>;

const OUTSIDE = 'Only a file of the opened folder can be previewed.';
export const SCRIPT_WARNING =
  'This page wants to run code. It can read the files of this project folder and send them to the internet. ' +
  'You are responsible for what it does. Allow it only if you trust where it came from.';
export const SCRIPT_NOTE = 'BRcode asks once for this file, also when the file changes later. You can take this back in Settings.';
const BAR = {
  allowed: ['Scripts are allowed for this page.', 'Revoke'],
  off: ['Scripts are off in this page.', 'Allow...'],
  restricted: ['Scripts are off because this folder is in restricted mode.', 'Trust this folder'],
} as const;
/** Nothing tells the app that one file changed, so the files a page uses are asked. */
const POLL_MS = 1000;
/** Typing beside the page must not load it with every letter. */
const TYPING_MS = 300;

/** The folder and the path in it of a file that can be a page; null for a file outside the opened folder. */
export function pageOf(uri: string): AllowedPage | null {
  const identity = getWorkspaceIdentity();
  if (!identity) {
    return null;
  }
  const folder = posixRootPath(identity);
  const abs = toAbs(toFileUri(uri));
  return abs.startsWith(`${folder}/`) ? {root: identity.posixRoot, project: identity.folders[0]?.name ?? '', file: abs.slice(folder.length + 1)} : null;
}

/** The address of a page without scripts, kept while its tab is open: the scroll place belongs to it. */
const quietAddresses = new WeakMap<Tab, string>();
function quietAddress(tab: Tab): string {
  const address = quietAddresses.get(tab) ?? newPageAddress();
  quietAddresses.set(tab, address);
  return address;
}

type Props = {
  tab: Tab;
  group: GroupId;
  onOpenLink: (uri: string) => void;
  /** The page froze and was ended: its text shows instead. */
  onStuck: () => void;
};

/** An HTML tab as a page. Mount it with the tab's uri as key. */
export function HtmlPreview({tab, group, onOpenLink, onStuck}: Props) {
  const {tokens, zb} = useChrome();
  const page = pageOf(tab.uri);
  const [, redraw] = useState(0);
  const [asking, setAsking] = useState(false);
  const [version, setVersion] = useState(0);
  const text = useLiveText(tab.uri, version);
  useEffect(() => {
    const again = () => redraw(n => n + 1);
    const offs = [onPageScripts(again), onExtHostStatus(again)];
    return () => offs.forEach(off => off());
  }, []);
  if (!page) {
    return (
      <View testID={`html-preview-${group}`} style={[styles.fill, styles.center, {backgroundColor: tokens.bg}]}>
        <Text style={{color: tokens.fg, fontSize: zb(14)}}>{OUTSIDE}</Text>
      </View>
    );
  }
  const state = pageScripts(page.root, page.file);
  const host = pageAddress(page.root, page.file) ?? quietAddress(tab);
  const [message, action] = BAR[state];
  const act = {
    allowed: () => void revokePageScripts(page),
    off: () => setAsking(true),
    restricted: () => void setWorkspaceTrust(true).then(() => redraw(n => n + 1)),
  }[state];
  return (
    <View testID={`html-preview-${group}`} style={[styles.fill, {backgroundColor: tokens.bg}]}>
      {text !== null && hasScripts(text) ? (
        <View testID="page-scripts-bar" style={[styles.bar, {backgroundColor: tokens.bannerBg}]}>
          <Text style={[styles.barText, {color: tokens.fg, fontSize: zb(13)}]}>{message}</Text>
          <Pressable
            onPress={act}
            hitSlop={{top: 10, bottom: 10}}
            accessibilityRole="button"
            accessibilityLabel={action}
            style={[styles.barButton, {backgroundColor: tokens.buttonBg}]}
          >
            <Text style={{color: tokens.buttonFg, fontSize: zb(12)}}>{action}</Text>
          </Pressable>
        </View>
      ) : null}
      {text === null ? null : (
        <Page
          key={host}
          host={host}
          page={page}
          text={text}
          scripts={state === 'allowed'}
          name={tab.name}
          onChanged={() => setVersion(n => n + 1)}
          onOpenLink={onOpenLink}
          onStuck={onStuck}
        />
      )}
      <ScriptQuestion page={asking ? page : null} onClose={() => setAsking(false)} />
    </View>
  );
}

function Page(props: {
  host: string;
  page: AllowedPage;
  text: string;
  scripts: boolean;
  name: string;
  onChanged: () => void;
  onOpenLink: (uri: string) => void;
  onStuck: () => void;
}) {
  const {host, page, text, scripts} = props;
  const folder = posixRootPath({posixRoot: page.root});
  const web = useRef<{reload: () => void; requestFocus?: () => void} | null>(null);
  const [registered, setRegistered] = useState(false);
  // A web page has its own colours, white when it sets none: it stays hidden until it draws, so nothing flashes.
  const [drawn, setDrawn] = useState(false);
  const shownText = useRef<string | null>(null);
  const changed = useRef(props.onChanged);
  changed.current = props.onChanged;

  useEffect(() => {
    const load = () => {
      NativeBRCoreApp.registerPage(host, folder, page.file, text, scripts);
      if (shownText.current === null) {
        setRegistered(true);
      } else {
        web.current?.reload();
      }
      shownText.current = text;
    };
    if (shownText.current === null) {
      load();
      return;
    }
    if (shownText.current === text) {
      return;
    }
    const timer = setTimeout(load, TYPING_MS);
    return () => clearTimeout(timer);
  }, [host, folder, page.file, text, scripts]);

  useEffect(() => {
    let was: string[] = [];
    const timer = setInterval(() => {
      if (AppState.currentState === 'background') {
        return;
      }
      const now = NativeBRCoreApp.pageStamp(host).split('|');
      // A page that asks for one more file adds a line; a file that changed replaces one.
      if (was.some(line => line && !now.includes(line))) {
        web.current?.reload();
        changed.current();
      }
      was = now;
    }, POLL_MS);
    return () => {
      clearInterval(timer);
      NativeBRCoreApp.unregisterPage(host);
    };
  }, [host]);

  useEffect(() => {
    if (!scripts && hasScripts(text)) {
      console.warn(`BRcode: scripts are off in ${page.file}. The user can allow them in BRcode: tap "${BAR[pageScripts(page.root, page.file)][1]}" above the page.`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per page, not per letter
  }, [scripts]);

  const follow = (url: string) => {
    if (url.startsWith(`https://${host}/`)) {
      try {
        props.onOpenLink(asFileUri(folder + decodeURIComponent(url.slice(`https://${host}`.length).split(/[?#]/)[0])));
      } catch {
        // not an address of a file
      }
    } else if (/^https?:/i.test(url)) {
      openExternal(url).catch(() => {});
    }
  };

  return registered ? (
    <AnyWebView
      ref={web}
      testID="html-page"
      accessibilityLabel={`Page ${props.name}`}
      style={[styles.fill, !drawn && styles.hidden]}
      source={{uri: `https://${host}/${page.file.split('/').map(encodeURIComponent).join('/')}`}}
      javaScriptEnabled={scripts}
      domStorageEnabled={scripts}
      // '*' so each navigation reaches onShouldStartLoadWithRequest: a miss would hand the address to Android, any scheme.
      originWhitelist={['*']}
      mixedContentMode="never"
      allowFileAccess={false}
      setSupportMultipleWindows={false}
      setDisplayZoomControls={false}
      nestedScrollEnabled
      onLoadProgress={(e: {nativeEvent: {progress: number}}) => e.nativeEvent.progress > 0.5 && setDrawn(true)}
      onLoadEnd={() => {
        setDrawn(true);
        // Else a hardware key still types in the editor behind the page.
        web.current?.requestFocus?.();
      }}
      onShouldStartLoadWithRequest={(req: {url: string}) => {
        follow(req.url);
        return false;
      }}
      onRenderProcessGone={props.onStuck}
    />
  ) : null;
}

/** The one place where the user lets a page run code. */
export function ScriptQuestion({page, onClose, onAllowed}: {page: AllowedPage | null; onClose: () => void; onAllowed?: () => void}) {
  const shared = useShared();
  return (
    <CardModal visible={page !== null} onClose={onClose} title={page ? `Allow scripts in ${page.file.split('/').pop()}?` : undefined}>
      <Text style={shared.menuLabel}>{`${SCRIPT_WARNING}\n\n${SCRIPT_NOTE}`}</Text>
      <View style={shared.cardRow}>
        <Pressable onPress={onClose} style={shared.cardBtn} accessibilityRole="button" accessibilityLabel="Cancel">
          <Text style={shared.menuLabel}>Cancel</Text>
        </Pressable>
        <Pressable
          onPress={() => {
            onClose();
            if (page) {
              void allowPageScripts(page).then(onAllowed);
            }
          }}
          style={[shared.cardBtn, shared.cardOk]}
          accessibilityRole="button"
          accessibilityLabel="Allow"
        >
          <Text style={shared.primaryLabel}>Allow</Text>
        </Pressable>
      </View>
    </CardModal>
  );
}

const styles = StyleSheet.create({
  fill: {flex: 1},
  center: {alignItems: 'center', justifyContent: 'center', padding: 24},
  hidden: {opacity: 0},
  bar: {flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingVertical: 4},
  barText: {flex: 1},
  barButton: {minHeight: 28, justifyContent: 'center', paddingHorizontal: 10, borderRadius: 4},
});
