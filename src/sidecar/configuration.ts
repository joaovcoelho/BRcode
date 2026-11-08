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
import {ConfigurationScope} from '../../vendor/vscode/src/vs/platform/configuration/common/configurationRegistry.js';
import {DefaultConfiguration} from '../../vendor/vscode/src/vs/platform/configuration/common/configurations.js';
import {IFileService} from '../../vendor/vscode/src/vs/platform/files/common/files.js';
import {ILogService} from '../../vendor/vscode/src/vs/platform/log/common/log.js';
import {ConfigurationEditing, EditableConfigurationTarget} from '../../vendor/vscode/src/vs/workbench/services/configuration/common/configurationEditing.js';
import {ExtensionIdentifier, type IExtensionDescription} from '../../vendor/vscode/src/vs/platform/extensions/common/extensions.js';
import '../../vendor/vscode/src/vs/workbench/api/common/configurationExtensionPoint.js'; // registers the `configuration` extension point
import {ExtensionMessageCollector, ExtensionsRegistry, type IExtensionPointUser} from '../../vendor/vscode/src/vs/workbench/services/extensions/common/extensionsRegistry.js';

type Json = Record<string, any>;

// Workspace settings files hold only these scopes (vendor WORKSPACE_SCOPES).
const WORKSPACE_FILE_SCOPES = [ConfigurationScope.WINDOW, ConfigurationScope.RESOURCE, ConfigurationScope.LANGUAGE_OVERRIDABLE, ConfigurationScope.MACHINE_OVERRIDABLE];

const users = new Map<string, IExtensionPointUser<unknown>>();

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
