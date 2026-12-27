/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */
import type {MainThreadHandlers} from './protocol';

// MainThreadStatusBar between the vendor extension host and Hermes. The sidecar holds no state: it relays.
//   {type:'statusEntry', entry:{id, extensionId?, name, text, tooltip?, command?:{id, arguments?}, color?, backgroundColor?,
//                               ariaLabel?, alignLeft, priority?}}
//   {type:'statusEntryDispose', id}
// shortcut: a tooltip provider (hasTooltipProvider) is not asked for its tooltip; add ExtHostStatusBar.$provideTooltip when hover lands.

type Json = Record<string, unknown>;

const serializable = (value: unknown): boolean => {
  try {
    return JSON.stringify(value) !== undefined;
  } catch {
    return false;
  }
};

export function statusBarHandlers(emit: (msg: Json) => void): MainThreadHandlers {
  return {
    'MainThreadStatusBar.$setEntry': (
      id: string,
      _statusId: string,
      extensionId: string | undefined,
      name: string,
      text: string,
      tooltip: string | {value?: string} | undefined,
      _hasTooltipProvider: boolean,
      command: {id?: string; arguments?: unknown[]} | undefined,
      color: string | {id?: string} | undefined,
      backgroundColor: string | {id?: string} | undefined,
      alignLeft: boolean,
      priority: number | undefined,
      accessibility: {label?: string} | undefined,
    ) =>
      emit({
        type: 'statusEntry',
        entry: {
          id,
          extensionId,
          name,
          text,
          tooltip: typeof tooltip === 'string' ? tooltip : tooltip?.value,
          command: command?.id
            ? {id: command.id, arguments: command.arguments && serializable(command.arguments) ? command.arguments : undefined}
            : undefined,
          color,
          backgroundColor: typeof backgroundColor === 'string' ? backgroundColor : backgroundColor?.id,
          ariaLabel: accessibility?.label,
          alignLeft,
          priority,
        },
      }),
    'MainThreadStatusBar.$disposeEntry': (id: string) => emit({type: 'statusEntryDispose', id}),
  };
}
