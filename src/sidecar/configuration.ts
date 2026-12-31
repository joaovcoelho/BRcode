/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// IConfigurationService for the vendor MainThreadConfiguration: defaults from the extension
// manifests (through the vendor registry), user settings in <stateDir>/User/settings.json and
// workspace settings in <root>/.vscode/settings.json. Writes run the vendor ConfigurationEditing
// (see services.ts for its adapters).

import {Queue} from '../../vendor/vscode/src/vs/base/common/async.js';
import {Emitter} from '../../vendor/vscode/src/vs/base/common/event.js';
import {Disposable} from '../../vendor/vscode/src/vs/base/common/lifecycle.js';
import {ResourceMap} from '../../vendor/vscode/src/vs/base/common/map.js';
import {extUriBiasedIgnorePathCase} from '../../vendor/vscode/src/vs/base/common/resources.js';
import {URI} from '../../vendor/vscode/src/vs/base/common/uri.js';
import {
  ConfigurationTarget,
  IConfigurationChange,
  IConfigurationChangeEvent,
  IConfigurationOverrides,
  IConfigurationService,
  isConfigurationOverrides,
} from '../../vendor/vscode/src/vs/platform/configuration/common/configuration.js';
import {Configuration, ConfigurationChangeEvent, ConfigurationModel, UserSettings} from '../../vendor/vscode/src/vs/platform/configuration/common/configurationModels.js';
import {ConfigurationScope, Extensions, type IConfigurationRegistry, type IConfigurationPropertySchema} from '../../vendor/vscode/src/vs/platform/configuration/common/configurationRegistry.js';
import {Registry} from '../../vendor/vscode/src/vs/platform/registry/common/platform.js';
import '../../vendor/vscode/src/vs/editor/common/config/editorConfigurationSchema.js'; // registers every editor.* schema
import {DefaultConfiguration} from '../../vendor/vscode/src/vs/platform/configuration/common/configurations.js';
import {IFileService} from '../../vendor/vscode/src/vs/platform/files/common/files.js';
import {ILogService} from '../../vendor/vscode/src/vs/platform/log/common/log.js';
import {ConfigurationEditing, EditableConfigurationTarget} from '../../vendor/vscode/src/vs/workbench/services/configuration/common/configurationEditing.js';
import {ExtensionIdentifier, type IExtensionDescription} from '../../vendor/vscode/src/vs/platform/extensions/common/extensions.js';
import '../../vendor/vscode/src/vs/workbench/api/common/configurationExtensionPoint.js'; // registers the `configuration` extension point
import {ThemeSettingDefaults} from '../../vendor/vscode/src/vs/workbench/services/themes/common/workbenchThemeService.js';
import {ExtensionMessageCollector, ExtensionsRegistry, type IExtensionPointUser} from '../../vendor/vscode/src/vs/workbench/services/extensions/common/extensionsRegistry.js';

type Json = Record<string, any>;

// Workspace settings files hold only these scopes (vendor WORKSPACE_SCOPES).
const WORKSPACE_FILE_SCOPES = [ConfigurationScope.WINDOW, ConfigurationScope.RESOURCE, ConfigurationScope.LANGUAGE_OVERRIDABLE, ConfigurationScope.MACHINE_OVERRIDABLE];

const users = new Map<string, IExtensionPointUser<unknown>>();

const registry = Registry.as<IConfigurationRegistry>(Extensions.Configuration);

const colour = (description: string, value: string): IConfigurationPropertySchema => ({
  type: 'string', default: value, description, pattern: '^#[0-9a-fA-F]{6}$', patternErrorMessage: 'Use a colour as #rrggbb.',
});

