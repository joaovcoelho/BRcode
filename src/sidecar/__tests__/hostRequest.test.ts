/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/// <reference types="node" />

const {createHostRequests} = require('../hostRequest') as {
  createHostRequests: (emit: (msg: Record<string, unknown>) => void) => {
    request: (name: string, args: unknown, timeoutMs: number) => Promise<unknown>;
    settle: (msg: Record<string, unknown>) => void;
    rejectAll: (reason: string) => void;
  };
};

test('a hostResult resolves the request with the same id', async () => {
  const emit = jest.fn();
  const h = createHostRequests(emit);
  const done = h.request('pick', {items: [1]}, 1000);
  const {id} = emit.mock.calls[0][0];
  expect(emit).toHaveBeenCalledWith({type: 'hostRequest', id, name: 'pick', args: {items: [1]}});
  h.settle({type: 'hostResult', id: id + 1, result: 'other'});
  h.settle({type: 'hostResult', id, result: 'one'});
  await expect(done).resolves.toBe('one');
});

test('a hostError rejects with its message', async () => {
  const emit = jest.fn();
  const h = createHostRequests(emit);
  const done = h.request('pick', undefined, 1000);
  h.settle({type: 'hostError', id: emit.mock.calls[0][0].id, message: 'no handler'});
  await expect(done).rejects.toThrow('no handler');
});

test('a hostError without a message still rejects with a reason', async () => {
  const emit = jest.fn();
  const h = createHostRequests(emit);
  const done = h.request('pick', undefined, 1000);
  h.settle({type: 'hostError', id: emit.mock.calls[0][0].id});
  await expect(done).rejects.toThrow('hostError');
});

test('a request without an answer rejects after its timeout', async () => {
  jest.useFakeTimers();
  const h = createHostRequests(jest.fn());
  const done = h.request('pick', undefined, 50);
  jest.advanceTimersByTime(50);
  await expect(done).rejects.toThrow('hostRequest pick timed out after 50 ms');
  jest.useRealTimers();
});

test('closing rejects every pending request', async () => {
  const h = createHostRequests(jest.fn());
  const a = h.request('a', undefined, 1000);
  const b = h.request('b', undefined, 1000);
  h.rejectAll('stdin closed');
  await expect(a).rejects.toThrow('stdin closed');
  await expect(b).rejects.toThrow('stdin closed');
});
