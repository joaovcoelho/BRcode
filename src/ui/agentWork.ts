/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// Feeds src/host/agentActivity.ts from the app and tells the native side what is true. Every send follows an
// event: Android stops JavaScript timers while BRcode is not in front, so the timer here is only a help in front.

import {AppState, DeviceEventEmitter, PermissionsAndroid, Platform} from 'react-native';
import {
  createAgentActivity,
  rowText,
  shortAgentName,
  SILENCE_MS,
  stoppedDuringWork,
  type AgentWork,
  type NotifyMode,
  type WorkRecord,
} from '../host/agentActivity';
import {KEEP_AWAKE_SETTING, keepAwakeMode, lastExit, setAgentWork, takeNotificationAction, type NotificationAction} from '../host/app';
import {getConfiguration, onConfigurationChange, storageGet, storageSet, updateConfiguration, type Json} from '../host/configuration';
import {getExtHostStatus, onExtHostStatus, restartExtHost} from '../host/extHost';
import {
  getExtWebview,
  listOpenViewWebviews,
  setPagesInFront,
  subscribeExtWebviews,
  subscribePageActivity,
  viewsResolving,
  type PageActivity,
} from '../host/extWebviews';
import {clearProgress, useExtensionPrompts} from '../host/quickInput';
import * as terminals from '../host/terminals';
import {iconSays} from '../host/webviewSignals';
import {usePanels} from '../services/panels';
import type {AgentSession} from './agentSessions';
import {useAgentStates} from './agentStates';

export type AgentContext = {
  agents: {id: string; name: string}[];
  sessions: Pick<AgentSession, 'key' | 'kind' | 'id' | 'title' | 'extensionId'>[];
  /** The session on screen. */
  shownKey: string | null;
};

const RESEND_MS = 15_000;
const RECORD_KEY = 'brcode.agents.working';
const ASKED_KEY = 'brcode.agents.notificationAsked';
// The sidecar stops waiting for an answer after 10 minutes (src/services/panels.ts).
const REQUEST_EXPIRES_MS = 10 * 60_000;

let activity = createAgentActivity();
let context: AgentContext = {agents: [], sessions: [], shownKey: null};
let inFront = true;
let hadWork = false;
let asked = false;
let release = false;
let sent = {signature: '', workedAt: 0, at: 0};
let timer: ReturnType<typeof setTimeout> | undefined;
const lastActed = new Map<string, string>();
let stopListening: (() => void) | undefined;
let noticeTaken = false;

/** What the screens do; a setting or a release never waits for them. */
export type UiAction = Extract<NotificationAction, {kind: 'openSession' | 'stop'}> | {kind: 'toast'; text: string};
let screen: ((action: UiAction) => void) | undefined;
let held: UiAction[] = [];
let toastOnReturn: string | undefined;

function tell(action: UiAction): void {
  if (screen) {
    screen(action);
  } else {
    held.push(action);
  }
}

const writeKeepAwake = (mode: 'always' | 'whenPluggedIn') => updateConfiguration(KEEP_AWAKE_SETTING, mode, 'user').catch(() => {});

function takeAction(): void {
  const action = takeNotificationAction();
  if (action?.kind === 'openSession' || action?.kind === 'stop') {
    tell(action);
  } else if (action?.kind === 'onlyWhileCharging') {
    void writeKeepAwake('whenPluggedIn');
  } else if (action?.kind === 'keepAwakeOnBattery') {
    void writeKeepAwake('always');
    toastOnReturn = 'Keeps awake on battery. Change it in Settings.';
    if (inFront) {
      sayOnReturn();
    }
  }
}

function sayOnReturn(): void {
  if (toastOnReturn) {
    tell({kind: 'toast', text: toastOnReturn});
    toastOnReturn = undefined;
  }
}

/** Read before the first paint: whether the app was started to open a session. The action stays for the screen. */
export function startsOnSession(): boolean {
  takeAction();
  return held.some(a => a.kind === 'openSession');
}

export function onNotificationAction(fn: (action: UiAction) => void): () => void {
  screen = fn;
  held.splice(0).forEach(action => fn(action));
  takeAction();
  return () => {
    screen = undefined;
  };
}

/** Resolves once the sessions can be trusted to be all there, or after `timeoutMs`. */
export function whenSessionsKnown(timeoutMs = 10_000): Promise<void> {
  const known = () => getExtHostStatus().state === 'ready' && !viewsResolving();
  return new Promise(resolve => {
    if (known()) {
      resolve();
      return;
    }
    const done = () => {
      clearTimeout(limit);
      offStatus();
      offViews();
      resolve();
    };
    const check = () => known() && done();
    const limit = setTimeout(done, timeoutMs);
    const offStatus = onExtHostStatus(check);
    const offViews = subscribeExtWebviews(check);
  });
}

