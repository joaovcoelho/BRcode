/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// MainThread* actors the vendor extension host calls. A small real set answers; every other
// method logs once and returns the empty value of its declared return type (surface.json, made by
// scripts/vscode-surface.js); each such call is counted in the fallback inventory. U7/U8 make
// documents, language features, diagnostics, output, configuration, SCM, terminal, chat and
// comments real. Notebooks, debug, Live Share and layout are not built.

import surface from './surface.json';

type Handler = (...args: any[]) => unknown;

/** One unbuilt method an extension called: what the next unit should build. */
export type FallbackHit = {sid: string; method: string; extensionId?: string; count: number; firstSeen: number};

export type ActorContext = {
  log: (text: string) => void;
  onActivated: (id: string) => void;
  commands: Set<string>;
  /** Filled with every fallback answer, keyed `Sid.$method|extensionId`. */
  inventory: Map<string, FallbackHit>;
  /** Extra real handlers keyed `Sid.$method` (features.ts). */
  extra?: Record<string, Handler>;
};


// Contexts BRcode does not provide by decision (no telemetry, notebooks, debug, AI or MCP hosts):
// they answer the empty value without a log line or an inventory entry.
export const NOT_PROVIDED = new Set([
  'MainThreadAgentEditorComments',
  'MainThreadAiEmbeddingVector',
  'MainThreadAiRelatedInformation',
  'MainThreadAiSettingsSearch',
  'MainThreadBrowserTunnelProxy',
  'MainThreadBrowsers',
  'MainThreadCodeMapper',
  'MainThreadDataChannels',
  'MainThreadDebugService',
  'MainThreadEditorInsets',
  'MainThreadEmbeddings',
  'MainThreadGitExtension',
  'MainThreadInteractive',
  'MainThreadMcpShape',
  'MainThreadMeteredConnection',
  'MainThreadNotebook',
  'MainThreadNotebookDocumentsShape',
  'MainThreadNotebookEditorsShape',
  'MainThreadNotebookKernels',
  'MainThreadNotebookRenderers',
  'MainThreadPower',
  'MainThreadProfileContentHandlers',
  'MainThreadShare',
  'MainThreadSpeechProvider',
  'MainThreadTelemetry',
  'MainThreadTerminalShellIntegration',
  'MainThreadTesting',
  'MainThreadTimeline',
]);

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

// ponytail: only an ExtensionIdentifier ({value, _lower}) or a description carrying one counts;
// a plain extension id string is not told apart from other strings.
function extensionIdOf(args: unknown[]): string | undefined {
  for (const arg of args) {
    const id = typeof arg === 'object' && arg !== null && 'identifier' in arg ? (arg as {identifier: unknown}).identifier : arg;
    if (typeof id === 'object' && id !== null && typeof (id as {_lower?: unknown})._lower === 'string') {
      return String((id as {value: unknown}).value);
    }
  }
  return undefined;
}

function emptyValue(kind: string, args: unknown[]): unknown {
  return kind === 'array' ? [] : kind === 'false' ? false : kind === 'uriArg0' ? args[0] : undefined;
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
    'MainThreadErrors.$onUnexpectedError': (err: unknown) => ctx.log(`extension error: ${errorText(err)}`),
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
          const declared: string = (surface as Record<string, Record<string, string>>)[sid]?.[method] ?? 'undefined';
          const promise = declared.startsWith('Promise<');
          const kind = promise ? declared.slice('Promise<'.length, -1) : declared;
          return (...args: unknown[]) => {
            if (NOT_PROVIDED.has(sid)) {
              const value = emptyValue(kind, args);
              return promise ? Promise.resolve(value) : value;
            }
            if (!warned.has(key)) {
              warned.add(key);
              ctx.log(`${key} not supported in BRcode (fallback: ${kind})`);
            }
            const extensionId = extensionIdOf(args);
            const hitKey = `${key}|${extensionId ?? ''}`;
            const hit = ctx.inventory.get(hitKey);
            if (hit) {
              hit.count += 1;
            } else {
              ctx.inventory.set(hitKey, {sid, method, ...(extensionId ? {extensionId} : {}), count: 1, firstSeen: Date.now()});
            }
            const value = emptyValue(kind, args);
            return promise ? Promise.resolve(value) : value;
          };
        },
      },
    );
}
