/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import React, {forwardRef, useEffect, useImperativeHandle, useRef, useState} from 'react';
import {Keyboard, StyleSheet, View} from 'react-native';
import {WebView} from 'react-native-webview';
import type {WebViewMessageEvent} from 'react-native-webview';
import {clipboard} from '../host/app';
import {executeCommand} from '../host/commands';
import {chordFromNativeEvent} from '../host/keybindings';
import {getDecorations, getProviders, onDecorationsChanged, onProvidersChanged, requestFeature} from '../host/languageFeatures';
import {editorTheme} from '../host/themes';
import {ask, clearFocus, getKeyboardState, hide, raise, setFocus, show, showTapHint, subscribe, takeModifiers} from './keyboard/controller';
import type {Modifier} from './keyboard/keys';
import {isSuppressed, pageFlag, physicalTap, watchSuppressed} from './keyboard/physical';
import {SelectionToolbar, type SelectionMenu} from './editor/SelectionToolbar';
import {showHint} from './overlays/hint';
import {useChrome, useStyles, type Chrome} from './shell/useChrome';
import {useOpenOn} from './TerminalView';
import {acceptBufferVersion, encodeHostMessage, parseWebMessage} from './monaco/protocol';
import type {
  CodeActionDTO,
  CodeActionKind,
  CompletePosition,
  CompletionDTO,
  Group,
  HostToWeb,
  MarkerDTO,
  RangeDTO,
  SaveAck,
  TextEditDTO,
} from './monaco/protocol';

/** More actions the app runs itself: its pick lists and palette work by touch, Monaco's widgets do not. */
const APP_COMMANDS: Record<string, string> = {
  'editor.action.revealDefinition': 'editor.action.revealDefinition',
  'editor.action.refactor': 'editor.action.refactor',
  'editor.action.quickCommand': 'workbench.action.showCommands',
};

const AnyWebView = WebView as unknown as React.ComponentType<Record<string, unknown>>;

/**
 * Editor-scoped calls go to the focused group unless `group` names one. A load into another group
 * makes it the focused one, as the page focuses the editor it loads.
 */
export type MonacoHandle = {
  load: (text: string, language?: string, buffer?: {uri: string; dirty: boolean}, group?: Group, focus?: boolean) => void;
  /** Show or hide the second editor. `fraction`: group 0's share of the width left after the gap. `keep`: the group whose buffer stays when hiding. */
  split: (enabled: boolean, fraction?: number, keep?: Group) => void;
  requestSave: (group?: Group) => void;
  /** Echo the SaveAck from onText; the page stays dirty if the buffer moved on (#1). */
  saved: (ack?: SaveAck) => void;
  /** The active buffer was renamed: keep hot-exit streaming under the new uri. */
  bufferUri: (uri: string, group?: Group) => void;
  find: () => void;
  /** Runs a Monaco editor action (format, rename) with the providers the page has. */
  action: (id: string) => void;
  /** The code actions the page's providers offer at the selection; the host lists stay open until released. */
  codeActions: (only: CodeActionKind) => Promise<CodeActionDTO[]>;
  replace: () => void;
  goto: (line: number) => void;
  wrap: (enabled: boolean) => void;
  font: (size: number) => void;
  options: (options: Record<string, unknown>) => void;
  diagnostics: (items: MarkerDTO[]) => void;
  completions: (items: CompletionDTO[], requestId: number) => void;
  breakpoints: (lines: number[]) => void;
  key: (key: string, mods?: Modifier[], text?: boolean) => void;
  diff: (original: string, modified: string, language?: string) => void;
  closeDiff: () => void;
  /** All edits in one undoable step, against the current text. */
  applyEdits: (edits: TextEditDTO[], group?: Group, saved?: boolean) => void;
  setSelection: (range: RangeDTO, reveal: boolean, group?: Group) => void;
};