const same = (a: string | undefined, b: string | undefined) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

function notifyMode(key: string): NotifyMode {
  const value = getConfiguration(key);
  return value === 'off' || value === 'always' ? value : 'windowNotFocused';
}

function applySettings(): void {
  activity.apply({
    at: Date.now(),
    type: 'settings',
    settings: {
      keepAwake: keepAwakeMode(),
      onConfirmation: notifyMode('chat.notifyWindowOnConfirmation'),
      onResponse: notifyMode('chat.notifyWindowOnResponseReceived'),
    },
  });
}

const handleOf = (session: AgentContext['sessions'][number]) =>
  session.kind === 'panel' ? session.id : listOpenViewWebviews().find(w => w.viewType === session.id)?.handle;

/** Reads the current state of every session; the rules ignore what did not change. */
function sync(): void {
  const at = Date.now();
  const {waiting} = usePanels.getState();
  const {prompt, progress} = useExtensionPrompts.getState();
  // A panel disposed while no screen was there to drop it is gone all the same.
  const sessions = context.sessions.filter(s => s.kind !== 'panel' || getExtWebview(s.id)).map(s => ({
    key: s.key,
    agent: shortAgentName(context.agents.find(a => same(a.id, s.extensionId))?.name ?? s.extensionId),
    title: s.title,
    extensionId: s.extensionId,
    handle: handleOf(s),
  }));
  const questions = new Set<string>();
  const working = new Set<string>();
  for (const {id, name} of context.agents) {
    const mine = sessions.filter(s => same(s.extensionId, id));
    // BRcode sees which extension asks or shows progress, not which of its sessions: the one last used.
    const target = mine.find(s => s.key === lastActed.get(id.toLowerCase())) ?? mine[0];
    const named = (other: string | undefined) => same(other, name) || same(other, id);
    const asks =
      named(prompt?.extensionName) ||
      waiting.some(
        w => same(w.request.extensionId, id) && (w.request.kind !== 'message' || !!w.request.actions?.length) && at - w.at < REQUEST_EXPIRES_MS,
      );
    if (asks) {
      if (!target) {
        sessions.push({key: `ext:${id}`, agent: shortAgentName(name), title: shortAgentName(name), extensionId: id, handle: undefined});
      }
      questions.add(target?.key ?? `ext:${id}`);
    }
    if (target && Object.values(progress).some(p => named(p.extensionName))) {
      working.add(target.key);
    }
  }
  activity.apply({at, type: 'sessions', sessions: sessions.map(({key, agent, title}) => ({key, agent, title}))});
  for (const {key, handle} of sessions) {
    const icon = handle ? getExtWebview(handle)?.signal?.icon : undefined;
    activity.apply({at, type: 'icon', key, icon, said: iconSays(icon)});
    activity.apply({at, type: 'question', key, asked: questions.has(key)});
    activity.apply({at, type: 'progress', key, on: working.has(key)});
  }
}

function askForNotifications(): void {
  if (asked || !inFront || Platform.OS !== 'android' || Number(Platform.Version) < 33 || storageGet(ASKED_KEY, 'app') === true) {
    return;
  }
  asked = true;
  storageSet(ASKED_KEY, true, 'app').catch(() => {});
  PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS).then(
    result => result !== 'granted' && tell({kind: 'toast', text: 'No alerts. See Device Check.'}),
    () => {},
  );
}

function flush(): void {
  const now = Date.now();
  const work: AgentWork = activity.work(now);
  clearTimeout(timer);
  if (!hadWork && !work.lines.length && !work.alerts.length) {
    release = false;
    return;
  }
  hadWork = true;
  const working = work.lines.filter(l => l.state === 'working');
  if (working.length) {
    askForNotifications();
  }
  const signature = JSON.stringify([work.keepAwake, work.lines.map(({workedAt: _, ...line}) => line), work.alerts]);
  const workedAt = Math.max(0, ...working.filter(l => !l.progress).map(l => l.workedAt));
  const stillWorking = workedAt !== sent.workedAt || working.some(l => l.progress);
  if (release || signature !== sent.signature || (stillWorking && now - sent.at >= RESEND_MS)) {
    setAgentWork(release ? {...work, releaseNow: true} : work);
    release = false;
    sent = {signature, workedAt, at: now};
    const record: WorkRecord | null = working.length
      ? {at: Math.max(...working.map(l => l.workedAt)), progress: working.some(l => l.progress)}
      : null;
    storageSet(RECORD_KEY, record as Json, 'app').catch(() => {});
    useAgentStates.setState({states: Object.fromEntries(work.lines.map(l => [l.key, l.state]))});
  }
  const next = working.filter(l => !l.progress).map(l => l.workedAt + SILENCE_MS);
  if (workedAt !== sent.workedAt || working.some(l => l.progress)) {
    next.push(sent.at + RESEND_MS);
  }
  if (next.length) {
    timer = setTimeout(flush, Math.max(0, Math.min(...next) - now));
  }
}

