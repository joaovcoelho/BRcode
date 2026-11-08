/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// Thin adapters for the services the vendor ConfigurationEditing injects. Each one implements only
// what ConfigurationEditing calls; the vendor TextModel holds the file content.

import {VSBuffer} from '../../vendor/vscode/src/vs/base/common/buffer.js';
import {URI} from '../../vendor/vscode/src/vs/base/common/uri.js';
import {ResourceMap} from '../../vendor/vscode/src/vs/base/common/map.js';
import {extUriBiasedIgnorePathCase} from '../../vendor/vscode/src/vs/base/common/resources.js';
import {TextModel} from '../../vendor/vscode/src/vs/editor/common/model/textModel.js';
import {PLAINTEXT_LANGUAGE_ID} from '../../vendor/vscode/src/vs/editor/common/languages/modesRegistry.js';
import {IFileService} from '../../vendor/vscode/src/vs/platform/files/common/files.js';
import {Workspace, toWorkspaceFolder} from '../../vendor/vscode/src/vs/platform/workspace/common/workspace.js';

/** ITextModelService + ITextFileService over the shared FileService: resolve = a TextModel over the file, save = write its text back. */
export class SettingsTextFiles {
  declare readonly _serviceBrand: undefined;

  private readonly models = new ResourceMap<TextModel>();

  constructor(
    private readonly files: IFileService,
    private readonly createModel: (content: string, resource: URI) => TextModel,
  ) {}

  async createModelReference(resource: URI) {
    const model = this.createModel((await this.files.readFile(resource)).value.toString(), resource);
    this.models.set(resource, model);
    return {
      object: {textEditorModel: model},
      dispose: () => {
        this.models.delete(resource);
        model.dispose();
      },
    };
  }

  async write(resource: URI, content: string): Promise<void> {
    await this.files.writeFile(resource, VSBuffer.fromString(content));
  }

  async save(resource: URI): Promise<void> {
    await this.write(resource, this.models.get(resource)!.getValue());
  }

  isDirty(): boolean {
    return false;
  }
}

export function createSettingsModel(instantiate: <T>(ctor: new (...args: any[]) => T, ...args: unknown[]) => T) {
  return (content: string, resource: URI) =>
    instantiate(TextModel, content, PLAINTEXT_LANGUAGE_ID, TextModel.DEFAULT_CREATION_OPTIONS, resource);
}

/** The sidecar has one open folder. */
export const singleFolderWorkspace = (root: URI) =>
  new Workspace('sidecar', [toWorkspaceFolder(root)], false, null, uri => extUriBiasedIgnorePathCase.ignorePathCasing(uri));