registry.registerConfiguration({
  id: 'brcode',
  title: 'BRcode',
  order: 1000,
  properties: {
    'brcode.keyboard.openOn': {
      type: 'string', enum: ['doubleTap', 'singleTap'], enumItemLabels: ['Double tap', 'Single tap'], default: 'doubleTap',
      description: 'The gesture that opens a hidden keyboard.',
    },
    'brcode.keyboard.physicalKeyboard.enabled': {
      type: 'boolean', default: true, order: 1,
      description: 'Keep the on-screen keyboard closed while a physical keyboard is connected. Three taps on a field open it.',
    },
    'brcode.keyboard.physicalKeyboard.devices': {
      type: 'object', default: {}, order: 2, additionalProperties: {type: 'boolean'},
      description: 'Devices that count as your keyboard. Its keys still type when unticked.',
    },
    'brcode.extraKeys.layout': {type: ['object', 'null'], default: null, description: 'The layout of the extra keys bar. Null uses the default layout.'},
    'brcode.extraKeys.background': colour('Background colour of the extra keys bar.', '#0f1f14'),
    'brcode.extraKeys.foreground': colour('Key colour of the extra keys bar.', '#9cf29c'),
    'brcode.openLinks': {
      type: 'string', enum: ['inApp', 'browser'], enumDescriptions: ['Open web links in a tab over the app.', 'Open web links in the browser.'],
      default: 'inApp', description: 'Where web links open.',
    },
    'brcode.layout.mode': {
      type: 'string', enum: ['auto', 'code', 'agent'], enumDescriptions: ['Code layout in landscape, agent layout in portrait.', 'Always the code layout.', 'Always the agent layout.'],
      default: 'auto', description: 'The workbench layout.',
    },
    'brcode.terminal.renderer': {
      type: 'string', enum: ['grid', 'line'], enumDescriptions: ['Full terminal screen.', 'Line mode.'],
      default: 'grid', description: 'How the terminal draws its output.',
    },
    'brcode.terminal.promptName': {type: 'string', default: '', description: 'The name in the terminal prompt. Empty uses the folder name.'},
    'brcode.marketplace.url': {type: 'string', default: 'https://open-vsx.org', description: 'The extension registry. Only https addresses work.'},
    'brcode.glibc.buildOverrides': {type: 'array', default: [], description: 'Extension builds to replace when an extension does not run on this device.'},
  },
});

