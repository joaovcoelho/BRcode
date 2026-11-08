/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// Thin vendor service adapters that show UI in the app: the vendor MainThreadMessageService and
// MainThreadProgress call these, and each one sends the app the same hostRequest as before
// (`showMessage`, `progress`). Message text is never logged: it can hold user data.

import {Emitter} from '../../vendor/vscode/src/vs/base/common/event.js';
import type {IAction} from '../../vendor/vscode/src/vs/base/common/actions.js';
import type {IPrompt} from '../../vendor/vscode/src/vs/platform/dialogs/common/dialogs.js';
import type {INotification} from '../../vendor/vscode/src/vs/platform/notification/common/notification.js';
import type {IProgress, IProgressOptions, IProgressStep} from '../../vendor/vscode/src/vs/platform/progress/common/progress.js';

type Ask = (name: string, args: unknown, timeoutMs: number) => Promise<unknown>;
type Choice = {title: string; handle: number};

const WAIT = 10 * 60_000;
const PROGRESS = 10_000;

function showMessage(ask: Ask, severity: number, message: string, detail: string | undefined, source: {id?: string; label?: string}, items: Choice[]): Promise<number | undefined> {
  const answer = ask('showMessage', {severity, message, detail, extensionId: source.id, extensionName: source.label, items}, WAIT);
  if (items.length === 0) {
    answer.catch(() => {});
    return Promise.resolve(undefined);
  }
  return answer.then(h => (typeof h === 'number' ? h : undefined), () => undefined);
}

const handleOf = (action: IAction) => Number(action.id.slice(action.id.lastIndexOf('_') + 1));

/** Only what MainThreadMessageService calls: notify with extension actions, removeFilter. */
export class NotificationAdapter {
  declare readonly _serviceBrand: undefined;

  constructor(private readonly ask: Ask) {}

  notify(notification: INotification) {
    const closed = new Emitter<void>();
    const primary = notification.actions?.primary ?? [];
    const source = typeof notification.source === 'object' ? notification.source : {};
    const items = primary.map(a => ({title: a.label, handle: handleOf(a)}));
    showMessage(this.ask, notification.severity, String(notification.message), undefined, source, items).then(async handle => {
      await primary.find(a => handleOf(a) === handle)?.run();
      closed.fire();
    });
    return {onDidClose: closed.event};
  }

  removeFilter(): void {}
}

/** Only what MainThreadMessageService calls: a modal prompt. The vendor class does not pass the source. */
export class DialogAdapter {
  declare readonly _serviceBrand: undefined;

  constructor(private readonly ask: Ask) {}

  async prompt<T>(prompt: IPrompt<T>): Promise<{result?: T}> {
    const buttons = prompt.buttons ?? [];
    const items = buttons.map(b => ({title: b.label, handle: b.run({checkboxChecked: false}) as unknown as number}));
    const handle = await showMessage(this.ask, prompt.type as number, prompt.message, prompt.detail, {}, items);
    const chosen = buttons.find((_, i) => items[i].handle === handle);
    return {result: await (chosen ?? prompt.cancelButton as {run: (r: unknown) => T} | undefined)?.run({checkboxChecked: false})};
  }
}

/** Every location shows as one app progress entry. shortcut: cancel is not offered, wire onDidCancel when an extension needs it. */
export class ProgressAdapter {
  declare readonly _serviceBrand: undefined;
  private next = 0;

  constructor(private readonly ask: Ask) {}

  async withProgress<R>(options: IProgressOptions, task: (progress: IProgress<IProgressStep>) => Promise<R>): Promise<R> {
    const handle = ++this.next;
    const send = (args: object) => this.ask('progress', {handle, ...args}, PROGRESS).catch(() => {});
    const source = typeof options.source === 'object' ? options.source.label : options.source;
    send({title: options.title, extensionName: source});
    try {
      return await task({report: step => send({message: step.message})});
    } finally {
      send({done: true});
    }
  }
}
