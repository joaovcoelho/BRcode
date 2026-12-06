/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useEffect, useRef, useState} from 'react';
import {Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View} from 'react-native';
import {dismissCard, useExtensionPrompts, type PickItem, type Prompt, type Separator} from '../../host/quickInput';
import {useExtensionFocus} from '../../services/extensionFocus';
import {safeName, shortName} from '../../services/extensionName';
import {hideChip, showRequest, usePanels} from '../../services/panels';
import {ExtensionName} from '../ExtensionName';
import {ACTIVITY_BAR_SIZE, EXTRA_KEYS_HEIGHT, STATUS_BAR_HEIGHT, useKeyboardInset} from '../layout';
import {useLayoutMode} from '../layout/policy';
import {SafeModal} from './SafeModal';
import {useSheet} from './sheet';

type Pick = Extract<Prompt, {kind: 'pick'}>;
type Input = Extract<Prompt, {kind: 'input'}>;
type Message = Extract<Prompt, {kind: 'message'}>;
type Quick = Pick | Input;

const VALIDATION_COLOR: Record<number, string> = {1: '#aaaaaa', 2: '#cca700', 3: '#f85149'};

function answer<T>(resolve: (v: T | undefined) => void, value: T | undefined): void {
  useExtensionPrompts.setState({prompt: undefined});
  resolve(value);
}

