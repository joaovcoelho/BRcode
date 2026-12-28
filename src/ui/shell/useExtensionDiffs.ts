/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import {useEffect, useRef} from 'react';
import {bindCommand} from '../../host/commands';
import {DIFF_FAILED_COMMAND_ID, SHOW_DIFF_COMMAND_ID, resetExtDiffs, useExtDiffs, type ExtDiff} from '../../host/extDiffs';
import {onExtHostStatus} from '../../host/extHost';

export const DIFF_FAILED = 'Could not show this change. Answer it in the chat.';

type Shell = {
  /** The extension comparison the shell holds, on screen or behind a session. */
  held: string | undefined;
  onScreen: boolean;
  show: (diff: ExtDiff) => void;
  /** Drops the held comparison; from the screen, back to where the user was. */
  leave: () => void;
  notice: (text: string) => void;
};

/** Shows the comparisons extensions open. One that was answered or closed gives way to the next, then to the place it covered. */
export function useExtensionDiffs(shell: Shell): ExtDiff[] {
  const diffs = useExtDiffs(s => s.diffs);
  const latest = useRef(shell);
  latest.current = shell;
  useEffect(() => {
    bindCommand(SHOW_DIFF_COMMAND_ID, async ([id]) => {
      const diff = useExtDiffs.getState().diffs.find(d => d.id === id);
      if (diff) {
        latest.current.show(diff);
      }
    });
    bindCommand(DIFF_FAILED_COMMAND_ID, async () => latest.current.notice(DIFF_FAILED));
    return onExtHostStatus(status => {
      if (status.state === 'crashed' || status.state === 'stopped') {
        resetExtDiffs();
      }
    });
  }, []);
  const gone = shell.held !== undefined && !diffs.some(d => d.id === shell.held);
  useEffect(() => {
    if (!gone) {
      return;
    }
    if (latest.current.onScreen && diffs.length) {
      latest.current.show(diffs[0]);
    } else {
      latest.current.leave();
    }
  }, [gone, diffs]);
  return diffs;
}
