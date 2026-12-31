/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useEffect, useRef, useState} from 'react';
import {ScrollView, StyleSheet, Text, useWindowDimensions, View} from 'react-native';
import {Pressable} from '../Pressable';
import {dismissCard, useExtensionPrompts, type PickItem, type Prompt, type Separator} from '../../host/quickInput';
import type {ChromeTokens} from '../../host/themes';
import {useExtensionFocus} from '../../services/extensionFocus';
import {safeName, shortName} from '../../services/extensionName';
import {hideChip, showRequest, usePanels} from '../../services/panels';
import {ExtensionName} from '../ExtensionName';
import {Icon} from '../Icon';
import {useBarVisible} from '../keyboard/controller';
import {ACTIVITY_BAR_SIZE, EXTRA_KEYS_HEIGHT, STATUS_BAR_HEIGHT, useKeyboardInset} from '../layout';
import {useLayoutMode} from '../layout/policy';
import {useChrome, useStyles, type Chrome} from '../shell/useChrome';
import {focusWithKeyboard, SafeModal} from './SafeModal';
import {useSheet} from './sheet';
import {TextInput} from '../TextInput';

type Pick = Extract<Prompt, {kind: 'pick'}>;
type Input = Extract<Prompt, {kind: 'input'}>;
type Message = Extract<Prompt, {kind: 'message'}>;
type Quick = Pick | Input;

const validationColor = (tokens: ChromeTokens, severity: number): string =>
  severity === 3 ? tokens.error : severity === 2 ? tokens.warn : tokens.fgMuted;

function answer<T>(resolve: (v: T | undefined) => void, value: T | undefined): void {
  useExtensionPrompts.setState({prompt: undefined});
  resolve(value);
}

function Card(props: {extensionName: string; reason: string; onDismiss: () => void; header?: React.ReactNode; children: React.ReactNode}) {
  const sheet = useSheet();
  const styles = useStyles(makeStyles);
  return (
    <SafeModal visible onRequestClose={props.onDismiss}>
      <Pressable feedback={false} style={[styles.scrim, sheet.scrim]} onPress={props.onDismiss} accessibilityRole="button" accessibilityLabel={`Dismiss ${props.extensionName}`}>
        <Pressable feedback={false} style={[styles.card, sheet.card]} onPress={() => undefined} accessible={false} accessibilityLabel={props.extensionName}>
          {props.header}
          <ExtensionName>{props.extensionName}</ExtensionName>
          <Text style={styles.reason}>{props.reason}</Text>
          {props.children}
        </Pressable>
      </Pressable>
    </SafeModal>
  );
}

/** Back (when the extension added it) and "Step x/y", as in the VS Code quick input title bar. */
function Header({prompt}: {prompt: Quick}) {
  const styles = useStyles(makeStyles);
  if (!prompt.back && prompt.step === undefined) {
    return null;
  }
  return (
    <View style={styles.header}>
      {prompt.back ? (
        <Pressable style={styles.back} onPress={() => prompt.send({event: 'button', handle: -1})} accessibilityRole="button" accessibilityLabel="Back">
          <Text style={styles.backLabel}>{'\u2190 Back'}</Text>
        </Pressable>
      ) : null}
      {prompt.step !== undefined ? (
        <Text style={styles.detail}>{prompt.totalSteps ? `Step ${prompt.step}/${prompt.totalSteps}` : `Step ${prompt.step}`}</Text>
      ) : null}
    </View>
  );
}

function Status({prompt}: {prompt: Quick}) {
  const {tokens} = useChrome();
  const styles = useStyles(makeStyles);
  return (
    <>
      {prompt.validation ? (
        <Text style={[styles.validation, {color: validationColor(tokens, prompt.validation.severity)}]} accessibilityLabel="Validation message">
          {prompt.validation.message}
        </Text>
      ) : null}
      {prompt.busy ? <View style={styles.busy} accessibilityLabel="Busy" /> : null}
    </>
  );
}

function OkButton({onPress, enabled}: {onPress: () => void; enabled: boolean}) {
  const styles = useStyles(makeStyles);
  return (
    <Pressable
      style={[styles.ok, !enabled && styles.okDisabled]}
      onPress={enabled ? onPress : undefined}
      accessibilityRole="button"
      accessibilityState={{disabled: !enabled}}
      accessibilityLabel="OK">
      <Text style={styles.okLabel}>OK</Text>
    </Pressable>
  );
}

