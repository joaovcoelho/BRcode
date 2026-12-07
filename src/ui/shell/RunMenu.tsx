/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {DropTray, TrayRow, TraySeparator, type TrayAnchor} from './DropTray';
import type {MenuCommands} from './WorkbenchMenu';

// VS Code's editor Run button and Run menu: the file run first, then debugging, tasks and the Run view.
const RUN_GROUPS: Array<Array<[string, string]>> = [
  [['workbench.action.debug.run', 'Run File']],
  [
    ['workbench.action.debug.start', 'Start Debugging'],
    ['workbench.action.tasks.runTask', 'Run Task...'],
  ],
  [['workbench.view.debug', 'Run and Debug']],
];

/** The tray under the title bar Run button. */
export function RunMenu({anchor, onClose, commands}: {anchor: TrayAnchor | null; onClose: () => void; commands: MenuCommands}) {
  return (
    <DropTray anchor={anchor} label="Run menu" onClose={onClose}>
      {RUN_GROUPS.map((group, i) => [
        i > 0 ? <TraySeparator key={`sep${i}`} /> : null,
        ...group.map(([command, title]) => (
          <TrayRow
            key={command}
            title={title}
            strong={i === 0}
            disabled={!commands.enabled(command)}
            onPress={() => {
              onClose();
              commands.run(command);
            }}
          />
        )),
      ])}
    </DropTray>
  );
}