function Card(props: {extensionName: string; reason: string; onDismiss: () => void; header?: React.ReactNode; children: React.ReactNode}) {
  const sheet = useSheet();
  return (
    <SafeModal visible onRequestClose={props.onDismiss}>
      <Pressable style={[styles.scrim, sheet.scrim]} onPress={props.onDismiss} accessibilityRole="button" accessibilityLabel={`Dismiss ${props.extensionName}`}>
        <Pressable style={[styles.card, sheet.card]} onPress={() => undefined} accessible={false} accessibilityLabel={props.extensionName}>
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
  return (
    <>
      {prompt.validation ? (
        <Text style={[styles.validation, {color: VALIDATION_COLOR[prompt.validation.severity]}]} accessibilityLabel="Validation message">
          {prompt.validation.message}
        </Text>
      ) : null}
      {prompt.busy ? <View style={styles.busy} accessibilityLabel="Busy" /> : null}
    </>
  );
}

function OkButton({onPress, enabled}: {onPress: () => void; enabled: boolean}) {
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

function PickCard({prompt}: {prompt: Pick}) {
  const [filter, type] = useTyped(prompt);
  const [chosen, setChosen] = useState(prompt.selected);
  useEffect(() => setChosen(prompt.selected), [prompt.selected]);
  const dismiss = () => dismissCard(prompt);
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
      <TextInput
        value={filter}
        onChangeText={type}
        onKeyPress={escapeKey(dismiss)}
        autoFocus
        autoCapitalize="none"
        autoCorrect={false}
        placeholder={prompt.placeHolder}
        placeholderTextColor="#777"
        accessibilityLabel="Filter"
        style={styles.input}
      />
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
  const [text, type] = useTyped(prompt);
  const dismiss = () => dismissCard(prompt);
  const submit = () => prompt.send({event: 'accept'});
  return (
    <Card extensionName={prompt.extensionName} reason={prompt.reason} onDismiss={dismiss} header={<Header prompt={prompt} />}>
      <TextInput
        value={text}
        onChangeText={type}
        onSubmitEditing={submit}
        onKeyPress={escapeKey(dismiss)}
        autoFocus
        autoCapitalize="none"
        placeholder={prompt.placeHolder}
        placeholderTextColor="#777"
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

const ERROR_COLOR = '#c72e2e';
const CHIP_GAP = 12;
const CHIP_SIZE = 44;
const WARNING_COLOR = '#8a6500';

export function ExtensionRequests() {
  const first = usePanels(s => s.waiting[0]);
  const count = usePanels(s => s.waiting.length);
  const hidden = usePanels(s => s.chipHidden);
  const waiting = usePanels(s => s.waiting);
  const drawerOpen = useExtensionFocus(s => s.drawerOpen);
  const [expanded, setExpanded] = useState(false);
  const {width, height} = useWindowDimensions();
  const layoutMode = useLayoutMode();
  const keyboard = useKeyboardInset();
  if (!first || hidden || drawerOpen) {
    return null;
  }
  const {extensionId, extensionName, kind} = first.request;
  const newest = waiting[waiting.length - 1].request;
  const color = waiting.some(w => w.request.severity === 'error')
    ? ERROR_COLOR
    : newest.severity === 'warning'
      ? WARNING_COLOR
      : undefined;
  const shortened = shortName(extensionName) !== safeName(extensionName);
  const shownName = expanded ? safeName(extensionName) : shortName(extensionName);
  const suffix = kind === 'message' ? (first.request.severity === 'info' ? 'has a message' : 'reported a problem') : 'needs your attention';
  const open = () => (extensionId ? useExtensionFocus.getState().focus(extensionId) : showRequest(first.id));
  // The app root already lifts the shell above the keyboard, so only the bars below the chip count.
  // The extra-keys row (Esc, Tab, arrows) shows above the keyboard while it is open.
  const bottom =
    CHIP_GAP + STATUS_BAR_HEIGHT + (layoutMode === 'agent' ? ACTIVITY_BAR_SIZE : 0) + (keyboard > 0 ? EXTRA_KEYS_HEIGHT : 0);
  const compact = keyboard > 0 && bottom + CHIP_SIZE > (height - keyboard) / 4;
  const background = color ? {backgroundColor: color} : null;
  if (compact) {
    return (
      <Pressable
        style={[styles.request, styles.compact, {bottom}, background]}
        onPress={open}
        accessibilityRole="button"
        accessibilityLabel="Open extension request">
        <Text style={styles.label}>!</Text>
      </Pressable>
    );
  }
  return (
    <View style={[styles.request, {bottom, maxWidth: width - 2 * CHIP_GAP}, background]}>
      <Pressable style={styles.requestText} onPress={open} accessibilityRole="button" accessibilityLabel="Open extension request">
        {count > 1 ? (
          <Text style={styles.label}>{count} extensions need your attention</Text>
        ) : (
          <Text style={styles.label} numberOfLines={expanded ? 2 : 1}>
            <ExtensionName onColor numberOfLines={expanded ? 2 : 1}>{shownName}</ExtensionName> {suffix}
          </Text>
        )}
      </Pressable>
      {count === 1 && shortened ? (
        <Pressable style={styles.dismiss} onPress={() => setExpanded(e => !e)} accessibilityRole="button" accessibilityLabel="Show full name">
          <Text style={styles.label}>{expanded ? '▾' : '▸'}</Text>
        </Pressable>
      ) : null}
      <Pressable style={styles.dismiss} onPress={hideChip} accessibilityRole="button" accessibilityLabel="Dismiss">
        <Text style={styles.label}>X</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: {flex: 1, justifyContent: 'flex-start', padding: 16},
  card: {backgroundColor: '#2d2d2d', borderRadius: 6, padding: 16, flexShrink: 1},
  title: {color: '#fff', fontWeight: '700'},
  reason: {color: '#aaa', fontSize: 13, marginBottom: 12},
  input: {
    backgroundColor: '#1e1e1e',
    color: '#fff',
    minHeight: 44,
    paddingHorizontal: 10,
    borderRadius: 4,
    marginBottom: 8,
  },
  list: {flexGrow: 0},
  header: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between'},
  back: {minHeight: 44, minWidth: 44, justifyContent: 'center'},
  backLabel: {color: '#4daafc', fontSize: 16},
  ok: {minHeight: 44, justifyContent: 'center', alignItems: 'center', backgroundColor: '#0e639c', marginTop: 8},
  okDisabled: {opacity: 0.4},
  okLabel: {color: '#fff', fontWeight: '700', fontSize: 16},
  validation: {fontSize: 13, marginBottom: 8},
  busy: {height: 2, backgroundColor: '#0e639c', marginBottom: 8},
  separator: {color: '#aaa', fontSize: 11, letterSpacing: 1, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4},
  row: {minHeight: 44, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16},
  rowText: {flexShrink: 1, justifyContent: 'center'},
  box: {width: 20, height: 20, borderRadius: 3, borderWidth: 2, borderColor: '#aaa', marginRight: 12},
  boxChecked: {backgroundColor: '#0e639c', borderColor: '#0e639c'},
  label: {color: '#eee', fontSize: 16},
  detail: {color: '#aaa', fontSize: 13},
  progress: {position: 'absolute', left: 0, right: 0, bottom: 28, backgroundColor: '#2d2d2d', paddingHorizontal: 16, paddingVertical: 8},
  request: {
    position: 'absolute',
    right: CHIP_GAP,
    minHeight: CHIP_SIZE,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0e639c',
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#ffffff33',
    elevation: 8,
  },
  compact: {width: CHIP_SIZE, justifyContent: 'center', borderRadius: CHIP_SIZE / 2},
  requestText: {minHeight: 44, justifyContent: 'center', paddingLeft: 16, flexShrink: 1},
  dismiss: {width: 44, height: 44, alignItems: 'center', justifyContent: 'center'},
});
