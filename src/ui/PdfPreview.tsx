/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useEffect, useState} from 'react';
import {ActivityIndicator, StyleSheet, Text, View} from 'react-native';
import {getExtHostStatus, onExtHostStatus} from '../host/extHost';
import {customEditorPatterns} from '../host/extensions';
import {closeCustomEditor, openCustomEditor, reportCustomEditorState} from '../host/extWebviews';
import {matchesCustomEditor} from '../host/webview';
import {ExtHostWebView} from './ExtWebView';
import {Pressable} from './Pressable';
import {NO_COPY, useFileStat} from './ImagePreview';
import {useChrome} from './shell/useChrome';
import type {GroupId, Tab} from './useEditorTabs';

/** VS Code's built-in extensions/pdf-preview. */
const VIEW_TYPE = 'vscode.pdfPreview';
const MAX_BYTES = 50 * 1024 * 1024;
const TOO_LARGE = 'The PDF is too large to preview (limit 50 MB).';
const FAILED = {
  host: 'The PDF preview needs the extension host, and it is not running.',
  preview: 'The PDF preview did not start.',
};

/** An installed extension that claims the file keeps it: the built-in preview has the lowest priority. */
export const isPdfPreview = (name: string): boolean => /\.pdf$/i.test(name) && !matchesCustomEditor(name, customEditorPatterns());

type Props = {tab: Tab; group: GroupId; focused: boolean};

/** A PDF in its tab. Mount it with the tab's uri as key: the editor lives as long as this does. */
export function PdfPreview({tab, group, focused}: Props) {
  const {tokens, z} = useChrome();
  const {abs, stat} = useFileStat(tab.uri);
  const [handle, setHandle] = useState<string | null>(null);
  const [failed, setFailed] = useState<keyof typeof FAILED | null>(null);
  const [tries, setTries] = useState(0);
  const [hosts, setHosts] = useState(0);
  const tooLarge = !!stat && stat.size > MAX_BYTES;
  const usable = !!stat && !tooLarge;

  // A restored tab can be on screen before the host, and a restarted host has forgotten the editor.
  useEffect(
    () =>
      onExtHostStatus(status => {
        if (status.state === 'ready') {
          setHosts(n => n + 1);
        } else if (status.state !== 'starting') {
          setFailed('host');
        }
      }),
    [],
  );

  useEffect(() => {
    if (!usable) {
      return;
    }
    let live = true;
    let opened: string | undefined;
    setFailed(null);
    openCustomEditor(VIEW_TYPE, abs, tab.name).then(
      next => {
        if (!live) {
          closeCustomEditor(next);
          return;
        }
        opened = next;
        setHandle(next);
      },
      () => {
        const {state} = getExtHostStatus();
        // While the host starts, its ready status opens the editor.
        if (live && state !== 'starting') {
          setFailed(state === 'ready' ? 'preview' : 'host');
        }
      },
    );
    return () => {
      live = false;
      setHandle(null);
      if (opened) {
        closeCustomEditor(opened);
      }
    };
  }, [usable, hosts, tries, abs, tab.name]);

  useEffect(() => {
    if (handle) {
      reportCustomEditorState(handle, focused);
    }
  }, [handle, focused]);

  const message = stat === null ? NO_COPY : tooLarge ? TOO_LARGE : failed ? FAILED[failed] : null;
  return (
    <View testID={`pdf-preview-${group}`} accessibilityLabel={`PDF ${tab.name}`} style={[styles.fill, {backgroundColor: tokens.bg}]}>
      {message ? (
        <View style={styles.message}>
          <Text style={[styles.text, {color: tokens.fg, fontSize: z(14)}]}>{message}</Text>
          {usable && failed ? (
            <Pressable style={[styles.retry, {borderColor: tokens.border}]} accessibilityRole="button" accessibilityLabel="Try again" onPress={() => setTries(n => n + 1)}>
              <Text style={{color: tokens.fg, fontSize: z(14)}}>Try again</Text>
            </Pressable>
          ) : null}
        </View>
      ) : handle ? (
        <ExtHostWebView key={handle} handle={handle} stateKey={`${group} ${tab.uri}`} />
      ) : (
        <ActivityIndicator style={styles.fill} color={tokens.accent} accessibilityLabel={`Opening ${tab.name}`} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: {flex: 1},
  message: {position: 'absolute', left: 24, right: 24, top: '40%', alignItems: 'center', gap: 16},
  text: {textAlign: 'center'},
  retry: {minWidth: 48, minHeight: 48, paddingHorizontal: 16, borderWidth: 1, borderRadius: 4, alignItems: 'center', justifyContent: 'center'},
});
