/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// Sidecar -> Hermes request/reply (src/core/extHost.ts answers):
//   -> {type:'hostRequest', id, name, args}  <- {type:'hostResult', id, result} | {type:'hostError', id, message}

type Json = Record<string, unknown>;

type Pending = {resolve: (value: unknown) => void; reject: (err: Error) => void; timer: ReturnType<typeof setTimeout>};

export function createHostRequests(emit: (msg: Json) => void) {
  let seq = 0;
  const pending = new Map<number, Pending>();
  return {
    request(name: string, args: unknown, timeoutMs: number): Promise<unknown> {
      const id = ++seq;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`hostRequest ${name} timed out after ${timeoutMs} ms`));
        }, timeoutMs);
        pending.set(id, {resolve, reject, timer});
        emit({type: 'hostRequest', id, name, args});
      });
    },
    /** Settles the request a hostResult or hostError line answers. */
    settle(msg: {type?: unknown; id?: unknown; result?: unknown; message?: unknown}): void {
      const p = typeof msg.id === 'number' ? pending.get(msg.id) : undefined;
      if (!p) {
        return;
      }
      pending.delete(msg.id as number);
      clearTimeout(p.timer);
      if (msg.type === 'hostError') {
        p.reject(new Error(String(msg.message ?? 'hostError')));
      } else {
        p.resolve(msg.result);
      }
    },
    rejectAll(reason: string): void {
      for (const p of pending.values()) {
        clearTimeout(p.timer);
        p.reject(new Error(reason));
      }
      pending.clear();
    },
  };
}