function Row(props: {label: string; onPress: () => void; detail?: string; checked?: boolean}) {
  const styles = useStyles(makeStyles);
  return (
    <Pressable
      style={styles.row}
      onPress={props.onPress}
      accessibilityLabel={props.label}
      {...(props.checked === undefined
        ? {accessibilityRole: 'button' as const}
        : {accessibilityRole: 'checkbox' as const, accessibilityState: {checked: props.checked}})}>
      {props.checked === undefined ? null : <View style={[styles.box, props.checked && styles.boxChecked]} />}
      <View style={styles.rowText}>
        <Text style={styles.label}>{props.label}</Text>
        {props.detail ? <Text style={styles.detail}>{props.detail}</Text> : null}
      </View>
    </Pressable>
  );
}

function MessageCard({prompt}: {prompt: Message}) {
  const styles = useStyles(makeStyles);
  const dismiss = () => answer(prompt.resolve, undefined);
  return (
    <Card extensionName={prompt.extensionName} reason={prompt.reason} onDismiss={dismiss}>
      {prompt.detail ? <Text style={styles.detail}>{prompt.detail}</Text> : null}
      {prompt.items.map(item => (
        <Row key={item.handle} label={item.title} onPress={() => answer(prompt.resolve, item.handle)} />
      ))}
      <Row label="Close" onPress={dismiss} />
    </Card>
  );
}

function escapeKey(onDismiss: () => void) {
  return (e: {nativeEvent: {key: string}}) => {
    if (e.nativeEvent.key === 'Escape') {
      onDismiss();
    }
  };
}

const isSeparator = (i: PickItem | Separator): i is Separator => 'separator' in i;

/** Filtered rows; a separator stays only above a row that stays. */
function visibleRows(items: (PickItem | Separator)[], filter: string): (PickItem | Separator)[] {
  const needle = filter.toLowerCase();
  const rows = items.filter(i => isSeparator(i) || i.alwaysShow || `${i.label} ${i.description ?? ''}`.toLowerCase().includes(needle));
  return rows.filter((row, i) => !isSeparator(row) || (rows[i + 1] !== undefined && !isSeparator(rows[i + 1])));
}

/** Text the user types: it follows the sidecar value only when the extension changed it. */
function useTyped(prompt: Quick) {
  const [text, setText] = useState(prompt.value ?? '');
  const sent = useRef(prompt.value ?? '');
  useEffect(() => {
    if (prompt.value !== undefined && prompt.value !== sent.current) {
      sent.current = prompt.value;
      setText(prompt.value);
    }
  }, [prompt.value]);
  const type = (value: string) => {
    sent.current = value;
    setText(value);
    prompt.send({event: 'value', value});
  };
  return [text, type] as const;
}

/**
 * A prompt the extension opened shows no keyboard until its field is tapped (R1). The native showKeyboard only
 * sees the activity window, not this Modal, so the tap turns the field's own keyboard on and focuses it again.
 */
function useTapKeyboard(asked = false) {
  const ref = useRef<React.ComponentRef<typeof TextInput>>(null);
  const [tapped, setTapped] = useState(asked);
  useEffect(() => {
    if (asked) {
      return focusWithKeyboard(ref);
    }
    if (tapped) {
      ref.current?.blur();
      ref.current?.focus();
    }
  }, [asked, tapped]);
  return {ref, showSoftInputOnFocus: tapped, onPressIn: () => setTapped(true)};
}

function PickCard({prompt}: {prompt: Pick}) {
  const {tokens} = useChrome();
  const styles = useStyles(makeStyles);
  const [filter, type] = useTyped(prompt);
  const [chosen, setChosen] = useState(prompt.selected);
  useEffect(() => setChosen(prompt.selected), [prompt.selected]);
  const dismiss = () => dismissCard(prompt);
  const keyboard = useTapKeyboard();
  const press = (item: PickItem) => {
    if (prompt.canPickMany) {
      const next = chosen.includes(item.handle) ? chosen.filter(h => h !== item.handle) : [...chosen, item.handle];
      setChosen(next);
      prompt.send({event: 'selection', handles: next});
    } else {
      prompt.send({event: 'selection', handles: [item.handle]});
      prompt.send({event: 'accept'});
    }
  };
  return (
    <Card extensionName={prompt.extensionName} reason={prompt.reason} onDismiss={dismiss} header={<Header prompt={prompt} />}>
      {prompt.items.length < (prompt.filterFrom ?? 0) ? null : (
        <TextInput
          {...keyboard}
          value={filter}
          onChangeText={type}
          onKeyPress={escapeKey(dismiss)}
          autoFocus
          placeholder={prompt.placeHolder}
          placeholderTextColor={tokens.placeholder}
          accessibilityLabel="Filter"
          style={styles.input}
        />
      )}
      <Status prompt={prompt} />
      <ScrollView style={styles.list} keyboardShouldPersistTaps="handled">
        {visibleRows(prompt.items, filter).map((item, i) =>
          isSeparator(item) ? (
            <Text key={`s${i}`} style={styles.separator}>
              {item.label.toUpperCase()}
            </Text>
          ) : (
            <Row
              key={item.handle}
              label={item.label}
              detail={item.description ?? item.detail}
              checked={prompt.canPickMany ? chosen.includes(item.handle) : undefined}
              onPress={() => press(item)}
            />
          ),
        )}
      </ScrollView>
      {prompt.canPickMany ? <OkButton enabled={prompt.enabled} onPress={() => prompt.send({event: 'accept'})} /> : null}
    </Card>
  );
}

