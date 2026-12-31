/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { asFileUri, posixRootPath } from '../../core/files';
import { createExcludeMatcher } from '../../core/glob';
import { searchExcludeGlobs } from '../../core/search';
import { textStamp, type FileMatches, type TextMatch, type TextSearchRequest } from '../../core/searchTypes';
import { getConfiguration, onConfigurationChange, storageGet, storageSet } from '../../host/configuration';
import { searchGlobs } from '../../host/generated/vscodeSearch';
import { getMirrorStatus, subscribeMirror } from '../../host/mirror';
import { lastReplace, leftByUndo, nativeReplaceIo, replaceFiles, undoReplace, type LastReplace, type ReplaceFailure, type ReplaceTarget } from '../../host/replace';
import { applyReplacements, replacer } from '../../host/replaceText';
import { getScmState, refreshScm } from '../../host/scm';
import { startTextSearch, type TextSearchRun } from '../../host/search';
import { getWorkspaceIdentity, relativeToWorkspace } from '../../host/workspace';
import { comparePaths, countLine, fileOpen, patternError, smartCaseSensitive, type CollapseSetting } from '../searchModel';
import { onSearchRequest } from '../searchRequests';
import { useEditorTabs } from '../useEditorTabs';

const SLOW_MS = 2000;
const DEFAULT_MAX_RESULTS = 20000;
/** VS Code's addToSearchHistoryDelayer: what was typed counts as searched once it rests. */
const HISTORY_DELAY_MS = 2000;
const HISTORY_SIZE = 100;
const SAVE_DELAY_MS = 500;
const STORAGE_KEY = 'search.state';

export type SearchOptions = {
  query: string;
  matchCase: boolean;
  wholeWord: boolean;
  regex: boolean;
  replace: string;
  showReplace: boolean;
  preserveCase: boolean;
  /** "files to include" and "files to exclude" are shown. */
  details: boolean;
  include: string;
  exclude: string;
  onlyOpenEditors: boolean;
  onlyChanged: boolean;
  useExcludes: boolean;
};

const DEFAULTS: SearchOptions = {
  query: '',
  matchCase: false,
  wholeWord: false,
  regex: false,
  replace: '',
  showReplace: false,
  preserveCase: false,
  details: false,
  include: '',
  exclude: '',
  onlyOpenEditors: false,
  onlyChanged: false,
  useExcludes: true,
};

type History = { searches: string[]; replaces: string[] };
type Saved = History & { options: SearchOptions };

export type SearchStatus = 'idle' | 'searching' | 'done' | 'cancelled';

type Results = {
  status: SearchStatus;
  /** In path order. */
  files: FileMatches[];
  count: number;
  limitHit: boolean;
  error: string;
  /** The in-app scan answered: ignore files were not read. */
  scanned: boolean;
  /** Running for more than 2 seconds: Cancel Search takes the place of Refresh. */
  slow: boolean;
  /** What these results answer. */
  request?: TextSearchRequest;
};

const EMPTY: Results = { status: 'idle', files: [], count: 0, limitHit: false, error: '', scanned: false, slow: false };

/** A match the user took out of the list; a new pattern or Refresh brings it back. */
type Dismissed = { path: string; line?: number; column?: number };

/** What the last Replace or Undo did. */
export type Outcome = { messages: string[]; undo: boolean; old: Array<{ path: string; text: string }> };

const setting = (key: string): unknown => {
  try {
    return getConfiguration(key);
  } catch {
    return undefined;
  }
};
const flag = (key: string, fallback: boolean): boolean => {
  const value = setting(key);
  return typeof value === 'boolean' ? value : fallback;
};

export const collapseSetting = (): CollapseSetting => {
  const value = setting('search.collapseResults');
  return value === 'auto' || value === 'alwaysCollapse' ? value : 'alwaysExpand';
};

const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);

/** Workspace-relative path of an editor or SCM uri; null for an untitled tab or a file outside the folder. */
function pathOf(uri: string): string | null {
  const identity = getWorkspaceIdentity();
  try {
    return identity ? relativeToWorkspace(identity, uri) : null;
  } catch {
    return null;
  }
}

