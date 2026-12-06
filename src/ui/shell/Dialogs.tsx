/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { FileEntry } from '../../services/vscode-types';
import type { TaskDTO } from '../../host/tasks';
import type { WorkspaceSymbolHit } from '../../host/languageFeatures';
import type { CodeActionDTO } from '../monaco/protocol';
import { COLOR_THEME_IDS } from '../../host/themes';
import { filterFiles } from '../commands';
import { LicensesView } from '../LicensesView';
import { CardModal, onEscapeKey } from '../overlays/CardModal';
import { shared } from './styles';

export type NameKind = 'new' | 'file' | 'folder' | 'rename' | 'copy' | 'goto' | null;
const NAME_TITLE: Record<Exclude<NameKind, null>, string> = {
  new: 'New file',
  file: 'New file',
  folder: 'New folder',
  rename: 'Rename',
  copy: 'Copy as',
  goto: 'Go to Line',
};

export function QuickOpenDialog(props: {
  visible: boolean;
  query: string;
  onQuery: (query: string) => void;
  files: Array<FileEntry>;
  onClose: () => void;
  onOpenFile: (file: FileEntry) => void;
}) {
  return (
    <CardModal visible={props.visible} onClose={props.onClose} title="Go to File">
      <TextInput
        value={props.query}
        onChangeText={props.onQuery}
        onKeyPress={onEscapeKey(props.onClose)}
        autoFocus
        autoCapitalize="none"
        autoCorrect={false}
        placeholder="Filename"
        placeholderTextColor="#777"
        style={shared.input}
      />
      <ScrollView style={styles.quickList} keyboardShouldPersistTaps="handled" nestedScrollEnabled>
        {filterFiles(props.query, props.files).map((file) => (
          <Pressable key={file.uri} style={shared.menuRow} onPress={() => props.onOpenFile(file)}>
            <Text style={shared.menuLabel}>{file.name}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </CardModal>
  );
}

export function NameDialog(props: {
  kind: NameKind;
  value: string;
  onValue: (value: string) => void;
  onClose: () => void;
  onOk: () => void;
}) {
  return (
    <CardModal
      visible={props.kind !== null}
      onClose={props.onClose}
      title={props.kind ? NAME_TITLE[props.kind] : undefined}
    >
      <TextInput
        value={props.value}
        onChangeText={props.onValue}
        onKeyPress={onEscapeKey(props.onClose)}
        autoFocus
        style={shared.input}
        placeholderTextColor="#777"
      />
      <View style={shared.cardRow}>
        <Pressable onPress={props.onClose} style={shared.cardBtn}>
          <Text style={shared.menuLabel}>Cancel</Text>
        </Pressable>
        <Pressable onPress={props.onOk} style={[shared.cardBtn, shared.cardOk]}>
          <Text style={shared.primaryLabel}>OK</Text>
        </Pressable>
      </View>
    </CardModal>
  );
}

export function SettingsDialog(props: {
  visible: boolean;
  error: string;
  fontSize: number;
  themeId: string;
  onClose: () => void;
  onBumpFont: (delta: number) => void;
  onApplyTheme: (id: string) => void;
  onOpenLicenses: () => void;
  onCheckUpdates: () => void;
}) {
  return (
    <CardModal visible={props.visible} onClose={props.onClose} title="Settings">
      {props.error ? <Text style={shared.err}>{props.error}</Text> : null}
      <Text style={[shared.menuLabel, styles.settingSection]}>editor.fontSize · {props.fontSize}px</Text>
      <View style={shared.cardRow}>
        <Pressable
          onPress={() => props.onBumpFont(-1)}
          style={styles.settingBtn}
          accessibilityLabel="Decrease Font Size"
        >
          <Text style={shared.menuLabel}>−</Text>
        </Pressable>
        <Pressable
          onPress={() => props.onBumpFont(1)}
          style={styles.settingBtn}
          accessibilityLabel="Increase Font Size"
        >
          <Text style={shared.menuLabel}>+</Text>
        </Pressable>
      </View>
      <Text style={[shared.menuLabel, styles.settingSection]}>Color Theme</Text>
      {COLOR_THEME_IDS.map(id => (
        <Pressable
          key={id}
          onPress={() => props.onApplyTheme(id)}
          style={styles.settingRow}
          accessibilityLabel={id}
        >
          <Text style={shared.menuLabel}>
            {id}
            {props.themeId === id ? ' · on' : ''}
          </Text>
        </Pressable>
      ))}
      <Pressable
        style={styles.settingRow}
        accessibilityLabel="Open-source licenses"
        testID="settings-licenses"
        onPress={() => {
          props.onClose();
          props.onOpenLicenses();
        }}
      >
        <Text style={shared.menuLabel}>Open-source licenses</Text>
      </Pressable>
      <Pressable
        style={styles.settingRow}
        accessibilityLabel="Check for updates"
        testID="settings-check-updates"
        onPress={() => {
          props.onClose();
          props.onCheckUpdates();
        }}
      >
        <Text style={shared.menuLabel}>Check for updates</Text>
      </Pressable>
    </CardModal>
  );
}

export function LicensesDialog(props: { visible: boolean; onClose: () => void }) {
  return (
    <CardModal
      visible={props.visible}
      onClose={props.onClose}
      title="Open-Source Licenses"
      scroll={false}>
      <LicensesView />
    </CardModal>
  );
}

export function VsixDialog(props: {
  visible: boolean;
  error: string;
  path: string;
  onPath: (path: string) => void;
  onClose: () => void;
  onInstall: () => void;
}) {
  return (
    <CardModal visible={props.visible} onClose={props.onClose} title="Install from VSIX">
      {props.error ? <Text style={shared.err}>{props.error}</Text> : null}
      <TextInput
        value={props.path}
        onChangeText={props.onPath}
        onKeyPress={onEscapeKey(props.onClose)}
        autoFocus
        autoCapitalize="none"
        autoCorrect={false}
        placeholder="file:// path under workspace"
        placeholderTextColor="#777"
        style={shared.input}
      />
      <View style={shared.cardRow}>
        <Pressable onPress={props.onClose} style={shared.cardBtn}>
          <Text style={shared.menuLabel}>Cancel</Text>
        </Pressable>
        <Pressable onPress={props.onInstall} style={[shared.cardBtn, shared.cardOk]}>
          <Text style={shared.primaryLabel}>Install</Text>
        </Pressable>
      </View>
    </CardModal>
  );
}

export function TaskDialog(props: {
  visible: boolean;
  tasks: TaskDTO[];
  onClose: () => void;
  onStart: (id: string) => void;
}) {
  return (
    <CardModal visible={props.visible} onClose={props.onClose} title="Run Task">
      {props.tasks.map((task) => (
        <Pressable
          key={task.id}
          style={shared.menuRow}
          onPress={() => props.onStart(task.id)}
          accessibilityLabel={task.label}
        >
          <Text style={shared.menuLabel}>{task.label}</Text>
        </Pressable>
      ))}
    </CardModal>
  );
}

export function SymbolDialog(props: {
  visible: boolean;
  query: string;
  onQuery: (query: string) => void;
  hits: WorkspaceSymbolHit[];
  onClose: () => void;
  onPick: (hit: WorkspaceSymbolHit) => void;
}) {
  return (
    <CardModal visible={props.visible} onClose={props.onClose} title="Go to Symbol in Workspace">
      <TextInput
        value={props.query}
        onChangeText={props.onQuery}
        onKeyPress={onEscapeKey(props.onClose)}
        autoFocus
        autoCapitalize="none"
        autoCorrect={false}
        placeholder="Symbol name"
        accessibilityLabel="Symbol name"
        placeholderTextColor="#777"
        style={shared.input}
      />
      <ScrollView style={styles.quickList} keyboardShouldPersistTaps="handled" nestedScrollEnabled>
        {props.hits.map((hit) => (
          <Pressable
            key={`${hit.uri}:${hit.line}:${hit.name}`}
            style={shared.menuRow}
            onPress={() => props.onPick(hit)}
            accessibilityRole="button"
            accessibilityLabel={hit.name}
          >
            <Text style={shared.menuLabel}>{hit.name}</Text>
            <Text style={shared.menuLabel}>{hit.containerName || hit.uri.split('/').pop()}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </CardModal>
  );
}

export function CodeActionsDialog(props: { actions: CodeActionDTO[]; onClose: (picked?: CodeActionDTO) => void }) {
  return (
    <CardModal visible={props.actions.length > 0} onClose={() => props.onClose()} title="Code Actions">
      {props.actions.map((action) => (
        <Pressable
          key={`${action.handle}:${action.cacheId}:${action.index}`}
          style={shared.menuRow}
          onPress={() => props.onClose(action)}
          accessibilityLabel={action.title}
        >
          <Text style={shared.menuLabel}>{action.title}</Text>
        </Pressable>
      ))}
    </CardModal>
  );
}

const styles = StyleSheet.create({
  settingRow: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 12,
    marginTop: 8,
    borderWidth: 1,
    borderColor: '#3c3c3c',
    borderRadius: 4,
    backgroundColor: '#2d2d2d',
  },
  settingBtn: {
    minHeight: 44,
    minWidth: 56,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: '#3c3c3c',
    borderRadius: 4,
    backgroundColor: '#2d2d2d',
  },
  settingSection: { color: '#9d9d9d', fontSize: 13, marginTop: 16 },
  quickList: { maxHeight: 280 },
});