function InputCard({prompt}: {prompt: Input}) {
  const {tokens} = useChrome();
  const styles = useStyles(makeStyles);
  const [text, type] = useTyped(prompt);
  const dismiss = () => dismissCard(prompt);
  const submit = () => prompt.send({event: 'accept'});
  // Below zero: the app's own card, which the user asked for by a tap, so the keyboard comes with it.
  const keyboard = useTapKeyboard(prompt.id < 0);
  return (
    <Card extensionName={prompt.extensionName} reason={prompt.reason} onDismiss={dismiss} header={<Header prompt={prompt} />}>
      <TextInput
        {...keyboard}
        value={text}
        onChangeText={type}
        onSubmitEditing={submit}
        onKeyPress={escapeKey(dismiss)}
        autoFocus
        placeholder={prompt.placeHolder}
        placeholderTextColor={tokens.placeholder}
        accessibilityLabel="Input"
        style={styles.input}
        {...(prompt.password
          ? {secureTextEntry: true, autoCorrect: false, autoComplete: 'off', importantForAutofill: 'no', contextMenuHidden: true}
          : {})}
      />
      <Status prompt={prompt} />
      <OkButton enabled={prompt.enabled} onPress={submit} />
    </Card>
  );
}

/** Picker or input card for showQuickPick and showInputBox. */
export function QuickInput() {
  const prompt = useExtensionPrompts(s => s.prompt);
  if (!prompt) {
    return null;
  }
  return prompt.kind === 'pick' ? (
    <PickCard key={prompt.id} prompt={prompt} />
  ) : prompt.kind === 'message' ? (
    <MessageCard prompt={prompt} />
  ) : (
    <InputCard key={prompt.id} prompt={prompt} />
  );
}

/** One line for the newest withProgress entry. */
export function ExtensionProgress() {
  const styles = useStyles(makeStyles);
  const progress = useExtensionPrompts(s => s.progress);
  const handles = Object.keys(progress);
  if (handles.length === 0) {
    return null;
  }
  const {extensionName, title, message} = progress[Number(handles[handles.length - 1])];
  return (
    <View style={styles.progress} accessibilityLabel="Extension progress">
      <Text style={styles.label}>{[extensionName, title, message].filter(Boolean).join(': ')}</Text>
    </View>
  );
}

const CHIP_GAP = 12;

