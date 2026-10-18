/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// Fixture for the extension host tests and the device smoke (60-eh.sh).
const os = require('os');
const vscode = require('vscode');

let calls = 0;

function activate(context) {
  console.log(
    `brcode-noop activated platform=${process.platform} os=${os.platform()} real=${process.env.BRCODE_REAL_PLATFORM}`,
  );
  context.subscriptions.push(
    vscode.commands.registerCommand('brcodeNoop.hello', () => {
      calls += 1;
      console.log(`brcode-noop: hello ${calls}`);
      return `hello ${calls}`;
    }),
  );
}

function deactivate() {}

module.exports = {activate, deactivate};
