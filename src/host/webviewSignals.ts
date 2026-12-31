/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// What an extension says about a session through its tab icon and badge. The words come from the icon's own name,
// for every extension alike; an icon that says nothing BRcode knows is only "new activity".

export type WebviewSignal = 'waiting' | 'finished' | 'activity';

const WAITING = new Set(['pending', 'waiting', 'attention', 'input', 'blocked', 'approval']);
const FINISHED = new Set(['done', 'complete', 'completed', 'finished', 'success', 'unread']);

export type SignalState = {
  icon?: string;
  /** The icon the page started with: its resting state. */
  restIcon?: string;
  badge?: number;
  /** Icon and badge when the user last had the page on screen. */
  seenIcon?: string;
  seenBadge?: number;
};

const words = (icon: string) => icon.split('/').pop()!.replace(/\.[a-z]+$/i, '').toLowerCase().split(/[^a-z]+/);

/** What the icon's name says by itself, seen or not. */
export function iconSays(icon: string | undefined): 'waiting' | 'finished' | undefined {
  const said = icon ? words(icon) : [];
  return said.some(w => WAITING.has(w)) ? 'waiting' : said.some(w => FINISHED.has(w)) ? 'finished' : undefined;
}

export function signalOf({icon, restIcon, badge, seenIcon, seenBadge}: SignalState): WebviewSignal | undefined {
  const said = icon ? words(icon) : [];
  if (said.some(w => WAITING.has(w))) {
    return 'waiting'; // stays until the extension changes the icon: opening the page does not answer it
  }
  if (icon && icon !== seenIcon && said.some(w => FINISHED.has(w))) {
    return 'finished';
  }
  const newIcon = icon !== undefined && icon !== restIcon && icon !== seenIcon;
  const newBadge = !!badge && badge !== seenBadge;
  return newIcon || newBadge ? 'activity' : undefined;
}