const unsavedTexts = (): TextSearchRequest['dirty'] =>
  Object.entries(useEditorTabs.getState().dirty).flatMap(([uri, { text }]) => {
    const path = pathOf(uri);
    return path ? [{ path, text }] : [];
  });

const matcher = (globs: string[]) => createExcludeMatcher(Object.fromEntries(globs.map((glob) => [glob, true])));

function requestOf(options: SearchOptions): TextSearchRequest {
  const { query, matchCase, wholeWord, regex, useExcludes } = options;
  const max = setting('search.maxResults');
  const includes = options.include.trim() ? searchGlobs(options.include) : [];
  const excludes = [...(useExcludes ? searchExcludeGlobs() : []), ...(options.exclude.trim() ? searchGlobs(options.exclude) : [])];
  let only: string[] | undefined;
  if (options.onlyOpenEditors || options.onlyChanged) {
    const uris = options.onlyOpenEditors ? useEditorTabs.getState().tabs.map((t) => t.uri) : getScmState().changes.map((c) => c.uri);
    const included = includes.length ? matcher(includes) : () => true;
    const excluded = matcher(excludes);
    only = [...new Set(uris.map(pathOf))].filter((path): path is string => !!path && included(path) && !excluded(path));
  }
  return {
    pattern: query,
    isRegExp: regex,
    isCaseSensitive: matchCase || (flag('search.smartCase', false) && smartCaseSensitive(query, regex)),
    isWordMatch: wholeWord,
    maxResults: max === null ? undefined : typeof max === 'number' && max > 0 ? max : DEFAULT_MAX_RESULTS,
    includes,
    only,
    excludes,
    useIgnoreFiles: useExcludes && flag('search.useIgnoreFiles', true),
    useGlobalIgnoreFiles: flag('search.useGlobalIgnoreFiles', false),
    useParentIgnoreFiles: flag('search.useParentIgnoreFiles', false),
    followSymlinks: flag('search.followSymlinks', true),
    dirty: unsavedTexts(),
  };
}

const copying = () => {
  if (!getWorkspaceIdentity()) {
    return false;
  }
  const status = getMirrorStatus();
  // Only a full sync reports progress: the folder may be new, or have new files.
  return !!status.syncing && !!status.progress?.total;
};

function savedBag(): Record<string, Saved> {
  try {
    const bag = storageGet(STORAGE_KEY, 'app');
    return bag && typeof bag === 'object' && !Array.isArray(bag) ? (bag as unknown as Record<string, Saved>) : {};
  } catch {
    return {}; // no configuration service (unit tests)
  }
}

/** The fields and history of the folder, kept over a restart. */
function loadSaved(): Saved {
  const root = getWorkspaceIdentity()?.posixRoot;
  const saved = root ? savedBag()[root] : undefined;
  return { options: { ...DEFAULTS, ...saved?.options }, searches: saved?.searches ?? [], replaces: saved?.replaces ?? [] };
}

function store(root: string, saved: Saved): void {
  try {
    void storageSet(STORAGE_KEY, { ...savedBag(), [root]: saved } as never, 'app').catch(() => {});
  } catch {
    // no configuration service (unit tests)
  }
}

const remember = (list: string[], text: string) => (text ? [text, ...list.filter((t) => t !== text)].slice(0, HISTORY_SIZE) : list);

function without(files: FileMatches[], dismissed: Dismissed[]): FileMatches[] {
  if (!dismissed.length) {
    return files;
  }
  return files.flatMap((file) => {
    const gone = dismissed.filter((d) => d.path === file.path);
    if (gone.some((d) => d.line === undefined)) {
      return [];
    }
    const matches = file.matches.filter((m) => !gone.some((d) => d.line === m.line && d.column === m.column));
    return matches.length ? [matches.length === file.matches.length ? file : { ...file, matches }] : [];
  });
}

const sum = (files: FileMatches[]) => files.reduce((n, file) => n + file.matches.length, 0);

function replacedMessage(occurrences: number, files: number, text: string): string {
  const what = `Replaced ${occurrences} ${occurrences === 1 ? 'occurrence' : 'occurrences'} across ${files} ${files === 1 ? 'file' : 'files'}`;
  return text ? `${what} with '${text.length > 40 ? `${text.slice(0, 40)}…` : text}'.` : `${what}.`;
}