type Props = {
  onReady?: () => void;
  onDirty?: (dirty: boolean, group?: Group) => void;
  onText?: (text: string, ack: SaveAck) => void;
  onBufferText?: (uri: string, text: string, versionId: number) => void;
  onSavedText?: (uri: string, text: string, versionId: number) => void;
  onCursor?: (line: number, column: number, group?: Group) => void;
  onSelection?: (selection: RangeDTO, visibleRange?: RangeDTO, group?: Group) => void;
  onComplete?: (requestId: number, position: CompletePosition) => void;
  onToggleBreakpoint?: (line: number, group?: Group) => void;
  onFocusChange?: (focused: boolean, group?: Group) => void;
  /** An editor of a split page gained focus. */
  onFocusGroup?: (group: Group) => void;
  /** Runs the app's command for a chord such as `ctrl+s`; false when the app has none. */
  onChord?: (chord: string) => boolean;
  /** The chords `onChord` has a command for. */
  chords?: string[];
  /** Groups a page covers: their editor is out of sight and takes no keys. */
  covered?: readonly Group[];
};

export const MonacoEditor = forwardRef<MonacoHandle, Props>(function MonacoEditor(
  {
    onReady,
    onDirty,
    onText,
    onBufferText,
    onSavedText,
    onCursor,
    onSelection,
    onComplete,
    onToggleBreakpoint,
    onFocusChange,
    onFocusGroup,
    onChord,
    chords,
    covered,
  },
  ref,
) {
  const {themeId} = useChrome();
  const styles = useStyles(makeStyles);
  const openOn = useOpenOn();
  const theme = editorTheme(themeId);
  // Set once: a new address would load the page again. Later themes are messages.
  const [address] = useState(() => `file:///android_asset/monaco/index.html#${theme.base},${theme.colors['editor.background'].slice(1)}`);
  const touch = useRef({x: 0, y: 0});
  /** The page's window y, for the tap hint. */
  const windowTop = useRef(0);
  const web = useRef<{injectJavaScript: (s: string) => void; requestFocus?: () => void} | null>(
    null,
  );
  const [ready, setReady] = useState(false);
  const [starts, setStarts] = useState(0);
  const [menu, setMenu] = useState<SelectionMenu | null>(null);
  const [height, setHeight] = useState(0);
  const versions = useRef<Record<string, number>>({});
  // Messages sent before the page posts `ready` (a fresh mount after the welcome view) would be lost.
  const queued = useRef<string[] | null>([]);
  const codeActionRequests = useRef<Record<number, (items: CodeActionDTO[]) => void>>({});
  const codeActionId = useRef(0);
  const inject = (payload: string) =>
    web.current?.injectJavaScript(
      `window.dispatchEvent(new MessageEvent('message',{data:${JSON.stringify(payload)}})); true;`,
    );
  const send = (msg: HostToWeb) => {
    const payload = encodeHostMessage(msg);
    if (queued.current) {
      queued.current.push(payload);
    } else {
      inject(payload);
    }
  };
  const focusedGroup = useRef<Group>(0);
  const splitOn = useRef(false);
  // Group 0 is the default of the protocol, so its messages carry no group (the single-editor wire format).
  const sendTo = (msg: HostToWeb, group: Group = focusedGroup.current) =>
    send(group === 1 ? ({...msg, group} as HostToWeb) : msg);
  // Settings and layout reach every editor the page shows.
  const sendAll = (msg: HostToWeb) => {
    sendTo(msg, 0);
    if (splitOn.current) {
      sendTo(msg, 1);
    }
  };

  /** A key pressed with modifiers: an app shortcut, the clipboard, or the editor's own shortcut. */
  const pressChord = (key: string, mods: Modifier[] = [], text?: boolean) => {
    const chord = chordFromNativeEvent({key, ctrlKey: mods.includes('ctrl'), altKey: mods.includes('alt'), shiftKey: mods.includes('shift')});
    if (!mods.includes('ctrl') && !mods.includes('alt')) {
      sendKey(key, mods, text);
    } else if (chord === 'ctrl+c' || chord === 'ctrl+x') {
      sendTo({type: 'getSelectionText', cut: chord === 'ctrl+x', line: true});
    } else if (chord === 'ctrl+v') {
      paste(focusedGroup.current);
    } else if (!onChord?.(chord)) {
      sendKey(key, mods, text);
    }
  };
  const sendKey = (key: string, mods?: Modifier[], text?: boolean) =>
    sendTo({type: 'key', key, ...(mods?.length ? {mods} : {}), ...(text ? {text} : {})});

  const runAction = (id: string, group?: Group) => {
    // The rename box needs the soft keyboard, which needs Android focus on the WebView.
    web.current?.requestFocus?.();
    sendTo({type: 'action', id}, group);
  };

  const paste = (group: Group) => {
    const text = clipboard();
    if (text) {
      sendTo({type: 'insertText', text}, group);
    }
  };

  useImperativeHandle(ref, () => ({
    load: (text: string, language = 'plaintext', buffer?: {uri: string; dirty: boolean}, group?: Group, focus = true) => {
      if (group !== undefined && focus) {
        focusedGroup.current = group;
      }
      sendTo({type: 'load', text, language, ...buffer, ...(focus ? {} : {focus: false})}, group);
    },
    split: (enabled: boolean, fraction?: number, keep?: Group) => {
      if (!enabled && !splitOn.current) {
        return;
      }
      splitOn.current = enabled;
      if (!enabled) {
        focusedGroup.current = 0;
      }
      send({type: 'split', enabled, ...(fraction !== undefined ? {fraction} : {}), ...(keep !== undefined ? {keep} : {})});
    },
    requestSave: (group?: Group) => sendTo({type: 'saveRequest'}, group),
    saved: (ack?: SaveAck) => sendTo({type: 'saveResult', ok: true, ...ack}, ack?.group),
    bufferUri: (uri: string, group?: Group) => sendTo({type: 'bufferUri', uri}, group),
    find: () => sendTo({type: 'find'}),
    action: (id: string) => runAction(id),
    codeActions: (only: CodeActionKind) =>
      new Promise<CodeActionDTO[]>(resolve => {
        const requestId = ++codeActionId.current;
        codeActionRequests.current[requestId] = resolve;
        sendTo({type: 'codeActions', only, requestId});
      }),
    replace: () => sendTo({type: 'replace'}),
    goto: (line: number) => sendTo({type: 'goto', line}),
    wrap: (enabled: boolean) => sendAll({type: 'wrap', enabled}),
    font: (size: number) => sendAll({type: 'font', size}),
    options: (options: Record<string, unknown>) => sendAll({type: 'options', options}),
    diagnostics: (items: MarkerDTO[]) => sendTo({type: 'diagnostics', items}),
    completions: (items: CompletionDTO[], requestId: number) =>
      send({type: 'completions', items, requestId}),
    breakpoints: (lines: number[]) => sendTo({type: 'breakpoints', lines}),
    key: pressChord,
    diff: (original: string, modified: string, language?: string) =>
      send({type: 'diff', original, modified, language}),
    closeDiff: () => send({type: 'diffClose'}),
    applyEdits: (edits: TextEditDTO[], group?: Group, saved?: boolean) => sendTo({type: 'applyEdits', edits, ...(saved && {saved})}, group),
    setSelection: (range: RangeDTO, reveal: boolean, group?: Group) => sendTo({type: 'setSelection', range, reveal}, group),
  }));

  // Callers pass an inline onReady: a ref keeps this to one call per ready transition.
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;
  useEffect(() => {
    if (ready) {
      onReadyRef.current?.();
    }
  }, [ready]);

  useEffect(() => () => clearFocus('editor'), []);

  // Sent at once, not queued: 'ready' sends it to a page that loads later.
  useEffect(() => watchSuppressed(on => web.current?.injectJavaScript(pageFlag(on))), []);

  useEffect(
    () => onProvidersChanged(items => send({type: 'providers', items})),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- send only reads refs
    [],
  );

  useEffect(
    () => onDecorationsChanged(items => sendTo({type: 'decorations', items})),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- send only reads refs
    [],
  );

  useEffect(
    () => send({type: 'theme', theme}),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- send only reads refs
    [theme.colors], // one object per theme, new when its extension updates it
  );

  useEffect(() => {
    let sent = 'false,false';
    return subscribe(() => {
      const states = Object.values(getKeyboardState().modifiers);
      const [held, locked] = [states.some(m => m !== 'off'), states.includes('locked')];
      if (sent !== `${held},${locked}`) {
        sent = `${held},${locked}`;
        send({type: 'modifiers', held, locked});
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- send only reads refs
  }, []);

  useEffect(() => {
    if (ready && chords) {
      send({type: 'appChords', chords});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- send only reads refs
  }, [ready, chords]);

  // The page reads the first value before it loads; only changes are sent.
  const sentOpenOn = useRef(openOn);
  useEffect(() => {
    if (sentOpenOn.current !== openOn) {
      sentOpenOn.current = openOn;
      send({type: 'openOn', value: openOn});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- send only reads refs
  }, [openOn]);

  useEffect(() => {
    const subs = [
      // A keyboard raised elsewhere (terminal, find box) counts as up for the editor's next tap.
      Keyboard.addListener('keyboardDidShow', () => send({type: 'keyboard', allowed: true, passive: true})),
      Keyboard.addListener('keyboardDidHide', () => send({type: 'keyboard', allowed: false})),
    ];
    return () => subs.forEach(sub => sub.remove());
    // eslint-disable-next-line react-hooks/exhaustive-deps -- send only reads refs
  }, []);

  const onMessage = (event: WebViewMessageEvent) => {
    const msg = parseWebMessage(event.nativeEvent.data);
    if (!msg) {
      return;
    }
    if (msg.type === 'ready') {
      versions.current = {}; // a reloaded page restarts its versionIds
      setMenu(null);
      clearFocus('editor'); // and lost its focus without a blur
      const pending = queued.current ?? [];
      queued.current = null;
      pending.forEach(inject);
      if (isSuppressed()) {
        web.current?.injectJavaScript(pageFlag(true));
      }
      if (getProviders().length) {
        send({type: 'providers', items: getProviders()});
      }
      if (getDecorations().length) {
        sendTo({type: 'decorations', items: getDecorations()});
      }
      setReady(true);
      return;
    }
    if (msg.type === 'focusGroup') {
      focusedGroup.current = msg.group;
      onFocusGroup?.(msg.group);
      return;
    }
    if (msg.type === 'dirty') {
      onDirty?.(msg.dirty, msg.group);
      return;
    }
    if (msg.type === 'selectionMenu') {
      setMenu('hide' in msg ? null : msg);
      return;
    }
    if (msg.type === 'selectionText') {
      if (!msg.text) {
        return;
      }
      try {
        clipboard(msg.text);
      } catch {
        // Android rejects a very large clip; the text must then stay in the file.
        showHint({message: 'The selection is too large to copy', y: windowTop.current});
        return;
      }
      if (msg.cut) {
        sendTo({type: 'action', id: 'deleteRight'}, msg.group ?? 0);
      }
      return;
    }
    if (msg.type === 'bufferText') {
      if (acceptBufferVersion(versions.current, msg.uri, msg.versionId)) {
        onBufferText?.(msg.uri, msg.text, msg.versionId);
      }
      return;
    }
    if (msg.type === 'savedText') {
      if (acceptBufferVersion(versions.current, msg.uri, msg.versionId)) {
        onSavedText?.(msg.uri, msg.text, msg.versionId);
      }
      return;
    }
    if (msg.type === 'text') {
      onText?.(msg.text, {uri: msg.uri, versionId: msg.versionId, ...(msg.group !== undefined ? {group: msg.group} : {})});
    }
    if (msg.type === 'cursor') {
      onCursor?.(msg.line, msg.column, msg.group);
    }
    if (msg.type === 'selection') {
      onSelection?.(msg.selection, msg.visibleRange, msg.group);
    }
    if (msg.type === 'complete') {
      onComplete?.(msg.requestId, msg.position);
    }
    if (msg.type === 'feature') {
      const {requestId} = msg;
      void requestFeature(msg.name, msg.args).then(result => send({type: 'featureResult', requestId, result}));
    }
    if (msg.type === 'codeActions') {
      codeActionRequests.current[msg.requestId]?.(msg.items);
      delete codeActionRequests.current[msg.requestId];
    }
    if (msg.type === 'focus') {
      // Android gives a covered editor the focus when the page over it goes away (a dialog, a reload).
      if (msg.focused && covered?.includes(msg.group ?? 0)) {
        return;
      }
      if (msg.focused) {
        setFocus(
          'editor',
          () => {
            web.current?.requestFocus?.();
            sendTo({type: 'keyboard', allowed: true});
            return 'deferred'; // raised on keyboardAllowed: the message is asynchronous
          },
          stroke => pressChord(stroke.key, stroke.mods, stroke.text),
        );
      } else {
        clearFocus('editor');
      }
      onFocusChange?.(msg.focused, msg.group);
    }
    if (msg.type === 'chord') {
      pressChord(msg.key, msg.mods ?? takeModifiers());
      return;
    }
    if (msg.type === 'keyboardAllowed') {
      raise();
    }
    if (msg.type === 'physicalTap' && physicalTap('editor', touch.current.x, touch.current.y)) {
      ask();
    }
    if (msg.type === 'openKeyboard') {
      show();
    }
    if (msg.type === 'closeKeyboard') {
      hide();
    }
    if (msg.type === 'tapHint') {
      showTapHint('editor', windowTop.current + msg.y);
    }
    if (msg.type === 'toggleBreakpoint') {
      onToggleBreakpoint?.(msg.line, msg.group);
    }
    if (msg.type === 'requestFocus') {
      // A tap on non-editable page content never gives the WebView Android focus, and
      // without it the page cannot raise the soft keyboard (KTD12 spike).
      web.current?.requestFocus?.();
    }
  };

  const group = menu?.group ?? 0;
  return (
    <View style={styles.web} onLayout={e => setHeight(e.nativeEvent.layout.height)}>
      <AnyWebView
        key={starts}
        ref={web}
        // The process of all web views ended (memory, or a previewed page that never stops): a new page gets the text again.
        onRenderProcessGone={() => {
          queued.current = [];
          splitOn.current = false;
          setReady(false);
          setStarts(n => n + 1);
        }}
        style={styles.web}
        onLayout={(e?: {currentTarget?: {measureInWindow?: (cb: (x: number, y: number) => void) => void}}) => {
          sendAll({type: 'revealCaret'});
          e?.currentTarget?.measureInWindow?.((_x, y) => {
            windowTop.current = y;
          });
        }}
        originWhitelist={['file://*']}
        allowFileAccess
        allowingReadAccessToURL="file:///android_asset/"
        mixedContentMode="never"
        nestedScrollEnabled
        hideKeyboardAccessoryView
        keyboardDisplayRequiresUserAction={false}
        textZoom={100}
        // The page reads it for its first frame; messages cover later changes.
        injectedJavaScriptBeforeContentLoaded={`${openOn === 'singleTap' ? 'window.brcodeOpenOn="singleTap";' : ''}true;`}
        source={{uri: address}}
        onTouchStart={(e: {nativeEvent: {pageX: number; pageY: number}}) => {
          touch.current = {x: e.nativeEvent.pageX, y: e.nativeEvent.pageY};
        }}
        onMessage={onMessage}
      />
      {menu ? (
        <SelectionToolbar
          menu={menu}
          height={height}
          onCut={() => sendTo({type: 'getSelectionText', cut: true}, group)}
          onCopy={() => {
            sendTo({type: 'getSelectionText', cut: false}, group);
            setMenu(null);
          }}
          onPaste={() => paste(group)}
          onSelectAll={() => sendTo({type: 'action', id: 'editor.action.selectAll'}, group)}
          onAction={id => {
            setMenu(null);
            if (APP_COMMANDS[id]) {
              void executeCommand(APP_COMMANDS[id]);
            } else {
              runAction(id, group);
            }
          }}
        />
      ) : null}
    </View>
  );
});

const makeStyles = ({tokens}: Chrome) => StyleSheet.create({
  web: {flex: 1, backgroundColor: tokens.bg},
});
