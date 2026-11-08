/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// MainThreadQuickOpen and MainThreadProgress: the vendor extension host asks, Hermes shows the UI.

import {untagTitle} from './callerTag.js';

type Ask = (name: string, args: unknown, timeoutMs: number) => Promise<unknown>;

const WAIT = 10 * 60_000;
const PROGRESS = 10_000;

const pending = new Map<number, {options: any; resolve: (value: unknown) => void}>();

/** Answers every waiting $show with undefined, so no extension call stays pending. */
export function clearPendingQuickPicks(): void {
  pending.forEach(entry => entry.resolve(undefined));
  pending.clear();
}

function reason(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function quickInputHandlers(ask: Ask, log: (text: string) => void, nameOf: (id: string) => string | undefined = () => undefined) {
  clearPendingQuickPicks(); // a new extension host: the old one's prompts have no one to answer
  const caller = (title: unknown) => {
    const {extensionId, title: tagged} = untagTitle(title);
    const extensionName = extensionId ? nameOf(extensionId) : undefined;
    // eslint-disable-next-line no-control-regex
    const plain = tagged?.replace(/\u0001/g, '');
    return {title: plain, extensionId: extensionName ? extensionId : undefined, extensionName};
  };
  // shortcut: cancel is not offered; wire $acceptProgressCanceled when an extension needs it.
  const progress = (args: unknown) => {
    ask('progress', args, PROGRESS).catch(() => {});
  };
  return {
    // The host calls $show first and $setItems later, so $show waits for the items.
    'MainThreadQuickOpen.$show': (instance: number, options: any) =>
      new Promise(resolve => {
        pending.set(instance, {options, resolve});
        setTimeout(() => {
          if (pending.get(instance)?.resolve === resolve) {
            pending.delete(instance);
          }
          resolve(undefined);
        }, WAIT).unref();
      }),
    'MainThreadQuickOpen.$setItems': async (instance: number, items: any[]) => {
      const entry = pending.get(instance);
      if (!entry) {
        return;
      }
      pending.delete(instance);
      const {options} = entry;
      try {
        entry.resolve(
          await ask(
            'quickPick',
            {
              ...caller(options?.title),
              placeHolder: options?.placeHolder,
              canPickMany: options?.canPickMany === true,
              items: items
                .filter(i => i.type !== 'separator')
                .map(i => ({handle: i.handle, label: i.label, description: i.description, detail: i.detail, picked: i.picked})),
            },
            WAIT,
          ),
        );
      } catch (err) {
        log(`quick pick failed: ${reason(err)}`);
        entry.resolve(undefined);
      }
    },
    'MainThreadQuickOpen.$setError': (instance: number) => {
      pending.get(instance)?.resolve(undefined);
      pending.delete(instance);
    },
    // shortcut: validateInput is not run; add $validateInput round-trips if an extension needs live validation.
    'MainThreadQuickOpen.$input': async (options: any) => {
      try {
        const text = await ask(
          'inputBox',
          {...caller(options?.title), prompt: options?.prompt, placeHolder: options?.placeHolder, value: options?.value, password: options?.password === true},
          WAIT,
        );
        return typeof text === 'string' ? text : undefined;
      } catch (err) {
        log(`input box failed: ${reason(err)}`);
        return undefined;
      }
    },
    'MainThreadProgress.$startProgress': (handle: number, options: any, extensionId?: string) =>
      progress({handle, title: options?.title, extensionName: extensionId ? nameOf(extensionId) : undefined}),
    'MainThreadProgress.$progressReport': (handle: number, step: any) => progress({handle, message: step?.message}),
    'MainThreadProgress.$progressEnd': (handle: number) => progress({handle, done: true}),
  };
}
