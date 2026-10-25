/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// Writes src/sidecar/surface.json: for each MainContext proxy id of the vendor protocol, every
// $method of its MainThread*Shape mapped to the empty value of its declared return type.
// src/sidecar/mainThread.ts answers unbuilt methods with it.
//   void -> undefined, T[] -> array, boolean -> false, UriComponents -> uriArg0 (first argument),
//   anything else -> undefined; a Promise<T> return is written Promise<kind>.
//
// usage: node scripts/vscode-surface.js [protocol.ts]
//   default is the pinned vendor extHost.protocol.ts

const fs = require('fs');
const path = require('path');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..');
const PROTOCOL = path.join(ROOT, 'vendor/vscode/src/vs/workbench/api/common/extHost.protocol.ts');
const OUT = path.join(ROOT, 'src/sidecar/surface.json');

const typeName = node => (ts.isTypeReferenceNode(node) ? node.typeName.getText() : '');

function kindOf(node) {
  while (ts.isParenthesizedTypeNode(node) || (ts.isTypeOperatorNode(node) && node.operator === ts.SyntaxKind.ReadonlyKeyword)) {
    node = node.type;
  }
  if (ts.isArrayTypeNode(node) || typeName(node) === 'Array' || typeName(node) === 'ReadonlyArray') {
    return 'array';
  }
  if (node.kind === ts.SyntaxKind.BooleanKeyword) {
    return 'false';
  }
  return typeName(node) === 'UriComponents' ? 'uriArg0' : 'undefined';
}

function returnKind(node) {
  if (!node) {
    return 'undefined';
  }
  if (typeName(node) === 'Promise' && node.typeArguments?.length === 1) {
    return `Promise<${kindOf(node.typeArguments[0])}>`;
  }
  return kindOf(node);
}

/** Parses `file` and the files it imports interfaces from; `read` is injectable for tests. */
function surfaceOf(file, read = f => fs.readFileSync(f, 'utf8')) {
  const parsed = new Map();
  const parse = f => {
    if (!parsed.has(f)) {
      let text;
      try {
        text = read(f);
      } catch {
        text = undefined;
      }
      parsed.set(f, text === undefined ? undefined : ts.createSourceFile(f, text, ts.ScriptTarget.Latest, true));
    }
    return parsed.get(f);
  };

  // Methods of interface `name` as seen from `f`, own members first, then each base.
  const methodsOf = (f, name, out) => {
    const source = parse(f);
    if (!source) {
      return;
    }
    const decl = source.statements.find(s => ts.isInterfaceDeclaration(s) && s.name.text === name);
    if (!decl) {
      // Imported: follow a relative `import {name} from './x.js'` to x.ts.
      const imp = source.statements.find(
        s =>
          ts.isImportDeclaration(s) &&
          s.importClause?.namedBindings &&
          ts.isNamedImports(s.importClause.namedBindings) &&
          s.importClause.namedBindings.elements.some(e => e.name.text === name),
      );
      const spec = imp?.moduleSpecifier.text;
      if (spec?.startsWith('.')) {
        methodsOf(path.join(path.dirname(f), spec.replace(/\.js$/, '.ts')), name, out);
      }
      return;
    }
    for (const m of decl.members) {
      const key = m.name?.getText();
      if (ts.isMethodSignature(m) && key?.startsWith('$') && !(key in out)) {
        out[key] = returnKind(m.type);
      }
    }
    for (const clause of decl.heritageClauses ?? []) {
      for (const base of clause.types) {
        methodsOf(f, base.expression.getText(), out);
      }
    }
  };

  const source = parse(file);
  const mainContext = source.statements
    .filter(ts.isVariableStatement)
    .flatMap(s => s.declarationList.declarations)
    .find(d => d.name.getText() === 'MainContext');
  const surface = {};
  for (const prop of mainContext.initializer.properties) {
    const call = prop.initializer;
    const sid = call.arguments[0].text;
    surface[sid] = {};
    methodsOf(file, typeName(call.typeArguments[0]), surface[sid]);
  }
  return surface;
}

if (require.main === module) {
  const surface = surfaceOf(path.resolve(process.argv[2] || PROTOCOL));
  fs.writeFileSync(OUT, JSON.stringify(surface, null, 2) + '\n');
  console.log(`${path.relative(ROOT, OUT)}: ${Object.keys(surface).length} contexts`);
}

module.exports = {PROTOCOL, surfaceOf};