export function ExtensionRequests() {
  const {tokens, z, tap} = useChrome();
  const styles = useStyles(makeStyles);
  const first = usePanels(s => s.waiting[0]);
  const count = usePanels(s => s.waiting.length);
  const hidden = usePanels(s => s.chipHidden);
  const waiting = usePanels(s => s.waiting);
  const drawerOpen = useExtensionFocus(s => s.drawerOpen);
  const [expanded, setExpanded] = useState(false);
  const {width, height} = useWindowDimensions();
  const layoutMode = useLayoutMode();
  const keyboard = useKeyboardInset();
  const barShown = useBarVisible();
  if (!first || hidden || drawerOpen) {
    return null;
  }
  const {extensionId, extensionName, kind} = first.request;
  const newest = waiting[waiting.length - 1].request;
  const color = waiting.some(w => w.request.severity === 'error')
    ? tokens.errorChip
    : newest.severity === 'warning'
      ? tokens.warnChip
      : undefined;
  const shortened = shortName(extensionName) !== safeName(extensionName);
  const shownName = expanded ? safeName(extensionName) : shortName(extensionName);
  const suffix = kind === 'message' ? (first.request.severity === 'info' ? 'has a message' : 'reported a problem') : 'needs your attention';
  const open = () => (extensionId ? useExtensionFocus.getState().focus(extensionId) : showRequest(first.id));
  // The app root already lifts the shell above the keyboard, so only the bars below the chip count.
  const bottom =
    CHIP_GAP + z(STATUS_BAR_HEIGHT) + (layoutMode === 'agent' ? ACTIVITY_BAR_SIZE : 0) + (barShown ? EXTRA_KEYS_HEIGHT : 0);
  const compact = keyboard > 0 && bottom + tap > (height - keyboard) / 4;
  const background = color ? {backgroundColor: color} : null;
  if (compact) {
    return (
      <Pressable
        style={[styles.request, styles.compact, {bottom}, background]}
        onPress={open}
        accessibilityRole="button"
        accessibilityLabel="Open extension request">
        <Text style={styles.chipLabel}>!</Text>
      </Pressable>
    );
  }
  return (
    <View style={[styles.request, {bottom, maxWidth: width - 2 * CHIP_GAP}, background]}>
      <Pressable style={styles.requestText} onPress={open} accessibilityRole="button" accessibilityLabel="Open extension request">
        {count > 1 ? (
          <Text style={styles.chipLabel}>{count} extensions need your attention</Text>
        ) : (
          <Text style={styles.chipLabel} numberOfLines={expanded ? 2 : 1}>
            <ExtensionName onColor numberOfLines={expanded ? 2 : 1}>{shownName}</ExtensionName> {suffix}
          </Text>
        )}
      </Pressable>
      {count === 1 && shortened ? (
        <Pressable style={styles.dismiss} onPress={() => setExpanded(e => !e)} accessibilityRole="button" accessibilityLabel="Show full name">
          <Icon name={expanded ? 'chevron-down' : 'chevron-right'} size={z(18)} color={tokens.buttonFg} />
        </Pressable>
      ) : null}
      <Pressable style={styles.dismiss} onPress={hideChip} accessibilityRole="button" accessibilityLabel="Dismiss">
        <Text style={styles.chipLabel}>X</Text>
      </Pressable>
    </View>
  );
}

const makeStyles = ({tokens, z, tap}: Chrome) =>
  StyleSheet.create({
    scrim: {flex: 1, justifyContent: 'flex-start', padding: z(16)},
    card: {backgroundColor: tokens.card, borderRadius: 6, padding: z(16), flexShrink: 1},
    title: {color: tokens.fg, fontWeight: '700', fontSize: z(14)},
    reason: {color: tokens.fgMuted, fontSize: z(13), marginBottom: z(12)},
    input: {
      backgroundColor: tokens.inputBg,
      borderWidth: 1,
      borderColor: tokens.fieldBorder,
      color: tokens.fg,
      minHeight: tap,
      paddingHorizontal: z(10),
      borderRadius: 4,
      marginBottom: z(8),
    },
    list: {flexGrow: 0},
    header: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between'},
    back: {minHeight: tap, minWidth: tap, justifyContent: 'center'},
    backLabel: {color: tokens.link, fontSize: z(16)},
    ok: {minHeight: tap, justifyContent: 'center', alignItems: 'center', backgroundColor: tokens.primaryBg, marginTop: z(8)},
    okDisabled: {opacity: 0.4},
    okLabel: {color: tokens.buttonFg, fontWeight: '700', fontSize: z(16)},
    validation: {fontSize: z(13), marginBottom: z(8)},
    busy: {height: 2, backgroundColor: tokens.primaryBg, marginBottom: z(8)},
    separator: {color: tokens.fgMuted, fontSize: z(11), letterSpacing: 1, paddingHorizontal: z(16), paddingTop: z(12), paddingBottom: z(4)},
    row: {minHeight: tap, flexDirection: 'row', alignItems: 'center', paddingHorizontal: z(16)},
    rowText: {flexShrink: 1, justifyContent: 'center'},
    box: {width: z(20), height: z(20), borderRadius: 3, borderWidth: 2, borderColor: tokens.fgMuted, marginRight: z(12)},
    boxChecked: {backgroundColor: tokens.primaryBg, borderColor: tokens.primaryBg},
    label: {color: tokens.fgSoft, fontSize: z(16)},
    chipLabel: {color: tokens.buttonFg, fontSize: z(16)},
    detail: {color: tokens.fgMuted, fontSize: z(13)},
    progress: {position: 'absolute', left: 0, right: 0, bottom: z(28), backgroundColor: tokens.card, paddingHorizontal: z(16), paddingVertical: z(8)},
    request: {
      position: 'absolute',
      right: CHIP_GAP,
      minHeight: tap,
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: tokens.primaryBg,
      borderRadius: 4,
      borderWidth: 1,
      borderColor: tokens.chipBorder,
      elevation: 8,
    },
    compact: {width: tap, justifyContent: 'center', borderRadius: tap / 2},
    requestText: {minHeight: tap, justifyContent: 'center', paddingLeft: z(16), flexShrink: 1},
    dismiss: {width: tap, height: tap, alignItems: 'center', justifyContent: 'center'},
  });
