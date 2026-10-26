/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

/// <reference types="node" />

import {execFileSync} from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const PIP = path.resolve(__dirname, '../brcode-pip.py');

test('pip wraps only the Python console scripts it installed, not native ones or npm programs', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'brpy-'));
  const distInfo = path.join(base, 'lib/python3.13/site-packages/httpie-3.2.4.dist-info');
  fs.mkdirSync(distInfo, {recursive: true});
  fs.mkdirSync(path.join(base, 'bin'));
  fs.writeFileSync(path.join(distInfo, 'RECORD'), '../../../bin/http,sha256=x,1\n../../../bin/ruff,sha256=x,1\n');
  fs.writeFileSync(path.join(base, 'bin/ruff'), '\x7fELF');
  fs.writeFileSync(path.join(base, 'bin/http'), '#!python\n');
  fs.writeFileSync(path.join(base, 'bin/claude'), '\x7fELF');

  execFileSync('python3', ['-c', `import runpy; runpy.run_path(${JSON.stringify(PIP)})['write_pybin']()`], {
    env: {...process.env, PYTHONUSERBASE: base},
  });

  expect(fs.readFileSync(path.join(base, 'brcode-pybin.sh'), 'utf8')).toBe(
    'http() { python3.13 "$PYTHONUSERBASE/bin/http" "$@"; }\n',
  );
});
