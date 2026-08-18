/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useCallback, useEffect, useRef, useState} from 'react';
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {createFileService} from '../services/HeadlessHost';
import {FileAccessError} from '../services/AndroidFileService';
import {useWorkspaceStore} from '../services/workspaceStore';
import type {FileEntry} from '../services/vscode-types';
import {EDITOR_COMMANDS, filterCommands, filterFiles} from './commands';
import {EmptyWorkspace} from './EmptyWorkspace';
import {FileTree} from './FileTree';
import {languageLabel, languageOf} from './languageOf';
import {MonacoEditor, type MonacoHandle} from './MonacoEditor';
import {MAX_SEARCH_HITS, searchInText, takeHits, type SearchHit} from './searchHits';

type NameKind = 'new' | 'rename' | 'copy' | 'goto' | null;
type Tab = {uri: string; name: string};
const MIN_FONT = 10;
const MAX_FONT = 22;

export function EditorShell() {
  const monaco = useRef<MonacoHandle>(null);
  const filesRef = useRef<ReturnType<typeof createFileService> | null>(null);
  const files = () => {
    if (!filesRef.current) {
      filesRef.current = createFileService();
    }
    return filesRef.current;
  };
  const workspaceUri = useWorkspaceStore(s => s.workspaceUri);
  const selectedUri = useWorkspaceStore(s => s.selectedUri);
  const dirty = useWorkspaceStore(s => s.dirty);
  const expanded = useWorkspaceStore(s => s.expanded);
  const setWorkspaceUri = useWorkspaceStore(s => s.setWorkspaceUri);
  const setSelectedUri = useWorkspaceStore(s => s.setSelectedUri);
  const setDirty = useWorkspaceStore(s => s.setDirty);
  const setExpanded = useWorkspaceStore(s => s.setExpanded);
  const reset = useWorkspaceStore(s => s.reset);
  const [entries, setEntries] = useState<Array<FileEntry>>([]);
  const [childrenByUri, setChildrenByUri] = useState<Record<string, Array<FileEntry>>>({});
  const [error, setError] = useState<string | null>(null);
  const [saveArmed, setSaveArmed] = useState(false);
  const [status, setStatus] = useState('');
  const [treeOpen, setTreeOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [termOpen, setTermOpen] = useState(false);
  const [termCmd, setTermCmd] = useState('');
  const [termLog, setTermLog] = useState('');
  const [nameKind, setNameKind] = useState<NameKind>(null);
  const [nameValue, setNameValue] = useState('');
  const [lang, setLang] = useState('plaintext');
  const [bootDone, setBootDone] = useState(false);
  const [tabs, setTabs] = useState<Array<Tab>>([]);
  const [line, setLine] = useState(1);
  const [col, setCol] = useState(1);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState('');
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickQuery, setQuickQuery] = useState('');
  const [quickFiles, setQuickFiles] = useState<Array<FileEntry>>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchHits, setSearchHits] = useState<Array<SearchHit>>([]);
  const [searchNote, setSearchNote] = useState('');
  const [wrapOn, setWrapOn] = useState(false);
  const [fontSize, setFontSize] = useState(12);
  const selectedName = entries.concat(Object.values(childrenByUri).flat()).find(e => e.uri === selectedUri)
    ?.name ?? tabs.find(t => t.uri === selectedUri)?.name;

  const refresh = useCallback(async (tree: string) => {
    const listed = await files().list(tree, tree);
    setEntries(listed);
  }, []);

  useEffect(() => {
    const last = files().restoreLastTree();
    if (last) {
      setWorkspaceUri(last);
      void refresh(last).catch(err => {
        setError(err instanceof Error ? err.message : String(err));
      });
    }
    setBootDone(true);
  }, [refresh, setWorkspaceUri]);

  const openFolder = async () => {
    try {
      const uri = await files().pickTree();
      setWorkspaceUri(uri);
      setTabs([]);
      await refresh(uri);
      setError(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (message.includes('CANCELLED')) {
        return;
      }
      setError(message);
    }
  };

  const loadFile = async (entry: FileEntry, line?: number) => {
    if (!workspaceUri) {
      return;
    }
    try {
      const text = await files().read(workspaceUri, entry.uri);
      const nextLang = languageOf(entry.name);
      monaco.current?.load(text, nextLang);
      if (line && line > 0) {
        monaco.current?.goto(line);
      }
      setLang(nextLang);
      setSelectedUri(entry.uri);
      setDirty(false);
      setTreeOpen(false);
      setQuickOpen(false);
      setSearchOpen(false);
      setTabs(prev =>
        prev.some(t => t.uri === entry.uri) ? prev : [...prev, {uri: entry.uri, name: entry.name}],
      );
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const onOpenFile = (entry: FileEntry) => {
    if (dirty) {
      Alert.alert('Discard changes?', 'Unsaved edits will be lost.', [
        {text: 'Cancel', style: 'cancel'},
        {text: 'Discard', style: 'destructive', onPress: () => void loadFile(entry)},
      ]);
      return;
    }
    void loadFile(entry);
  };

  const closeTab = (uri: string) => {
    const next = tabs.filter(t => t.uri !== uri);
    setTabs(next);
    if (selectedUri !== uri) {
      return;
    }
    const fallback = next[next.length - 1];
    if (fallback) {
      void loadFile({...fallback, type: 'file'});
      return;
    }
    setSelectedUri(null);
    monaco.current?.load('', 'plaintext');
    setLang('plaintext');
    setDirty(false);
  };

  const onOpenDir = async (entry: FileEntry) => {
    if (!workspaceUri) {
      return;
    }
    if (expanded[entry.uri]) {
      setExpanded(entry.uri, false);
      return;
    }
    try {
      const kids = await files().list(workspaceUri, entry.uri);
      setChildrenByUri(prev => ({...prev, [entry.uri]: kids}));
      setExpanded(entry.uri, true);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const onSave = () => {
    if (!dirty) {
      return;
    }
    setSaveArmed(true);
    monaco.current?.requestSave();
  };

  const onText = async (text: string) => {
    setSaveArmed(false);
    if (!workspaceUri || !selectedUri) {
      return;
    }
    try {
      await files().write(workspaceUri, selectedUri, text);
      setDirty(false);
      setStatus('Saved');
      await refresh(workspaceUri);
    } catch (err) {
      setDirty(true);
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const confirmIfDirty = (action: () => void) => {
    if (!dirty) {
      action();
      return;
    }
    Alert.alert('Discard changes?', 'Unsaved edits will be lost.', [
      {text: 'Cancel', style: 'cancel'},
      {text: 'Discard', style: 'destructive', onPress: action},
    ]);
  };

  const closeFolder = () => {
    confirmIfDirty(() => {
      if (workspaceUri) {
        files().releaseTree(workspaceUri);
      }
      reset();
      setEntries([]);
      setChildrenByUri({});
      setTabs([]);
      setLang('plaintext');
    });
  };

  const runNamed = async () => {
    const name = nameValue.trim();
    const kind = nameKind;
    setNameKind(null);
    setNameValue('');
    if (!kind) {
      return;
    }
    if (kind === 'goto') {
      const line = Number(name);
      if (Number.isInteger(line) && line > 0) {
        monaco.current?.goto(line);
      }
      return;
    }
    if (!workspaceUri || !name) {
      return;
    }
    try {
      if (kind === 'new') {
        const created = await files().create(workspaceUri, workspaceUri, name);
        await refresh(workspaceUri);
        await loadFile(created);
      } else if (kind === 'rename' && selectedUri) {
        const next = await files().rename(workspaceUri, selectedUri, name);
        setSelectedUri(next);
        setLang(languageOf(name));
        setTabs(prev => prev.map(t => (t.uri === selectedUri ? {uri: next, name} : t)));
        await refresh(workspaceUri);
      } else if (kind === 'copy' && selectedUri) {
        await files().copy(workspaceUri, selectedUri, workspaceUri, name);
        await refresh(workspaceUri);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const deleteSelected = () => {
    if (!workspaceUri || !selectedUri) {
      return;
    }
    Alert.alert('Delete file?', selectedName ?? 'This file will be removed.', [
      {text: 'Cancel', style: 'cancel'},
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await files().remove(workspaceUri, selectedUri);
              setTabs(prev => prev.filter(t => t.uri !== selectedUri));
              setSelectedUri(null);
              monaco.current?.load('', 'plaintext');
              setLang('plaintext');
              setDirty(false);
              await refresh(workspaceUri);
            } catch (err) {
              setError(err instanceof Error ? err.message : String(err));
            }
          })();
        },
      },
    ]);
  };

  const runTerm = async () => {
    try {
      const result = await files().runCommand(termCmd);
      const extra = result.stderr ? `\n${result.stderr}` : '';
      setTermLog(prev => `${prev}$ ${termCmd}\n${result.stdout}${extra}\n`);
      setError(null);
    } catch (err) {
      setTermLog(prev => `${prev}$ ${termCmd}\n${err instanceof Error ? err.message : String(err)}\n`);
    }
  };

  const openQuickOpen = async () => {
    if (!workspaceUri) {
      return;
    }
    try {
      setQuickFiles(await files().walkFiles(workspaceUri, workspaceUri));
      setQuickQuery('');
      setQuickOpen(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const runSearch = async () => {
    if (!workspaceUri) {
      return;
    }
    const q = searchQuery.trim();
    if (!q) {
      setSearchHits([]);
      setSearchNote('');
      return;
    }
    try {
      const listed = await files().walkFiles(workspaceUri, workspaceUri);
      let hits: Array<SearchHit> = [];
      for (const file of listed) {
        if (hits.length >= MAX_SEARCH_HITS) {
          break;
        }
        try {
          const text = await files().read(workspaceUri, file.uri);
          hits = takeHits(hits, searchInText(text, q, file));
        } catch (err) {
          if (err instanceof FileAccessError && err.code === 'OVERSIZE') {
            continue;
          }
          throw err;
        }
      }
      setSearchHits(hits);
      setSearchNote(hits.length ? `${hits.length} hits` : 'No hits');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const bumpFont = (delta: number) => {
    const next = Math.min(MAX_FONT, Math.max(MIN_FONT, fontSize + delta));
    setFontSize(next);
    monaco.current?.font(next);
  };

  const closePalette = () => {
    setPaletteOpen(false);
    setPaletteQuery('');
  };
  const closeQuickOpen = () => {
    setQuickOpen(false);
    setQuickQuery('');
  };
  const closeSearch = () => {
    setSearchOpen(false);
    setSearchQuery('');
    setSearchHits([]);
    setSearchNote('');
  };

  const runCommand = (id: string) => {
    closePalette();
    if (id === 'save') {
      onSave();
    } else if (id === 'newFile') {
      setNameKind('new');
      setNameValue('untitled.txt');
    } else if (id === 'find') {
      monaco.current?.find();
    } else if (id === 'replace') {
      monaco.current?.replace();
    } else if (id === 'gotoLine') {
      setNameKind('goto');
      setNameValue(String(line));
    } else if (id === 'searchFiles') {
      setSearchQuery('');
      setSearchHits([]);
      setSearchNote('');
      setSearchOpen(true);
    } else if (id === 'quickOpen') {
      void openQuickOpen();
    } else if (id === 'wordWrap') {
      const next = !wrapOn;
      setWrapOn(next);
      monaco.current?.wrap(next);
    } else if (id === 'fontUp') {
      bumpFont(1);
    } else if (id === 'fontDown') {
      bumpFont(-1);
    } else if (id === 'terminal') {
      setTermOpen(open => !open);
    } else if (id === 'closeFolder') {
      closeFolder();
    }
  };

  if (!bootDone) {
    return <View style={styles.root} />;
  }

  if (!workspaceUri) {
    return (
      <View style={styles.root}>
        {error ? <Text style={styles.err}>{error}</Text> : null}
        <EmptyWorkspace onCreateFolder={() => void openFolder()} onOpenFolder={() => void openFolder()} />
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <View style={styles.toolbar}>
        <Pressable onPress={() => setTreeOpen(true)} style={styles.iconBtn} accessibilityLabel="Files">
          <Text style={styles.icon}>☰</Text>
        </Pressable>
        <Text style={styles.title} numberOfLines={1}>
          {selectedName ?? 'BRcode'}
        </Text>
        <Pressable
          onPress={() => {
            setPaletteQuery('');
            setPaletteOpen(true);
          }}
          style={styles.iconBtn}
          accessibilityLabel="Command palette">
          <Text style={styles.icon}>⌘</Text>
        </Pressable>
        <Pressable onPress={() => setTermOpen(true)} style={styles.iconBtn} accessibilityLabel="Terminal">
          <Text style={styles.icon}>{'>_'}</Text>
        </Pressable>
        <Pressable onPress={() => setMenuOpen(true)} style={styles.iconBtn} accessibilityLabel="Menu">
          <Text style={styles.icon}>⋮</Text>
        </Pressable>
      </View>
      {tabs.length ? (
        <ScrollView horizontal style={styles.tabBar} contentContainerStyle={styles.tabRow}>
          {tabs.map(tab => (
            <View key={tab.uri} style={[styles.tab, tab.uri === selectedUri && styles.tabActive]}>
              <Pressable onPress={() => onOpenFile({...tab, type: 'file'})} style={styles.tabHit}>
                <Text style={styles.tabLabel} numberOfLines={1}>
                  {tab.name}
                  {dirty && tab.uri === selectedUri ? ' •' : ''}
                </Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  if (tab.uri === selectedUri) {
                    confirmIfDirty(() => closeTab(tab.uri));
                    return;
                  }
                  closeTab(tab.uri);
                }}
                accessibilityLabel={`Close ${tab.name}`}
                style={styles.tabClose}>
                <Text style={styles.tabCloseLabel}>×</Text>
              </Pressable>
            </View>
          ))}
        </ScrollView>
      ) : null}
      {error ? <Text style={styles.err}>{error}</Text> : null}
      {status ? <Text style={styles.status}>{status}</Text> : null}
      <View style={styles.editor}>
        <MonacoEditor
          ref={monaco}
          saveArmed={saveArmed}
          onDirty={setDirty}
          onText={text => void onText(text)}
          onCursor={(nextLine, nextCol) => {
            setLine(nextLine);
            setCol(nextCol);
          }}
        />
      </View>
      <View style={styles.statusBar}>
        <Text style={styles.statusText}>
          Ln {line}, Col {col}
        </Text>
        <Text style={styles.statusText}>{dirty ? 'Modified' : 'Saved'}</Text>
        <Text style={styles.statusText}>{wrapOn ? 'Wrap' : 'No wrap'}</Text>
        <Text style={styles.statusText}>{fontSize}px</Text>
        <Text style={styles.statusText}>{languageLabel(lang)}</Text>
      </View>

      <Modal visible={treeOpen} animationType="fade" transparent onRequestClose={() => setTreeOpen(false)}>
        <View style={styles.overlayRow}>
          <View style={styles.drawer}>
            <Text style={styles.drawerTitle}>Files</Text>
            <ScrollView>
              <FileTree
                entries={entries}
                expanded={expanded}
                childrenByUri={childrenByUri}
                onOpenFile={onOpenFile}
                onOpenDir={entry => void onOpenDir(entry)}
              />
            </ScrollView>
          </View>
          <Pressable style={styles.scrim} onPress={() => setTreeOpen(false)} />
        </View>
      </Modal>

      <Modal visible={menuOpen} animationType="fade" transparent onRequestClose={() => setMenuOpen(false)}>
        <Pressable style={styles.menuScrim} onPress={() => setMenuOpen(false)}>
          <View style={styles.menu}>
            {[
              ['Save', () => onSave()],
              ['New file', () => { setNameKind('new'); setNameValue('untitled.txt'); }],
              ['Rename', () => { setNameKind('rename'); setNameValue(selectedName ?? ''); }],
              ['Copy', () => { setNameKind('copy'); setNameValue(selectedName ? `copy-${selectedName}` : 'copy.txt'); }],
              ['Delete', () => deleteSelected()],
              ['Find', () => monaco.current?.find()],
              ['Replace', () => monaco.current?.replace()],
              ['Search in Files', () => {
                setSearchQuery('');
                setSearchHits([]);
                setSearchNote('');
                setSearchOpen(true);
              }],
              ['Go to File', () => void openQuickOpen()],
              ['Go to Line', () => { setNameKind('goto'); setNameValue(String(line)); }],
              ['Close folder', () => closeFolder()],
            ].map(([label, action]) => (
              <Pressable
                key={label as string}
                style={styles.menuRow}
                onPress={() => {
                  setMenuOpen(false);
                  (action as () => void)();
                }}>
                <Text style={styles.menuLabel}>{label as string}</Text>
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Modal>

      <Modal visible={paletteOpen} animationType="fade" transparent onRequestClose={closePalette}>
        <Pressable style={styles.centerScrim} onPress={closePalette}>
          <Pressable style={styles.card} onPress={() => undefined}>
            <Text style={styles.cardTitle}>Command Palette</Text>
            <TextInput
              value={paletteQuery}
              onChangeText={setPaletteQuery}
              onKeyPress={onEscapeKey(closePalette)}
              autoFocus
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="Type a command"
              placeholderTextColor="#777"
              style={styles.input}
            />
            {filterCommands(paletteQuery, EDITOR_COMMANDS).map(cmd => (
              <Pressable key={cmd.id} style={styles.menuRow} onPress={() => runCommand(cmd.id)}>
                <Text style={styles.menuLabel}>{cmd.title}</Text>
              </Pressable>
            ))}
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={quickOpen} animationType="fade" transparent onRequestClose={closeQuickOpen}>
        <Pressable style={styles.centerScrim} onPress={closeQuickOpen}>
          <Pressable style={styles.card} onPress={() => undefined}>
            <Text style={styles.cardTitle}>Go to File</Text>
            <TextInput
              value={quickQuery}
              onChangeText={setQuickQuery}
              onKeyPress={onEscapeKey(closeQuickOpen)}
              autoFocus
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="Filename"
              placeholderTextColor="#777"
              style={styles.input}
            />
            <ScrollView style={styles.quickList} keyboardShouldPersistTaps="handled">
              {filterFiles(quickQuery, quickFiles).map(file => (
                <Pressable key={file.uri} style={styles.menuRow} onPress={() => onOpenFile(file)}>
                  <Text style={styles.menuLabel}>{file.name}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={searchOpen} animationType="fade" transparent onRequestClose={closeSearch}>
        <Pressable style={styles.centerScrim} onPress={closeSearch}>
          <Pressable style={styles.card} onPress={() => undefined}>
            <Text style={styles.cardTitle}>Search in Files</Text>
            <TextInput
              value={searchQuery}
              onChangeText={setSearchQuery}
              onKeyPress={onEscapeKey(closeSearch)}
              onSubmitEditing={() => void runSearch()}
              autoFocus
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="Query"
              placeholderTextColor="#777"
              style={styles.input}
            />
            <Pressable onPress={() => void runSearch()} style={[styles.cardOk, styles.searchRun]}>
              <Text style={styles.primaryLabel}>Search</Text>
            </Pressable>
            {searchNote ? <Text style={styles.searchNote}>{searchNote}</Text> : null}
            <ScrollView style={styles.quickList} keyboardShouldPersistTaps="handled">
              {searchHits.map(hit => (
                <Pressable
                  key={`${hit.uri}:${hit.line}:${hit.preview}`}
                  style={styles.menuRow}
                  onPress={() => {
                    const entry = {uri: hit.uri, name: hit.name, type: 'file' as const};
                    if (dirty) {
                      Alert.alert('Discard changes?', 'Unsaved edits will be lost.', [
                        {text: 'Cancel', style: 'cancel'},
                        {
                          text: 'Discard',
                          style: 'destructive',
                          onPress: () => void loadFile(entry, hit.line),
                        },
                      ]);
                      return;
                    }
                    void loadFile(entry, hit.line);
                  }}>
                  <Text style={styles.menuLabel}>
                    {hit.name}:{hit.line}
                  </Text>
                  <Text style={styles.hitPreview} numberOfLines={1}>
                    {hit.preview}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={nameKind !== null} animationType="fade" transparent onRequestClose={() => setNameKind(null)}>
        <Pressable style={styles.centerScrim} onPress={() => setNameKind(null)}>
          <Pressable style={styles.card} onPress={() => undefined}>
            <Text style={styles.cardTitle}>
              {nameKind === 'new'
                ? 'New file'
                : nameKind === 'rename'
                  ? 'Rename'
                  : nameKind === 'goto'
                    ? 'Go to Line'
                    : 'Copy as'}
            </Text>
            <TextInput
              value={nameValue}
              onChangeText={setNameValue}
              onKeyPress={onEscapeKey(() => setNameKind(null))}
              autoFocus
              style={styles.input}
              placeholderTextColor="#777"
            />
            <View style={styles.cardRow}>
              <Pressable onPress={() => setNameKind(null)} style={styles.cardBtn}>
                <Text style={styles.menuLabel}>Cancel</Text>
              </Pressable>
              <Pressable onPress={() => void runNamed()} style={[styles.cardBtn, styles.cardOk]}>
                <Text style={styles.primaryLabel}>OK</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={termOpen} animationType="slide" transparent onRequestClose={() => setTermOpen(false)}>
        <View style={styles.termWrap}>
          <View style={styles.termBar}>
            <Text style={styles.drawerTitle}>Terminal</Text>
            <Pressable onPress={() => setTermOpen(false)} style={styles.iconBtn}>
              <Text style={styles.icon}>✕</Text>
            </Pressable>
          </View>
          <ScrollView style={styles.termLog}>
            <Text style={styles.termText}>{termLog || 'In-app probe. Cwd is the app files dir.'}</Text>
          </ScrollView>
          <View style={styles.termInputRow}>
            <TextInput
              value={termCmd}
              onChangeText={setTermCmd}
              onSubmitEditing={() => void runTerm()}
              autoCapitalize="none"
              autoCorrect={false}
              style={styles.termInput}
              placeholder="echo hi"
              placeholderTextColor="#777"
            />
            <Pressable onPress={() => void runTerm()} style={styles.cardOk}>
              <Text style={styles.primaryLabel}>Run</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1, backgroundColor: '#1e1e1e'},
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
    paddingHorizontal: 4,
    backgroundColor: '#2d2d2d',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#111',
    gap: 4,
  },
  iconBtn: {minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center'},
  icon: {color: '#ccc', fontSize: 18},
  title: {color: '#fff', fontSize: 15, fontWeight: '600', flex: 1},
  err: {color: '#f66', paddingHorizontal: 12, paddingVertical: 4},
  status: {color: '#9f9', paddingHorizontal: 12},
  editor: {flex: 1, minWidth: 0},
  tabBar: {maxHeight: 40, backgroundColor: '#252526', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#111'},
  tabRow: {alignItems: 'center', paddingHorizontal: 4},
  tab: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 36,
    paddingLeft: 10,
    marginRight: 4,
    backgroundColor: '#2d2d2d',
    borderRadius: 4,
  },
  tabActive: {backgroundColor: '#1e1e1e', borderColor: '#007acc', borderWidth: StyleSheet.hairlineWidth},
  tabHit: {maxWidth: 140, minHeight: 36, justifyContent: 'center'},
  tabLabel: {color: '#ccc', fontSize: 13},
  tabClose: {minWidth: 32, minHeight: 36, alignItems: 'center', justifyContent: 'center'},
  tabCloseLabel: {color: '#888', fontSize: 18},
  statusBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    minHeight: 24,
    alignItems: 'center',
    backgroundColor: '#007acc',
  },
  statusText: {color: '#fff', fontSize: 12},
  overlayRow: {flex: 1, flexDirection: 'row'},
  drawer: {width: '78%', backgroundColor: '#252526', paddingTop: 12},
  drawerTitle: {color: '#fff', fontWeight: '700', paddingHorizontal: 16, marginBottom: 8},
  scrim: {flex: 1, backgroundColor: '#0008'},
  menuScrim: {flex: 1, backgroundColor: '#0008', justifyContent: 'flex-start', alignItems: 'flex-end', paddingTop: 48, paddingRight: 8},
  menu: {backgroundColor: '#3c3c3c', minWidth: 200, borderRadius: 4, paddingVertical: 4},
  menuRow: {minHeight: 44, justifyContent: 'center', paddingHorizontal: 16},
  menuLabel: {color: '#eee', fontSize: 16},
  centerScrim: {flex: 1, backgroundColor: '#0008', justifyContent: 'center', padding: 24},
  card: {backgroundColor: '#2d2d2d', borderRadius: 6, padding: 16, maxHeight: '80%'},
  cardTitle: {color: '#fff', fontWeight: '600', marginBottom: 12},
  input: {backgroundColor: '#1e1e1e', color: '#fff', minHeight: 44, paddingHorizontal: 10, borderRadius: 4, marginBottom: 8},
  quickList: {maxHeight: 280},
  searchRun: {alignSelf: 'flex-start', marginBottom: 8},
  searchNote: {color: '#9cdcfe', marginBottom: 8},
  hitPreview: {color: '#888', fontSize: 13},
  cardRow: {flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 12},
  cardBtn: {minHeight: 44, paddingHorizontal: 16, justifyContent: 'center'},
  cardOk: {backgroundColor: '#007acc', borderRadius: 4, minHeight: 44, paddingHorizontal: 16, justifyContent: 'center'},
  primaryLabel: {color: '#fff', fontWeight: '700'},
  termWrap: {flex: 1, backgroundColor: '#1e1e1e', marginLeft: 36},
  termBar: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#2d2d2d', paddingLeft: 16},
  termLog: {flex: 1, padding: 12},
  termText: {color: '#ccc', fontFamily: 'monospace', fontSize: 13},
  termInputRow: {flexDirection: 'row', gap: 8, padding: 8, alignItems: 'center'},
  termInput: {flex: 1, backgroundColor: '#111', color: '#fff', minHeight: 44, paddingHorizontal: 10, borderRadius: 4},
});

function onEscapeKey(close: () => void) {
  return (event: {nativeEvent: {key: string}}) => {
    if (event.nativeEvent.key === 'Escape') {
      close();
    }
  };
}
