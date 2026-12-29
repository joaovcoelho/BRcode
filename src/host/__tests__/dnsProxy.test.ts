/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import net from 'net';

// The preload's Android steps are gated on the platform, so requiring it on the test host only exports helpers.
const {startConnectProxy, proxyPairs} = require('../brcode-node-preload.cjs');

const URL = 'http://brcode:t@127.0.0.1:1';

test('adds HTTPS_PROXY and loopback NO_PROXY to a child env', () => {
  expect(proxyPairs(['PATH=/bin'], URL)).toEqual(['PATH=/bin', `HTTPS_PROXY=${URL}`, 'NO_PROXY=localhost,127.0.0.1,::1']);
});

test('keeps a proxy the caller already chose', () => {
  const pairs = ['https_proxy=http://corp:8080', 'PATH=/bin'];
  expect(proxyPairs(pairs, URL)).toBe(pairs);
});

test('merges an existing NO_PROXY', () => {
  expect(proxyPairs(['NO_PROXY=intranet'], URL)).toEqual([`HTTPS_PROXY=${URL}`, 'NO_PROXY=intranet,localhost,127.0.0.1,::1']);
});

function connect(proxy: string, target: string, auth?: string) {
  const {port, username, password} = new globalThis.URL(proxy);
  return new Promise<{status: string; sock: net.Socket}>((resolve, reject) => {
    const sock = net.connect(Number(port), '127.0.0.1', () => {
      const header = auth ?? `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;
      sock.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\nProxy-Authorization: ${header}\r\n\r\n`);
    });
    sock.once('data', d => resolve({status: d.toString().split('\r\n')[0], sock}));
    sock.on('error', reject);
  });
}

test('tunnels an authorized CONNECT and refuses one without the token', async () => {
  const echo = net.createServer(s => s.pipe(s)).listen(0, '127.0.0.1');
  await new Promise(r => echo.once('listening', r));
  const target = `127.0.0.1:${(echo.address() as net.AddressInfo).port}`;
  let proxy = '';
  const server = startConnectProxy((u: string) => (proxy = u));
  await new Promise(r => server.once('listening', r));

  const refused = await connect(proxy, target, 'Basic bad');
  expect(refused.status).toBe('HTTP/1.1 407 Proxy Authentication Required');
  refused.sock.destroy();

  const ok = await connect(proxy, target);
  expect(ok.status).toBe('HTTP/1.1 200 Connection Established');
  const reply = new Promise<string>(r => ok.sock.once('data', d => r(d.toString())));
  ok.sock.write('ping');
  await expect(reply).resolves.toBe('ping');
  ok.sock.destroy();
  server.close();
  echo.close();
});
