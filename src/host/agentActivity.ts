/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// What is true about agent work: events with their time go in, AgentWork comes out. No timers and no
// native calls; the Kotlin side owns time. No extension is named and no message content is read.

export type KeepAwake = 'whenPluggedIn' | 'always' | 'never';
export type NotifyMode = 'off' | 'windowNotFocused' | 'always';
type Said = 'waiting' | 'finished';

export type AgentLine = {key: string; agent: string; title: string; state: 'waiting' | 'working'; workedAt: number; progress: boolean};
export type AgentAlert = {key: string; agent: string; title: string; state: Said};
export type AgentWork = {keepAwake: KeepAwake; lines: AgentLine[]; alerts: AgentAlert[]; releaseNow?: boolean};

export type AgentSettings = {keepAwake: KeepAwake; onConfirmation: NotifyMode; onResponse: NotifyMode};

export type ActivityEvent = {at: number} & (
  | {type: 'sessions'; sessions: {key: string; agent: string; title: string}[]}
  /** What the tab icon of the session says now. */
  | {type: 'icon'; key: string; icon: string | undefined; said: Said | undefined}
  | {type: 'question'; key: string; asked: boolean}
  | {type: 'progress'; key: string; on: boolean}
  /** The user acted in the session's page, or the page got something new from the agent. */
  | {type: 'acted' | 'received' | 'opened'; key: string}
  /** `busy`: the command has not ended and the terminal just printed. */
  | {type: 'terminal'; key: string; title: string; busy: boolean}
  | {type: 'front'; inFront: boolean}
  | {type: 'settings'; settings: AgentSettings}
  | {type: 'hostGone' | 'stopped'}
);

/** An extension's name as notifications, rows and dialogs say it: "Claude Code for VS Code" is "Claude Code". */
export const shortAgentName = (name: string): string => name.split(/ - | \u2013 |: | for VS Code/)[0].trim() || name;

export const STATE_TEXT = {waiting: 'Waiting for you', working: 'Working', finished: 'Finished', activity: 'New activity'};

/** One row, as the notification words it: the state first, the agent left out when it and the title say the same. */
export function rowText({agent, title, state}: Pick<AgentLine, 'agent' | 'title' | 'state'>): string {
  const [a, t] = [agent.toLowerCase(), title.toLowerCase()];
  return `${STATE_TEXT[state]}: ${title}${!a || a.includes(t) || t.includes(a) ? '' : ` - ${agent}`}`;
}

/** The one word for a session: waiting, then working, then what its icon or badge says. */
export function stateWord(line: AgentLine['state'] | undefined, signal: 'waiting' | 'finished' | 'activity' | undefined): string {
  const state = signal === 'waiting' ? signal : line ?? signal;
  return state ? STATE_TEXT[state] : '';
}

/** Work with no new sign for this long is over (VS Code's agentHostKeepAwake release delay). */
export const SILENCE_MS = 120_000;

type Session = {
  agent: string;
  title: string;
  icon?: string;
  said?: Said;
  question: boolean;
  progress: boolean;
  finished: boolean;
  actedAt?: number;
  receivedAt?: number;
  state?: Said;
  stateAt: number;
  alert?: Said;
};

