/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// The Agents Window: a mode of the shell in which an agent session takes the editor's place. `away` is a file or
// comparison opened from it, shown in the editor until the user goes back.

import type {AgentSession} from './agentSessions';

export type AgentsMode = 'closed' | 'session' | 'away';

export const enterAgents = (): AgentsMode => 'session';
export const leaveAgents = (): AgentsMode => 'closed';
/** A file or comparison takes the central area. */
export const openedFile = (mode: AgentsMode): AgentsMode => (mode === 'closed' ? 'closed' : 'away');

export type AgentsBack = 'return' | 'leave' | null;

/** What Android Back does for the window once overlays, the drawer and the panel are closed. */
export const agentsBack = (mode: AgentsMode): AgentsBack => (mode === 'away' ? 'return' : mode === 'session' ? 'leave' : null);

/** The session on screen: the active one, else the one last seen, else the one opened last. */
export function currentSession(sessions: AgentSession[], activeViewId: string | null, extPanelHandle: string | null, lastSeen?: string): AgentSession | undefined {
  return (
    sessions.find(s => (activeViewId ? s.kind === 'view' && s.id === activeViewId : s.kind === 'panel' && s.id === extPanelHandle)) ??
    sessions.find(s => s.key === lastSeen) ??
    sessions.at(-1)
  );
}