const newerMessages = (newer: string[]) => newer.map((path) => `${nameOf(path)} has newer text in its tab, not saved.`);

function failureMessages(failed: ReplaceFailure[]): string[] {
  const changed = failed.filter((f) => f.reason === 'changed').map((f) => nameOf(f.path));
  return [
    ...(changed.length
      ? [`${changed.length} ${changed.length === 1 ? 'file changed since the search and was' : 'files changed since the search and were'} not replaced: ${changed.join(', ')}`]
      : []),
    ...failed.filter((f) => f.reason !== 'changed').map((f) => `${nameOf(f.path)} was not replaced: ${f.reason}.`),
  ];
}

/** The state of the Search page. It lives in the shell, so it stays while the page is not on screen. */
export function useWorkspaceSearch(workspaceUri: string | null) {
  const [options, setOptions] = useState<SearchOptions>(DEFAULTS);
  const [results, setResults] = useState<Results>(EMPTY);
  const [folded, setFolded] = useState<Record<string, boolean>>({});
  const [selected, setSelected] = useState<string | null>(null);
  const [history, setHistory] = useState<History>({ searches: [], replaces: [] });
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [last, setLast] = useState<LastReplace>();
  /** Old texts of files an Undo left, kept in the journal. */
  const [left, setLeft] = useState<Outcome['old']>([]);
  const isCopying = useSyncExternalStore(subscribeMirror, copying);
  const latest = useRef(options);
  const past = useRef(history);
  const dismissed = useRef<Dismissed[]>([]);
  const busy = useRef(false);
  const running = useRef<{ run?: TextSearchRun; slow?: ReturnType<typeof setTimeout> }>({});
  const debounce = useRef<ReturnType<typeof setTimeout>>(undefined);
  const resting = useRef<ReturnType<typeof setTimeout>>(undefined);
  const saving = useRef<{ timer?: ReturnType<typeof setTimeout>; write?: () => void }>({});
  const scroll = useRef(0);
  /** Counts the searches the user's fields started: a repeat by itself belongs to one of them. */
  const generation = useRef(0);
  const [, setSettingsVersion] = useState(0);

  const save = () => {
    const root = getWorkspaceIdentity()?.posixRoot;
    if (!root) {
      return;
    }
    clearTimeout(saving.current.timer);
    const write = () => {
      saving.current = {};
      store(root, { options: latest.current, ...past.current });
    };
    saving.current = { write, timer: setTimeout(write, SAVE_DELAY_MS) };
  };

  const addHistory = (key: keyof History, text: string) => {
    past.current = { ...past.current, [key]: remember(past.current[key], text) };
    setHistory(past.current);
    save();
  };

  const stop = () => {
    clearTimeout(debounce.current);
    clearTimeout(running.current.slow);
    const { run } = running.current;
    running.current = {};
    run?.cancel();
  };

  const clearResults = (error = '') => {
    stop();
    setResults({ ...EMPTY, error });
    setSelected(null);
    scroll.current = 0;
  };

  /** `again`: the same fields once more, by itself: the rows, the marked one and the scroll stay until the end. */
  const search = (again = false) => {
    const wanted = latest.current;
    const error = wanted.query ? patternError(wanted.query, wanted.regex) : '';
    if (!wanted.query || error || !workspaceUri) {
      clearResults(error);
      return;
    }
    if (again) {
      stop();
    } else {
      generation.current += 1;
      clearResults();
    }
    const asked = generation.current;
    const found = new Map<string, FileMatches>();
    const mine: typeof running.current = {};
    running.current = mine;
    let request: TextSearchRequest;
    const publish = (patch: Partial<Results>) => {
      if (again && patch.status !== 'done') {
        setResults((now) => (patch.status ? { ...now, status: patch.status } : now));
        return;
      }
      const files = without([...found.values()], dismissed.current).sort((a, b) => comparePaths(a.path, b.path));
      setResults((now) => ({ ...now, ...patch, files, count: sum(files), request }));
    };
    const finish = (patch: Partial<Results>) => {
      clearTimeout(mine.slow);
      running.current = {};
      publish({ status: 'done', slow: false, ...patch });
    };
    const begin = () => {
      request = requestOf(wanted);
      if (request.only && !request.only.length) {
        finish({ scanned: false });
        return;
      }
      const run = startTextSearch(request, (files) => {
        if (running.current !== mine) {
          return;
        }
        for (const file of files) {
          const known = found.get(file.path);
          found.set(file.path, known ? { ...known, matches: known.matches.concat(file.matches) } : file);
        }
        publish({});
      });
      mine.run = run;
      publish({ status: 'searching', scanned: !run.ripgrep && !!run.failed });
      // The scan stood in while the host was starting: once it is there, ripgrep answers.
      void run.ready?.then(() => {
        if (generation.current === asked && latest.current.query) {
          searchRef.current(true);
        }
      });
      void run.done.then((done) => {
        if (running.current !== mine) {
          return;
        }
        if (done.lost) {
          found.clear();
          begin();
          return;
        }
        finish({ limitHit: done.limitHit, error: done.error ?? '', scanned: !run.ripgrep && !!run.failed });
      });
    };
    mine.slow = setTimeout(() => setResults((now) => ({ ...now, slow: true })), SLOW_MS);
    try {
      begin();
    } catch (err) {
      clearResults(err instanceof Error ? err.message : String(err));
    }
  };
  const searchRef = useRef(search);
  searchRef.current = search;

  // A sync brought files in after the search: what it found was not all.
  const wasCopying = useRef(isCopying);
  useEffect(() => {
    if (wasCopying.current && !isCopying && latest.current.query) {
      searchRef.current(true);
    }
    wasCopying.current = isCopying;
  }, [isCopying]);

  const apply = (patch: Partial<SearchOptions>) => {
    latest.current = { ...latest.current, ...patch };
    setOptions(latest.current);
    save();
  };

  /** Changes a field or an option. Typing searches after a pause; a button searches at once. */
  const change = (patch: Partial<SearchOptions>, typed = false) => {
    apply(patch);
    dismissed.current = [];
    setOutcome(null);
    if (patch.query !== undefined) {
      setFolded({});
    }
    clearTimeout(debounce.current);
    clearTimeout(resting.current);
    if (!latest.current.query) {
      clearResults();
      return;
    }
    if (!typed) {
      search();
    } else if (flag('search.searchOnType', true)) {
      const delay = setting('search.searchOnTypeDebouncePeriod');
      stop();
      setResults((now) => ({ ...now, status: 'idle', slow: false }));
      debounce.current = setTimeout(() => searchRef.current(), typeof delay === 'number' ? delay : 300);
      resting.current = setTimeout(() => addHistory('searches', latest.current.query), HISTORY_DELAY_MS);
    } else {
      // Not searched as typed: the results on screen no longer answer the fields.
      setResults((now) => ({ ...now, status: 'idle' }));
    }
  };

  const refreshLast = async () => {
    try {
      setLast(await lastReplace(nativeReplaceIo()));
      setLeft(await leftByUndo(nativeReplaceIo()));
    } catch (err) {
      console.warn('[replace] no record', err);
      setLast(undefined);
      setLeft([]);
    }
  };

  const folder = useRef<string | null>(null);
  useEffect(() => {
    if (folder.current === workspaceUri) {
      return;
    }
    folder.current = workspaceUri;
    saving.current.write?.();
    const saved = workspaceUri ? loadSaved() : { options: DEFAULTS, searches: [], replaces: [] };
    latest.current = saved.options;
    setOptions(saved.options);
    past.current = { searches: saved.searches, replaces: saved.replaces };
    setHistory(past.current);
    dismissed.current = [];
    setFolded({});
    setOutcome(null);
    setLast(undefined);
    setLeft([]);
    clearResults();
    if (workspaceUri) {
      void refreshLast();
    }
  }, [workspaceUri]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(
    () => () => {
      saving.current.write?.();
      clearTimeout(resting.current);
      stop();
    },
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );
  useEffect(() => onConfigurationChange(() => setSettingsVersion((n) => n + 1)), []);
  const changeRef = useRef(change);
  changeRef.current = change;
  useEffect(
    () =>
      onSearchRequest(({ query, showReplace }) => {
        if (showReplace) {
          latest.current = { ...latest.current, showReplace: true };
          setOptions(latest.current);
        }
        if (query) {
          changeRef.current({ query });
        }
      }),
    [],
  );

  const { request } = results;
  const [replacement, replaceError] = useMemo(() => {
    if (!options.showReplace || !request) {
      return [undefined, ''] as const;
    }
    try {
      return [replacer(request, options.replace, options.preserveCase), ''] as const;
    } catch (err) {
      return [undefined, err instanceof Error ? err.message : String(err)] as const;
    }
  }, [request, options.showReplace, options.replace, options.preserveCase]);

  const collapse = collapseSetting();
  const anyOpen = results.files.some((file) => fileOpen(file, folded, collapse));
  // Only the complete results of what the fields say can be replaced.
  const canReplace = !!replacement && results.status === 'done' && !results.error && results.files.length > 0 && !progress;

  const targetOf = (file: FileMatches, matches: TextMatch[]): ReplaceTarget => ({
    path: file.path,
    stamp: file.stamp,
    disk: file.disk,
    edits: matches.map((match) => ({ match, text: replacement!(match) })),
  });

  /** Runs one replace or undo at a time, then says what it did. */
  const work = async (job: () => Promise<Outcome | null>) => {
    if (busy.current) {
      return;
    }
    busy.current = true;
    setProgress({ done: 0, total: 0 });
    try {
      setOutcome(await job());
    } catch (err) {
      setOutcome({ messages: [err instanceof Error ? err.message : String(err)], undo: false, old: [] });
    } finally {
      busy.current = false;
      setProgress(null);
      await refreshLast();
    }
  };

  const run = async (targets: ReplaceTarget[]) => {
    const text = latest.current.replace;
    addHistory('replaces', text);
    addHistory('searches', latest.current.query);
    let shown = 0;
    // The count moves a few times a second: each change redraws the whole shell.
    return replaceFiles(nativeReplaceIo(), targets, (done, total) => {
      if (done === total || Date.now() - shown >= 200) {
        shown = Date.now();
        setProgress({ done, total });
      }
    });
  };

  return {
    ...results,
    ...options,
    history,
    copying: isCopying,
    hasFolder: !!workspaceUri,
    showLineNumbers: flag('search.showLineNumbers', true),
    collapse,
    folded,
    selected,
    scroll,
    anyOpen,
    replacement: options.replace ? replacement : undefined,
    replaceError,
    canReplace,
    progress,
    outcome,
    last,
    left,
    onQuery: (query: string) => change({ query }, true),
    onToggleCase: () => change({ matchCase: !latest.current.matchCase }),
    onToggleWord: () => change({ wholeWord: !latest.current.wholeWord }),
    onToggleRegex: () => change({ regex: !latest.current.regex }),
    onReplaceText: (replace: string) => apply({ replace }),
    onToggleReplace: () => apply({ showReplace: !latest.current.showReplace }),
    onTogglePreserveCase: () => apply({ preserveCase: !latest.current.preserveCase }),
    onToggleDetails: () => apply({ details: !latest.current.details }),
    onInclude: (include: string) => change({ include }, true),
    onExclude: (exclude: string) => change({ exclude }, true),
    onToggleOpenEditors: () => change({ onlyOpenEditors: !latest.current.onlyOpenEditors, onlyChanged: false }),
    onToggleChanged: () => {
      change({ onlyChanged: !latest.current.onlyChanged, onlyOpenEditors: false });
      if (latest.current.onlyChanged) {
        // The list of changes may not have been read yet.
        void Promise.resolve(refreshScm()).then(() => searchRef.current(), () => {});
      }
    },
    onToggleExcludes: () => change({ useExcludes: !latest.current.useExcludes }),
    /** The keyboard's search key. */
    onSubmit: () => {
      addHistory('searches', latest.current.query);
      search();
    },
    onRun: () => {
      dismissed.current = [];
      search();
    },
    onCancel: () => {
      stop();
      setResults((now) => ({ ...now, status: 'cancelled', slow: false }));
    },
    onClear: () => {
      apply({ query: '', replace: '', include: '', exclude: '' });
      dismissed.current = [];
      setFolded({});
      setOutcome(null);
      clearResults();
    },
    onFold: (path: string, open: boolean) => setFolded((now) => ({ ...now, [path]: open })),
    onFoldAll: () => setFolded(Object.fromEntries(results.files.map((file) => [file.path, anyOpen]))),
    onDismiss: (path: string, match?: TextMatch) => {
      dismissed.current = [...dismissed.current, { path, line: match?.line, column: match?.column }];
      setResults((now) => {
        const files = without(now.files, dismissed.current);
        return { ...now, files, count: sum(files) };
      });
    },
    /** Every match listed, after the user said yes. */
    onReplaceAll: () => {
      if (!canReplace) {
        return Promise.resolve();
      }
      const targets = results.files.map((file) => targetOf(file, file.matches));
      return work(async () => {
        const done = await run(targets);
        if (done.failed.length) {
          search();
        } else {
          setResults((now) => ({ ...now, files: [], count: 0, limitHit: false, status: 'idle' }));
        }
        const messages = [...(done.files ? [replacedMessage(done.occurrences, done.files, latest.current.replace)] : []), ...failureMessages(done.failed), ...newerMessages(done.newer)];
        return { messages, undo: done.files > 0, old: [] };
      });
    },
    /** One match, or every match of one file. */
    onReplace: (path: string, only?: TextMatch) => {
      const file = results.files.find((f) => f.path === path);
      if (!file || !canReplace) {
        return Promise.resolve();
      }
      const target = targetOf(file, only ? [only] : file.matches);
      return work(async () => {
        const done = await run([target]);
        if (done.files && only) {
          // Dismissed matches behind it on the line moved by the change in length.
          const by = target.edits[0].text.length - (only.endColumn - only.column);
          dismissed.current = dismissed.current.map((d) => (d.path === path && d.line === only.line && d.column! > only.column ? { ...d, column: d.column! + by } : d));
        }
        search();
        const messages = [...(done.files ? [replacedMessage(done.occurrences, done.files, latest.current.replace)] : []), ...failureMessages(done.failed), ...newerMessages(done.newer)];
        return { messages, undo: done.files > 0, old: [] };
      });
    },
    onUndo: () =>
      work(async () => {
        setOutcome(null);
        const done = await undoReplace(nativeReplaceIo());
        search();
        const messages = [
          ...done.failed.map((f) =>
            f.reason === 'changed' ? `${nameOf(f.path)} changed after the replace and was not restored.` : `${nameOf(f.path)} was not restored: ${f.reason}.`,
          ),
          ...newerMessages(done.newer),
        ];
        return messages.length ? { messages, undo: false, old: done.old } : null;
      }),
    /** The file as it is and as Replace All would write it, for the "Replace Preview" comparison. */
    preview: async (path: string) => {
      const file = results.files.find((f) => f.path === path);
      if (!file || !replacement) {
        return null;
      }
      const { edits } = targetOf(file, file.matches);
      const io = nativeReplaceIo();
      const original = io.tab(path).text ?? (await io.read(path).catch(() => null));
      const modified = original === null ? undefined : applyReplacements(original, edits);
      return original === null || modified === undefined || textStamp(original) !== file.stamp ? null : { name: nameOf(path), original, modified };
    },
    /** Marks the row and gives what the editor needs to open it. */
    pick: (path: string, match: TextMatch, key: string) => {
      setSelected(key);
      const identity = getWorkspaceIdentity();
      return identity
        ? {
            uri: asFileUri(`${posixRootPath(identity)}/${path}`),
            name: nameOf(path),
            line: match.line,
            range: { startLine: match.line, startColumn: match.column, endLine: match.endLine, endColumn: match.endColumn },
          }
        : null;
    },
    /** "4 results in 2 files". */
    countLine: countLine(results.count, results.files.length),
  };
}

export type SearchState = ReturnType<typeof useWorkspaceSearch>;
export type SearchTarget = NonNullable<ReturnType<SearchState['pick']>>;
