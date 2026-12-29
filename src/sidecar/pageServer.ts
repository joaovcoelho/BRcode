/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// "Open in External Browser": one HTML file of the opened folder, for the phone's own browser, at an address nobody
// can guess. The rules are those of the preview (PreviewPages.kt pageFile and pageHeaders).

import {randomBytes} from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type {AddressInfo} from 'node:net';
import path from 'node:path';

/** `html`: the text with unsaved edits, when it has any. */
export type ServedPage = {root: string; file: string; scripts: boolean; html?: string};

const TYPES: {[ext: string]: string} = {
  html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8',
  json: 'application/json; charset=utf-8', map: 'application/json; charset=utf-8', txt: 'text/plain; charset=utf-8', md: 'text/plain; charset=utf-8', csv: 'text/plain; charset=utf-8',
  svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', wasm: 'application/wasm', mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', xml: 'application/xml',
};

const headers = (scripts: boolean) => ({
  'Content-Security-Policy': scripts
    ? "default-src 'self' https: data: blob: 'unsafe-inline' 'unsafe-eval'; connect-src 'self' https: wss: data: blob:; object-src 'none'; form-action 'none'"
    : "default-src 'none'; style-src 'self' https: 'unsafe-inline'; img-src 'self' https: data:; font-src 'self' https: data:; media-src 'self' https:; form-action 'none'",
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'no-store',
});

/** The real path of a file a page may read; 403 for a hidden one or one outside, also through links; 404 for none. */
export function pagePath(root: string, rel: string): string | 403 | 404 {
  const hidden = (p: string) => p.split('/').some(part => part.startsWith('.'));
  if (hidden(rel)) {
    return 403;
  }
  const base = fs.realpathSync(root);
  let file: string;
  try {
    file = fs.realpathSync(path.join(base, rel));
  } catch {
    return 404;
  }
  if (!file.startsWith(`${base}/`) || hidden(path.relative(base, file))) {
    return 403;
  }
  return fs.statSync(file).isFile() ? file : 404;
}

export function createPageServer() {
  const servers = new Map<string, http.Server>();
  const key = ({root, file}: Pick<ServedPage, 'root' | 'file'>) => `${root}\n${file}`;
  const close = (page: Pick<ServedPage, 'root' | 'file'>) => {
    const server = servers.get(key(page));
    servers.delete(key(page));
    server?.close();
    server?.closeAllConnections();
  };
  return {
    close,
    /** Each page has a port of its own, so what it saves in the browser is its own too. */
    async open(page: ServedPage): Promise<string> {
      close(page);
      const secret = randomBytes(24).toString('base64url');
      const server = http.createServer((req, res): unknown => {
        const end = (code: number, text: string) => res.writeHead(code, {'Content-Type': 'text/plain'}).end(text);
        // A page of another site can point its own name at this phone; the browser then sends that name.
        if (req.headers.host !== `127.0.0.1:${(server.address() as AddressInfo).port}` || (req.method !== 'GET' && req.method !== 'HEAD')) {
          return end(403, 'Forbidden');
        }
        let rel: string;
        try {
          rel = decodeURIComponent(new URL(req.url ?? '/', 'http://127.0.0.1').pathname);
        } catch {
          return end(400, 'Bad request');
        }
        if (!rel.startsWith(`/${secret}/`)) {
          return end(404, 'Not found');
        }
        rel = rel.slice(secret.length + 2);
        const type = TYPES[path.extname(rel).slice(1).toLowerCase()] ?? 'application/octet-stream';
        if (rel === page.file && page.html !== undefined) {
          return res.writeHead(200, {...headers(page.scripts), 'Content-Type': type}).end(page.html);
        }
        const file = pagePath(page.root, rel);
        if (typeof file === 'number') {
          return end(file, file === 403 ? 'Forbidden. A previewed page cannot read hidden files or files outside the opened folder.' : 'Not found');
        }
        // The user said yes to the page, not to another document that it shows in a frame.
        res.writeHead(200, {...headers(page.scripts && (rel === page.file || !/html|svg|xml/.test(type))), 'Content-Type': type});
        return fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
      });
      await new Promise<void>((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
      servers.set(key(page), server);
      return `http://127.0.0.1:${(server.address() as AddressInfo).port}/${secret}/${page.file.split('/').map(encodeURIComponent).join('/')}`;
    },
  };
}
