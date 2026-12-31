/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// The app's quick input cards (as selectTheme uses them), as promises. Dismiss resolves undefined.

import {useExtensionPrompts, type PickItem, type Prompt} from '../../host/quickInput';

// Far below selectTheme's ids, and below zero: the extension host's card ids never are.
let lastId = -1000;

const card = (id: number, reason: string) => ({
  id,
  extensionName: 'BRcode',
  reason,
  back: false,
  busy: false,
  enabled: true,
});

const show = (prompt: Prompt) => useExtensionPrompts.setState({prompt});
const close = () => useExtensionPrompts.setState({prompt: undefined});
const busy = () => !!useExtensionPrompts.getState().prompt;

/** `check` returns the text of an error; the card then stays with what was typed. */
export function askText(
  reason: string,
  {placeHolder, value = '', check}: {placeHolder?: string; value?: string; check: (text: string) => string | undefined | Promise<string | undefined>},
): Promise<string | undefined> {
  return new Promise(done => {
    if (busy()) {
      done(undefined);
      return;
    }
    const id = --lastId;
    let text = value;
    const put = (message?: string) =>
      show({
        ...card(id, reason),
        kind: 'input',
        password: false,
        placeHolder,
        value: text,
        validation: message ? {message, severity: 3} : undefined,
        send: event => {
          if (event.event === 'value') {
            text = event.value;
          } else if (event.event === 'hide') {
            done(undefined);
          } else if (event.event === 'accept') {
            void Promise.resolve(check(text)).then(error => {
              if (error) {
                put(error);
              } else {
                close();
                done(text);
              }
            });
          }
        },
      });
    put();
  });
}

export type Choice = Omit<PickItem, 'handle'>;

/** Returns `update` as well, for details that arrive while the list is open. */
export function openPick(reason: string, choices: Choice[]): {picked: Promise<number | undefined>; update: (next: Choice[]) => void} {
  const id = --lastId;
  let update: (next: Choice[]) => void = () => {};
  const picked = new Promise<number | undefined>(done => {
    if (busy()) {
      done(undefined);
      return;
    }
    let handle: number | undefined;
    const put = (items: Choice[]) =>
      show({
        ...card(id, reason),
        kind: 'pick',
        canPickMany: false,
        filterFrom: 5,
        items: items.map((item, i) => ({...item, handle: i})),
        selected: [],
        send: event => {
          if (event.event === 'selection') {
            handle = event.handles[0];
          } else if (event.event === 'accept') {
            close();
            done(handle);
          } else if (event.event === 'hide') {
            done(undefined);
          }
        },
      });
    put(choices);
    update = next => {
      if ((useExtensionPrompts.getState().prompt as {id?: number} | undefined)?.id === id) {
        put(next);
      }
    };
  });
  return {picked, update: next => update(next)};
}

/** A message with buttons; resolves the index of the one tapped. */
export function askMessage(message: string, buttons: string[], detail?: string): Promise<number | undefined> {
  return new Promise(resolve => {
    if (busy()) {
      resolve(undefined);
      return;
    }
    show({kind: 'message', extensionName: 'BRcode', reason: message, detail, items: buttons.map((title, handle) => ({title, handle})), resolve});
  });
}
