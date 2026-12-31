/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/**
 * @jest-environment node
 */

const {execFileSync, spawnSync} = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const EXT = path.join(ROOT, 'vendor/vscode/extensions/pdf-preview');
const HAVE_VENDOR = fs.existsSync(path.join(EXT, 'package.json'));
const read = file => fs.readFileSync(file, 'utf8');

// A one-page PDF with the password "brcode" (standard security handler, revision 2).
const SECRET = fs.readFileSync(path.join(__dirname, 'fixtures/secret.pdf'));

(HAVE_VENDOR ? describe : describe.skip)('the built-in PDF preview bundle', () => {
  let out;
  const file = name => path.join(out, name);

  beforeAll(() => {
    out = fs.mkdtempSync(path.join(os.tmpdir(), 'brcode-pdf-'));
    execFileSync(process.execPath, [path.join(ROOT, 'scripts/build-pdf.js'), '--out', out]);
  }, 180000);

  afterAll(() => fs.rmSync(out, {recursive: true, force: true}));

  test('pins the pdf.js version of the vendor extension', () => {
    const vendor = JSON.parse(read(path.join(EXT, 'package.json'))).dependencies['pdfjs-dist'];
    const lock = JSON.parse(read(path.join(ROOT, 'scripts/pdf-deps/package-lock.json'))).packages['node_modules/pdfjs-dist'];
    expect(lock.version).toBe(vendor);
    expect(lock.integrity).toMatch(/^sha512-/);
    expect(read(path.join(ROOT, 'NOTICE.txt'))).toContain(`pdf.js ${vendor}`);
  });

  test('has the extension, its page, the worker and the files pdf.js loads', () => {
    const manifest = JSON.parse(read(file('package.json')));
    expect(manifest.capabilities.untrustedWorkspaces.supported).toBe(true);
    expect(manifest.contributes.commands.map(c => c.command)).not.toContain('pdfPreview.goToSection');
    expect(JSON.stringify(manifest.contributes.menus)).not.toContain('goToSection');
    for (const name of ['out/extension.js', 'preview-out/index.js', 'preview-out/index.css', 'preview-out/pdfjs/pdf.worker.min.mjs',
      'preview-out/pdfjs/cmaps/UniJIS-UCS2-H.bcmap', 'preview-out/pdfjs/standard_fonts/FoxitSymbol.pfb', 'preview-out/images/loading-icon.gif']) {
      expect([name, fs.existsSync(file(name))]).toEqual([name, true]);
    }
  });

  test('sizes a page without CSS round() where the WebView does not know it', () => {
    const page = read(file('preview-out/index.js'));
    expect(page.match(/CSS\.supports\("width","round\(down, 1px, 1px\)"\)\?`round\([^`]*`:`calc\(var\(--total-scale-factor\) \* \$\{\w+\}px\)`/g)).toHaveLength(2);
  });

  test('a WebView older than 113 gets a message, and one at 113 runs on', () => {
    const banner = read(file('preview-out/index.js')).split('\n')[0];
    const run = version => {
      const message = {textContent: ''};
      try {
        // eslint-disable-next-line no-new-func -- runs the banner as the page would
        new Function('navigator', 'document', banner)({userAgent: `Mozilla/5.0 (Linux; Android 12; wv) Chrome/${version}.0.0.0 Mobile`}, {getElementById: () => message});
      } catch (error) {
        return [error.message, message.textContent];
      }
      return ['ran', message.textContent];
    };
    expect(run(112)).toEqual(['WebView too old', expect.stringContaining('113 or later. This phone has version 112.')]);
    expect(run(113)).toEqual(['ran', '']);
  });

  // Node plays the older WebView: the APIs Chromium 113 lacks are gone before the built worker loads.
  test('the built worker opens a PDF with a password on an engine without the new APIs', () => {
    const worker = require('url').pathToFileURL(file('preview-out/pdfjs/pdf.worker.min.mjs')).href;
    const lib = require('url').pathToFileURL(path.join(ROOT, 'scripts/pdf-deps/node_modules/pdfjs-dist/legacy/build/pdf.mjs')).href;
    const script = `
      delete Promise.withResolvers; delete Promise.try; delete URL.parse; delete AbortSignal.any; delete globalThis.Iterator;
      delete ArrayBuffer.prototype.transfer; delete ArrayBuffer.prototype.transferToFixedLength; delete ReadableStream.prototype[Symbol.asyncIterator];
      const {getDocument} = await import(${JSON.stringify(lib)});
      // The library's own polyfills must not stand in for the worker's: on the device the two do not share them.
      delete ArrayBuffer.prototype.transfer; delete ArrayBuffer.prototype.transferToFixedLength;
      globalThis.pdfjsWorker = await import(${JSON.stringify(worker)});
      const data = () => new Uint8Array(Buffer.from('${SECRET.toString('base64')}', 'base64'));
      const refused = await getDocument({data: data(), password: 'abc'}).promise.then(() => 'opened', e => e.name);
      const doc = await getDocument({data: data(), password: 'brcode'}).promise;
      const page = await doc.getPage(1);
      const text = (await page.getTextContent()).items.map(i => i.str).join('');
      // The drawing commands: an API the worker lacks empties them, and the page stays white.
      // A page with embedded fonts, as most documents have.
      const real = await getDocument({data: new Uint8Array((await import('fs')).readFileSync(${JSON.stringify(path.join(ROOT, 'TDD - BRcode.pdf'))}))}).promise;
      const drawn = (await (await real.getPage(1)).getOperatorList()).fnArray.length;
      console.log(JSON.stringify([refused, doc.numPages, text, drawn > 0]));`;
    const {stdout, stderr} = spawnSync(process.execPath, ['--input-type=module', '-e', script], {encoding: 'utf8'});
    // pdf.js only warns when it drops the rest of a page.
    expect(stdout + stderr).not.toContain('ignoring errors');
    expect(JSON.parse(stdout.trim().split('\n').pop())).toEqual(['PasswordException', 1, 'BRcode secret page 1', true]);
  }, 60000);
});
