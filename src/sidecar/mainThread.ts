/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// MainThread* actors the vendor extension host calls. A small real set answers; every other
// method logs once and returns undefined. U7/U8 make documents, language features,
// diagnostics, output, configuration, SCM, terminal, chat and comments real. Notebooks, debug,
// Live Share and layout are not built.

type Handler = (...args: any[]) => unknown;

export type ActorContext = {
  log: (text: string) => void;
  onActivated: (id: string) => void;
  commands: Set<string>;
  /** Extra real handlers keyed `Sid.$method` (features.ts). */
  extra?: Record<string, Handler>;
};


function idOf(raw: unknown): string {
  return typeof raw === 'object' && raw !== null && 'value' in raw ? String((raw as {value: unknown}).value) : String(raw);
}

function consoleText(raw: string): string {
  try {
    const args = JSON.parse(raw) as unknown[];
    return args.map(a => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ');
  } catch {
    return raw;
  }
}

function errorText(err: unknown): string {
  return typeof err === 'object' && err !== null && 'message' in err ? String((err as {message: unknown}).message) : String(err);
}

function realHandlers(ctx: ActorContext): Record<string, Handler> {
  return {
    'MainThreadWindow.$getInitialState': () => ({isFocused: true, isActive: true}),
    'MainThreadChatSkills.$getTools': () => [],
    'MainThreadConsole.$logExtensionHostMessage': (m: {severity: string; arguments: string}) =>
      ctx.log(`console.${m.severity}: ${consoleText(m.arguments)}`),
    'MainThreadCommands.$registerCommand': (id: string) => {
      ctx.commands.add(id);
    },
    'MainThreadCommands.$unregisterCommand': (id: string) => {
      ctx.commands.delete(id);
    },
    'MainThreadCommands.$getCommands': () => [...ctx.commands],
    'MainThreadExtensionService.$onDidActivateExtension': (id: unknown) => ctx.onActivated(idOf(id)),
    'MainThreadExtensionService.$onExtensionActivationError': (id: unknown, err: unknown) =>
      ctx.log(`activation failed: ${idOf(id)}: ${errorText(err)}`),
    'MainThreadExtensionService.$onExtensionRuntimeError': (id: unknown, err: unknown) =>
      ctx.log(`runtime error: ${idOf(id)}: ${errorText(err)}`),
    // ponytail: messages are logged, never shown; the first button is never picked. U7 adds UI.
    'MainThreadMessageService.$showMessage': (_severity: number, message: string) => ctx.log(`message: ${message}`),
  };
}

/** Returns an actor factory: one Proxy per MainContext sid. */
export function createActors(ctx: ActorContext): (sid: string) => object {
  const real = {...realHandlers(ctx), ...ctx.extra};
  const warned = new Set<string>();
  return sid =>
    new Proxy(
      {},
      {
        get(_target, method) {
          if (typeof method !== 'string' || !method.startsWith('$')) {
            return undefined;
          }
          const key = `${sid}.${method}`;
          const handler = real[key];
          if (handler) {
            return handler;
          }
          return () => {
            if (!warned.has(key)) {
              warned.add(key);
              ctx.log(`${key} not supported in BRcode`);
            }
            return undefined;
          };
        },
      },
    );
}
