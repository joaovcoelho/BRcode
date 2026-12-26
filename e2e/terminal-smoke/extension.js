/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// Device journeys for the extension terminal API (plan 2026-12-26-002, U7). Not shipped in the app.
const vscode = require('vscode');

let last;

function activate(context) {
  const register = (id, run) => context.subscriptions.push(vscode.commands.registerCommand(id, run));

  register('terminalSmoke.basic', () => {
    last = vscode.window.createTerminal({name: 'smoke'});
    // Same tick as createTerminal, so the call order rule (KTD3) is exercised.
    last.show();
    last.sendText('echo smoke-ok');
  });

  register('terminalSmoke.list', async () => {
    const names = await Promise.all(vscode.window.terminals.map(async t => `${t.name}:${await t.processId}`));
    vscode.window.showInformationMessage(`terminals ${names.join(', ') || 'none'}`);
  });

  register('terminalSmoke.dispose', () => {
    last?.dispose();
    last = undefined;
  });

  register('terminalSmoke.hidden', () => {
    const t = vscode.window.createTerminal({name: 'hidden-smoke', hideFromUser: true});
    setTimeout(() => t.show(), 2000);
  });

  register('terminalSmoke.badCwd', () => {
    vscode.window.createTerminal({name: 'bad-cwd', cwd: '/data/user/0/com.brcode.app/files/no-such-dir'});
  });

  register('terminalSmoke.pty', () => {
    const write = new vscode.EventEmitter();
    const pty = {
      onDidWrite: write.event,
      open: () => write.fire('pty-ok\r\n'),
      close: () => {},
      handleInput: data => write.fire(data === '\r' ? '\r\n' : data),
    };
    vscode.window.createTerminal({name: 'pty-smoke', pty}).show();
  });

  context.subscriptions.push(
    vscode.window.onDidOpenTerminal(t => console.log(`smoke opened ${t.name}`)),
    vscode.window.onDidCloseTerminal(t => console.log(`smoke closed ${t.name} ${JSON.stringify(t.exitStatus)}`)),
  );
}

module.exports = {activate, deactivate: () => {}};