// shortcut: workbench contribution modules are browser code and must not load, so these schemas are copies
// (source file in each comment); copy again when the vendor pin changes one.
registry.registerConfiguration({
  id: 'workbench',
  title: 'Workbench',
  properties: {
    // workbench/services/themes/common/themeConfiguration.ts
    'workbench.colorTheme': {type: 'string', default: ThemeSettingDefaults.COLOR_THEME_DARK, markdownDescription: 'Specifies the color theme used in the workbench when `#window.autoDetectColorScheme#` is not enabled.'},
    'window.autoDetectColorScheme': {type: 'boolean', default: false, markdownDescription: 'If enabled, will automatically select a color theme based on the system color mode.'},
    // workbench/electron-browser/desktop.contribution.ts
    'window.zoomLevel': {type: 'number', default: 0, markdownDescription: 'Adjust the default zoom level for all windows. Each increment above `0` (e.g. `1`) or below (e.g. `-1`) represents zooming `20%` larger or smaller.'},
    // platform/list/browser/listService.ts
    'workbench.tree.renderIndentGuides': {type: 'string', enum: ['none', 'onHover', 'always'], default: 'onHover', description: 'Controls whether the tree should render indent guides.'},
    // BRcode only: src/services/statusEntries.ts
    'workbench.statusBar.hidden': {type: 'array', items: {type: 'string'}, default: [], description: 'Ids of the status bar items to hide.'},
  },
});
registry.registerConfiguration({
  id: 'files',
  title: 'Files',
  properties: {
    // workbench/contrib/files/browser/files.contribution.ts
    'files.autoSave': {
      type: 'string', enum: ['off', 'afterDelay', 'onFocusChange'], default: 'afterDelay', scope: ConfigurationScope.LANGUAGE_OVERRIDABLE,
      markdownEnumDescriptions: [
        'An editor with changes is never automatically saved.',
        'An editor with changes is automatically saved after a delay.',
        'An editor with changes is automatically saved when the editor loses focus.',
      ],
      markdownDescription: 'Controls [auto save](https://code.visualstudio.com/docs/editor/codebasics#_save-auto-save) of editors that have unsaved changes.',
    },
    'files.exclude': {
      type: 'object', scope: ConfigurationScope.RESOURCE,
      default: {'**/.git': true, '**/.svn': true, '**/.hg': true, '**/.DS_Store': true, '**/Thumbs.db': true},
      markdownDescription: 'Configure glob patterns for excluding files and folders.',
    },
    // workbench/contrib/search/browser/search.contribution.ts
    'search.exclude': {
      type: 'object', scope: ConfigurationScope.RESOURCE,
      default: {'**/node_modules': true, '**/bower_components': true, '**/*.code-search': true},
      markdownDescription: 'Configure glob patterns for excluding files and folders in searches. Inherits all glob patterns from the `#files.exclude#` setting.',
    },
  },
});
registry.registerConfiguration({
  id: 'update',
  title: 'Update',
  properties: {
    // platform/update/common/update.config.contribution.ts. BRcode checks only at the start, on GitHub.
    'update.mode': {
      type: 'string', enum: ['manual', 'start'], default: 'start', scope: ConfigurationScope.APPLICATION,
      enumDescriptions: ['Disable automatic update checks. Updates are available if you check for them in Settings.', 'Check for updates only on startup.'],
      description: 'Configure whether BRcode looks for a new version. The list of versions is read from GitHub.',
    },
  },
});
registry.registerConfiguration({
  id: 'terminal',
  title: 'Terminal',
  properties: {
    // workbench/contrib/terminal/common/terminalConfiguration.ts
    'terminal.integrated.fontSize': {type: 'number', default: 14, minimum: 6, maximum: 100, description: 'Controls the font size in pixels of the terminal.'},
  },
});
const notifyWindow = (description: string, off: string, unfocused: string, always: string): IConfigurationPropertySchema => ({
  type: 'string', enum: ['off', 'windowNotFocused', 'always'], enumDescriptions: [off, unfocused, always],
  description, default: 'windowNotFocused',
});
registry.registerConfiguration({
  id: 'chat',
  title: 'Chat',
  properties: {
    // workbench/contrib/chat/browser/chat.shared.contribution.ts
    'chat.notifyWindowOnConfirmation': notifyWindow(
      'Controls whether a chat session should present the user with an OS notification when a confirmation or question needs attention. This includes a window badge as well as notification toast.',
      'Never show OS notifications for confirmations.',
      'Show OS notifications for confirmations when the window is not focused.',
      'Always show OS notifications for confirmations, even when the window is focused.',
    ),
    'chat.notifyWindowOnResponseReceived': notifyWindow(
      'Controls whether a chat session should present the user with an OS notification when a response is received. This includes a window badge as well as notification toast.',
      'Never show OS notifications for responses.',
      'Show OS notifications for responses when the window is not focused.',
      'Always show OS notifications for responses, even when the window is focused.',
    ),
    // platform/agentHost/common/agentHostSchema.ts (key: spec of the agent host, under the sessions section)
    'sessions.keepAwakeWhileWorking': {
      type: 'string', enum: ['never', 'always', 'whenPluggedIn'], default: 'whenPluggedIn',
      enumDescriptions: [
        'Allow idle sleep while a chat is working.',
        'Prevent idle sleep while a chat is working, even on battery power.',
        'Prevent idle sleep only while the host is plugged in. On Linux desktop, the power source is unavailable, so this option allows idle sleep.',
      ],
      description: 'Controls when this Agent Host prevents idle sleep while a chat is working. The display can turn off and explicit sleep is not inhibited.',
    },
  },
});
// Where BRcode's editor differs from desktop VS Code (src/core/configuration.ts DEFAULTS, src/ui/layout.ts WRAP_DEFAULT_ON).
registry.registerDefaultConfigurations([{overrides: {'editor.fontSize': 14, 'editor.wordWrap': 'on', 'editor.minimap.enabled': false}}]);

/**
 * The vendor `configuration` extension point validates the manifests and fills the vendor registry,
 * which feeds the defaults layer, so the ExtHost model and the scope checks share it.
 */
export function updateExtensionSettings({add, remove}: {add: Json[]; remove: Json[]}, log: (text: string) => void = () => {}): void {
  const key = (ext: Json) => ext.identifier.value.toLowerCase();
  remove.forEach(ext => users.delete(key(ext)));
  for (const ext of add.filter(e => e.contributes?.configuration)) {
    const description = {...ext, identifier: new ExtensionIdentifier(ext.identifier.value)} as unknown as IExtensionDescription;
    const collector = new ExtensionMessageCollector(msg => log(`${description.identifier.value}: ${msg.message}`), description, 'configuration');
    users.set(key(ext), {description, value: ext.contributes.configuration, collector});
  }
  ExtensionsRegistry.getExtensionPoints().find(point => point.name === 'configuration')!.acceptUsers([...users.values()]);
}

export class SettingsConfigurationService extends Disposable implements IConfigurationService {
  declare readonly _serviceBrand: undefined;

  private configuration: Configuration;
  private readonly defaults: DefaultConfiguration;
  private readonly user: UserSettings;
  private readonly workspace: UserSettings;
  private readonly changes = this._register(new Emitter<IConfigurationChangeEvent>());
  readonly onDidChangeConfiguration = this.changes.event;
  private readonly writes = new Queue<void>();
  private editing!: ConfigurationEditing;