function update(): void {
  sync();
  flush();
}

function markShownOpened(): void {
  if (inFront && context.shownKey) {
    activity.apply({at: Date.now(), type: 'opened', key: context.shownKey});
  }
}

export function setAgentContext(next: AgentContext): void {
  const shownChanged = next.shownKey !== context.shownKey;
  context = next;
  sync();
  if (shownChanged) {
    markShownOpened();
  }
  flush();
}

function setFront(front: boolean): void {
  inFront = front;
  activity.apply({at: Date.now(), type: 'front', inFront: front});
  // After the rules know: what an extension says once its page is hidden is news.
  setPagesInFront(front);
  markShownOpened();
  update();
  if (front) {
    sayOnReturn();
  }
}

function pageActivity(handle: string, type: PageActivity): void {
  const session = context.sessions.find(s => handleOf(s) === handle);
  if (!session) {
    return;
  }
  if (type === 'acted') {
    lastActed.set(session.extensionId.toLowerCase(), session.key);
  }
  activity.apply({at: Date.now(), type, key: session.key});
  flush();
}

function terminalEvent(event: terminals.TerminalEvent): void {
  // The only ask in the app: the first terminal or the first agent at work, once.
  if (event.type === 'open') {
    askForNotifications();
    return;
  }
  if (event.type !== 'output' && event.type !== 'exit' && event.type !== 'close') {
    return;
  }
  const entry = event.type === 'output' ? terminals.get(event.id) : undefined;
  const busy = !!entry && entry.exitCode === undefined && !!entry.screen.command;
  activity.apply({at: Date.now(), type: 'terminal', key: `terminal:${event.id}`, title: entry?.name ?? '', busy});
  flush();
}

/** Once per process: it outlives the screens, so rows and alerts go on when BRcode is removed from Recents. */
export function startAgentWork(): void {
  if (stopListening) {
    return;
  }
  inFront = AppState.currentState !== 'background';
  activity.apply({at: Date.now(), type: 'front', inFront});
  applySettings();
  const offs = [
    subscribeExtWebviews(update),
    subscribePageActivity(pageActivity),
    usePanels.subscribe(update),
    useExtensionPrompts.subscribe(update),
    terminals.subscribe(terminalEvent),
    onConfigurationChange(() => {
      applySettings();
      flush();
    }),
    onExtHostStatus(status => {
      if (status.state === 'crashed' || status.state === 'stopped') {
        activity.apply({at: Date.now(), type: 'hostGone'});
        release = true;
        clearProgress(); // the dead host cannot end them
        flush();
      }
    }),
  ];
  const event = DeviceEventEmitter.addListener('brcodeNotificationAction', takeAction);
  const appState = AppState.addEventListener('change', state => {
    setFront(state === 'active');
    if (state === 'active') {
      takeAction();
    }
  });
  stopListening = () => {
    offs.forEach(off => off());
    event.remove();
    appState.remove();
  };
}

export type StopPlan = {lines: string[]; terminalIds: number[]; restart: boolean};

export function stopPlan(): StopPlan {
  const {lines} = activity.work(Date.now());
  return {
    lines: lines.map(rowText),
    terminalIds: lines.filter(l => !l.agent).map(l => Number(l.key.slice('terminal:'.length))),
    restart: lines.some(l => l.agent),
  };
}

/** Interrupts the working terminals, keeping their text, and restarts the extension host; rejects when that fails. */
export async function stopAgentWork(plan: StopPlan): Promise<void> {
  await Promise.all(plan.terminalIds.map(id => terminals.write(id, '\x03')));
  if (plan.restart && (await restartExtHost()).state !== 'ready') {
    throw new Error('the extension host did not start');
  }
  activity.apply({at: Date.now(), type: 'stopped'});
  release = true;
  flush();
}

/** Once per start: whether Android ended the last process while an agent worked. Reading it forgets it. */
export function takeStoppedNotice(): boolean {
  const record = noticeTaken ? null : (storageGet(RECORD_KEY, 'app') as WorkRecord | null);
  noticeTaken = true;
  if (!record) {
    return false;
  }
  storageSet(RECORD_KEY, null, 'app').catch(() => {});
  return stoppedDuringWork(lastExit(), record);
}

export function resetAgentWork(): void {
  stopListening?.();
  stopListening = undefined;
  screen = undefined;
  held = [];
  toastOnReturn = undefined;
  noticeTaken = false;
  clearTimeout(timer);
  activity = createAgentActivity();
  context = {agents: [], sessions: [], shownKey: null};
  inFront = true;
  hadWork = asked = release = false;
  sent = {signature: '', workedAt: 0, at: 0};
  useAgentStates.setState({states: {}});
  lastActed.clear();
}
