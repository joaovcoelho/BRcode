/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// Type-checks src/sidecar against the pinned VS Code source. Errors inside VS Code's own files are
// ignored: they come from type packages its developers install and we do not.
// usage: node scripts/typecheck-sidecar.js [project]

const path = require('path');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..');
const PROJECT = path.join(ROOT, 'src/sidecar/tsconfig.json');

function sidecarErrors(project = PROJECT) {
  const host = {...ts.sys, onUnRecoverableConfigFileDiagnostic: d => { throw new Error(ts.flattenDiagnosticMessageText(d.messageText, '\n')); }};
  const config = ts.getParsedCommandLineOfConfigFile(project, {}, host);
  const program = ts.createProgram(config.fileNames, config.options);
  const own = program.getSourceFiles().filter(f => config.fileNames.includes(f.fileName) && !f.isDeclarationFile);
  if (!own.length) {
    throw new Error(`typecheck-sidecar: ${project} has no files`);
  }
  const diagnostics = [
    ...config.errors,
    ...program.getOptionsDiagnostics(),
    ...own.flatMap(f => [...program.getSyntacticDiagnostics(f), ...program.getSemanticDiagnostics(f)]),
  ];
  return diagnostics.map(d => {
    const text = ts.flattenDiagnosticMessageText(d.messageText, '\n');
    if (!d.file) {
      return text;
    }
    const {line, character} = d.file.getLineAndCharacterOfPosition(d.start);
    return `${path.relative(ROOT, d.file.fileName)}(${line + 1},${character + 1}): TS${d.code}: ${text}`;
  });
}

if (require.main === module) {
  const errors = sidecarErrors(process.argv[2]);
  errors.forEach(e => console.error(e));
  process.exit(errors.length ? 1 : 0);
}

module.exports = {sidecarErrors};