export function createAgentActivity() {
  const sessions = new Map<string, Session>();
  const terminals = new Map<string, {title: string; workedAt: number}>();
  let inFront = true;
  let settings: AgentSettings = {keepAwake: 'whenPluggedIn', onConfirmation: 'windowNotFocused', onResponse: 'windowNotFocused'};

  const modeOf = (said: Said) => (said === 'waiting' ? settings.onConfirmation : settings.onResponse);
  const allowed = (said: Said) => modeOf(said) === 'always' || (modeOf(said) === 'windowNotFocused' && !inFront);

  /** An alert is decided once, at the moment a session starts to wait or finishes. */
  function settle(s: Session, at: number): void {
    const state = s.question || s.said === 'waiting' ? 'waiting' : s.finished ? 'finished' : undefined;
    if (state !== s.state) {
      s.state = state;
      s.stateAt = at;
      s.alert = state && allowed(state) ? state : undefined;
    }
  }

  function apply(event: ActivityEvent): void {
    switch (event.type) {
      case 'sessions': {
        const live = new Set(event.sessions.map(s => s.key));
        [...sessions.keys()].filter(key => !live.has(key)).forEach(key => sessions.delete(key));
        for (const {key, agent, title} of event.sessions) {
          const known = sessions.get(key);
          sessions.set(key, {question: false, progress: false, finished: false, stateAt: event.at, ...known, agent, title});
        }
        return;
      }
      case 'terminal':
        if (event.busy) {
          terminals.set(event.key, {title: event.title, workedAt: event.at});
        } else {
          terminals.delete(event.key);
        }
        return;
      case 'front':
        inFront = event.inFront;
        return;
      case 'settings':
        settings = event.settings;
        return;
      case 'hostGone':
        sessions.clear();
        return;
      case 'stopped':
        terminals.clear();
        sessions.forEach(s => {
          s.actedAt = s.receivedAt = undefined;
          s.progress = false;
        });
        return;
    }
    const s = sessions.get(event.key);
    if (!s) {
      return;
    }
    if (event.type === 'icon') {
      if (event.icon === s.icon) {
        return;
      }
      s.icon = event.icon;
      s.said = event.said;
      s.finished = event.said === 'finished';
      if (s.finished) {
        s.actedAt = undefined; // what the page still receives after "done" is not new work
      }
    } else if (event.type === 'question') {
      s.question = event.asked;
    } else if (event.type === 'progress') {
      s.progress = event.on;
    } else if (event.type === 'acted') {
      s.actedAt = event.at;
      s.finished = false;
    } else if (event.type === 'received') {
      s.receivedAt = event.at;
    } else {
      s.alert = undefined;
    }
    settle(s, event.at);
  }

  function work(now: number): AgentWork {
    const lines: AgentLine[] = [];
    const alerts: AgentAlert[] = [];
    for (const [key, s] of sessions) {
      const {agent, title, state, alert, progress} = s;
      if (alert && modeOf(alert) !== 'off') {
        alerts.push({key, agent, title, state: alert});
      }
      const answered = s.actedAt !== undefined && s.receivedAt !== undefined && s.receivedAt >= s.actedAt;
      if (state === 'waiting') {
        lines.push({key, agent, title, state, workedAt: s.receivedAt ?? s.stateAt, progress: false});
      } else if (!state && (progress || (answered && now - s.receivedAt! < SILENCE_MS))) {
        lines.push({key, agent, title, state: 'working', workedAt: progress ? now : s.receivedAt!, progress});
      }
    }
    for (const [key, t] of terminals) {
      if (now - t.workedAt < SILENCE_MS) {
        lines.push({key, agent: '', title: t.title, state: 'working', workedAt: t.workedAt, progress: false});
      }
    }
    lines.sort((a, b) => Number(b.state === 'waiting') - Number(a.state === 'waiting'));
    return {keepAwake: settings.keepAwake, lines, alerts};
  }

  return {apply, work};
}

export type WorkRecord = {at: number; progress: boolean};

// NativeBRCoreAppModule.lastExit names. Not here: stopped by the user, app updated, BRcode's own crashes and ANRs, and
// 'other', which also covers permission changes and self-exit: a wrong message is worse than none.
const KILLED_BY_ANDROID = new Set(['lowMemory', 'signaled', 'excessiveResource']);

// The record is written at most every 15 s, so it can be that much older than the last real work.
const RECORD_SLACK_MS = 15_000;

/** True when Android ended the process while an agent was working. */
export function stoppedDuringWork(exit: {reason?: unknown; at?: unknown} | null, record: WorkRecord | null): boolean {
  if (!exit || !record || !KILLED_BY_ANDROID.has(exit.reason as string) || typeof exit.at !== 'number') {
    return false;
  }
  const since = exit.at - record.at;
  return since >= -RECORD_SLACK_MS && (record.progress || since < SILENCE_MS + RECORD_SLACK_MS);
}
