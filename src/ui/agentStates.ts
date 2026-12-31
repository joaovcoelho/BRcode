/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import {create} from 'zustand';
import type {AgentLine} from '../host/agentActivity';

/** The sessions that wait or work, as last sent to the notification. */
export const useAgentStates = create<{states: Record<string, AgentLine['state']>}>(() => ({states: {}}));
