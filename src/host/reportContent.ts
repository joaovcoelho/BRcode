/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// "Report AI Content...": a new issue where the content came from. Google Play asks apps with
// generated content for a way to report it.

import {openExternal} from './app';
import {listExtensions, readIssueUrl} from './extensions';
import {quickPick, type QuickInputEvent} from './quickInput';
import {UPDATE_REPO} from './updates';

const BRCODE_ISSUE = `https://github.com/${UPDATE_REPO}/issues/new`;
let pickId = 2_100_000_000;

/** The index the user taps in the quick pick, or undefined when dismissed. */
function pick(labels: string[]): Promise<number | undefined> {
  const id = pickId++;
  return new Promise(resolve => {
    let handle: number | undefined;
    const send = (_id: number, event: QuickInputEvent) => {
      if (event.event === 'selection') {
        handle = event.handles[0];
      } else if (event.event === 'accept' || event.event === 'hide') {
        void quickPick({id, closed: true}, send);
        resolve(handle);
      }
    };
    void quickPick({id, extensionName: 'BRcode', title: 'Report AI content from', items: labels.map((label, i) => ({handle: i, label}))}, send);
  });
}

/** Asks which extension only when there is more than BRcode to report to. */
export async function reportAiContent(): Promise<void> {
  const rows = await Promise.all(
    listExtensions()
      .filter(ext => ext.hasCode && ext.enablement === 'enabled')
      .map(async ext => ({label: ext.name, url: await readIssueUrl(ext)})),
  );
  const targets = [{label: 'BRcode', url: BRCODE_ISSUE}, ...rows.filter((row): row is {label: string; url: string} => !!row.url)];
  const chosen = targets.length === 1 ? 0 : await pick(targets.map(t => t.label));
  if (chosen !== undefined) {
    await openExternal(targets[chosen].url, true); // inside BRcode, whatever brcode.openLinks says
  }
}