  constructor(
    private readonly userResource: URI,
    private readonly workspaceResource: URI,
    files: IFileService,
    private readonly log: ILogService,
  ) {
    super();
    this.defaults = this._register(new DefaultConfiguration(log));
    this.user = this._register(new UserSettings(userResource, {}, extUriBiasedIgnorePathCase, files, log));
    this.workspace = this._register(new UserSettings(workspaceResource, {scopes: WORKSPACE_FILE_SCOPES}, extUriBiasedIgnorePathCase, files, log));
    this.configuration = this.build(this.defaults.configurationModel, ConfigurationModel.createEmptyModel(log), ConfigurationModel.createEmptyModel(log));
    this._register(this.defaults.onDidChangeConfiguration(({defaults, properties}) =>
      this.apply(() => this.configuration.compareAndUpdateDefaultConfiguration(defaults, properties), ConfigurationTarget.DEFAULT)));
    this._register(this.user.onDidChange(() => this.reloadConfiguration()));
    this._register(this.workspace.onDidChange(() => this.reloadConfiguration()));
  }

  private build(defaults: ConfigurationModel, user: ConfigurationModel, workspace: ConfigurationModel): Configuration {
    const empty = () => ConfigurationModel.createEmptyModel(this.log);
    return new Configuration(defaults, empty(), empty(), user, empty(), workspace, new ResourceMap<ConfigurationModel>(), empty(), new ResourceMap<ConfigurationModel>(), this.log);
  }

  async initialize(): Promise<void> {
    const [defaults, user, workspace] = await Promise.all([this.defaults.initialize(), this.user.loadConfiguration(), this.workspace.loadConfiguration()]);
    this.configuration = this.build(defaults, user, workspace);
  }

  getConfigurationData() {
    return this.configuration.toData();
  }

  getValue(arg1?: unknown, arg2?: unknown): any {
    const section = typeof arg1 === 'string' ? arg1 : undefined;
    const overrides = isConfigurationOverrides(arg1) ? arg1 : isConfigurationOverrides(arg2) ? arg2 : {};
    return this.configuration.getValue(section, overrides, undefined);
  }

  inspect<T>(key: string, overrides: IConfigurationOverrides = {}) {
    return this.configuration.inspect<T>(key, overrides, undefined);
  }

  keys() {
    return this.configuration.keys(undefined);
  }

  // Same queue as the writes, so a reload never reads a settings file in the middle of a write.
  reloadConfiguration(): Promise<void> {
    return this.writes.queue(() => this.reload());
  }

  private async reload(): Promise<void> {
    const [user, workspace] = await Promise.all([this.user.loadConfiguration(), this.workspace.loadConfiguration()]);
    this.apply(() => this.configuration.compareAndUpdateLocalUserConfiguration(user), ConfigurationTarget.USER);
    this.apply(() => this.configuration.compareAndUpdateWorkspaceConfiguration(workspace), ConfigurationTarget.WORKSPACE);
  }

  private apply(update: () => IConfigurationChange, source: ConfigurationTarget): void {
    const previous = this.configuration.toData();
    const event = new ConfigurationChangeEvent(update(), {data: previous}, this.configuration, undefined, this.log);
    event.source = source;
    this.changes.fire(event);
  }

  setEditing(editing: ConfigurationEditing): void {
    this.editing = editing;
  }

  isSettingAppliedForAllProfiles(): boolean {
    return false;
  }

  updateValue(key: string, value: unknown, arg3?: IConfigurationOverrides | ConfigurationTarget, arg4?: ConfigurationTarget): Promise<void> {
    const overrides = typeof arg3 === 'object' ? arg3 : {};
    const target = (typeof arg3 === 'number' ? arg3 : arg4) ?? ConfigurationTarget.USER_LOCAL;
    return this.writes.queue(async () => {
      await this.editing.writeConfiguration(toEditableTarget(target), {key, value}, {scopes: overrides, donotNotifyError: true});
      await this.reload();
    });
  }
}

function toEditableTarget(target: ConfigurationTarget): EditableConfigurationTarget {
  switch (target) {
    case ConfigurationTarget.APPLICATION:
    case ConfigurationTarget.USER:
    case ConfigurationTarget.USER_LOCAL:
      return EditableConfigurationTarget.USER_LOCAL;
    case ConfigurationTarget.WORKSPACE:
      return EditableConfigurationTarget.WORKSPACE;
    default:
      throw new Error(`Unable to write to target ${target}.`);
  }
}
