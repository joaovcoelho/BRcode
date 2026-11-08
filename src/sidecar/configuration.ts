/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// IConfigurationService for the vendor MainThreadConfiguration: defaults from the extension
// manifests (through the vendor registry), user settings in <stateDir>/User/settings.json and
// workspace settings in <root>/.vscode/settings.json. The write rules mirror the vendor
// workbench ConfigurationEditing, which cannot load here (it needs editor services).

import {Queue} from '../../vendor/vscode/src/vs/base/common/async.js';
import {VSBuffer} from '../../vendor/vscode/src/vs/base/common/buffer.js';
import {Emitter} from '../../vendor/vscode/src/vs/base/common/event.js';
import {ParseError, parse} from '../../vendor/vscode/src/vs/base/common/json.js';
import {applyEdits, setProperty} from '../../vendor/vscode/src/vs/base/common/jsonEdit.js';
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
import {
  ConfigurationScope,
  Extensions,
  IConfigurationNode,
  IConfigurationPropertySchema,
  IConfigurationRegistry,
  keyFromOverrideIdentifiers,
  OVERRIDE_PROPERTY_REGEX,
} from '../../vendor/vscode/src/vs/platform/configuration/common/configurationRegistry.js';
import {DefaultConfiguration} from '../../vendor/vscode/src/vs/platform/configuration/common/configurations.js';
import {FileOperationError, FileOperationResult, IFileService} from '../../vendor/vscode/src/vs/platform/files/common/files.js';
import {ILogService} from '../../vendor/vscode/src/vs/platform/log/common/log.js';
import {Registry} from '../../vendor/vscode/src/vs/platform/registry/common/platform.js';

type Json = Record<string, any>;

const registry = () => Registry.as<IConfigurationRegistry>(Extensions.Configuration);

const SCOPES: Record<string, ConfigurationScope> = {
  application: ConfigurationScope.APPLICATION,
  machine: ConfigurationScope.MACHINE,
  window: ConfigurationScope.WINDOW,
  resource: ConfigurationScope.RESOURCE,
  'language-overridable': ConfigurationScope.LANGUAGE_OVERRIDABLE,
  'machine-overridable': ConfigurationScope.MACHINE_OVERRIDABLE,
};

// Workspace settings files hold only these scopes (vendor WORKSPACE_SCOPES).
const WORKSPACE_FILE_SCOPES = [ConfigurationScope.WINDOW, ConfigurationScope.RESOURCE, ConfigurationScope.LANGUAGE_OVERRIDABLE, ConfigurationScope.MACHINE_OVERRIDABLE];

function nodesOf(runnable: Json[]): IConfigurationNode[] {
  const nodes: IConfigurationNode[] = [];
  for (const ext of runnable) {
    const raw = ext.contributes?.configuration;
    for (const section of Array.isArray(raw) ? raw : raw ? [raw] : []) {
      const properties: Record<string, IConfigurationPropertySchema> = {};
      for (const [key, schema] of Object.entries<Json>(section?.properties ?? {})) {
        if (schema && typeof schema === 'object') {
          properties[key] = {...schema, scope: SCOPES[schema.scope]};
        }
      }
      nodes.push({id: ext.identifier.value, title: section?.title, properties});
    }
  }
  return nodes;
}

/** The vendor registry feeds the defaults layer, so the ExtHost model and the scope checks share it. */
export function updateExtensionSettings({add, remove}: {add: Json[]; remove: Json[]}): void {
  registry().updateConfigurations({add: nodesOf(add), remove: nodesOf(remove)});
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

  constructor(
    private readonly userResource: URI,
    private readonly workspaceResource: URI,
    private readonly files: IFileService,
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

  async reloadConfiguration(): Promise<void> {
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

  updateValue(key: string, value: unknown, arg3?: IConfigurationOverrides | ConfigurationTarget, arg4?: ConfigurationTarget): Promise<void> {
    const overrides = typeof arg3 === 'object' ? arg3 : {};
    const target = (typeof arg3 === 'number' ? arg3 : arg4) ?? ConfigurationTarget.USER_LOCAL;
    return this.writes.queue(() => this.write(key, value, overrides, target));
  }

  private async write(key: string, value: unknown, overrides: IConfigurationOverrides, target: ConfigurationTarget): Promise<void> {
    const toWorkspace = target === ConfigurationTarget.WORKSPACE;
    if (!toWorkspace && target !== ConfigurationTarget.USER && target !== ConfigurationTarget.USER_LOCAL) {
      throw new Error(`Unable to write ${key} to target ${target}.`);
    }
    const isOverrideKey = OVERRIDE_PROPERTY_REGEX.test(key);
    const properties = registry().getConfigurationProperties();
    if (value !== undefined && !isOverrideKey && !properties[key]) {
      throw new Error(`Unable to write to settings because ${key} is not a registered configuration.`);
    }
    const scope = properties[key]?.scope;
    if (toWorkspace && !isOverrideKey && (scope === ConfigurationScope.APPLICATION || scope === ConfigurationScope.APPLICATION_MACHINE || scope === ConfigurationScope.MACHINE)) {
      throw new Error(`Unable to write ${key} to Workspace Settings. This setting can be written only into User settings.`);
    }
    const path = overrides.overrideIdentifier ? [keyFromOverrideIdentifiers([overrides.overrideIdentifier]), key] : [key];
    await this.writeFile(toWorkspace ? this.workspaceResource : this.userResource, path, value);
    await this.reloadConfiguration();
  }

  private async writeFile(resource: URI, path: string[], value: unknown): Promise<void> {
    let content = '{}';
    try {
      content = (await this.files.readFile(resource)).value.toString();
    } catch (error) {
      if ((error as FileOperationError).fileOperationResult !== FileOperationResult.FILE_NOT_FOUND) {
        throw error;
      }
    }
    const errors: ParseError[] = [];
    parse(content, errors, {allowTrailingComma: true, allowEmptyContent: true});
    if (errors.length) {
      throw new Error('Unable to write into the settings file. Please open the file to correct errors/warnings in the file and try again.');
    }
    const edits = setProperty(content, path, value, {tabSize: 4, insertSpaces: true, eol: '\n'});
    await this.files.writeFile(resource, VSBuffer.fromString(applyEdits(content, edits)));
  }
}
