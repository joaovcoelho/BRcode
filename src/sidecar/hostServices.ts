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
import {Emitter} from '../../vendor/vscode/src/vs/base/common/event.js';
import Severity from '../../vendor/vscode/src/vs/base/common/severity.js';
import type {IAction} from '../../vendor/vscode/src/vs/base/common/actions.js';
import type {IPrompt} from '../../vendor/vscode/src/vs/platform/dialogs/common/dialogs.js';
import type {MainThreadMessageServiceShape} from '../../vendor/vscode/src/vs/workbench/api/common/extHost.protocol.js';
import type {INotification} from '../../vendor/vscode/src/vs/platform/notification/common/notification.js';
import type {IProgress, IProgressOptions, IProgressStep} from '../../vendor/vscode/src/vs/platform/progress/common/progress.js';

/** ITextModelService + ITextFileService over the shared FileService: resolve = a TextModel over the file, save = write its text back. */
export class SettingsTextFiles {
  declare readonly _serviceBrand: undefined;

  private readonly models = new ResourceMap<{model: TextModel; refs: number}>();

  constructor(
    private readonly files: IFileService,
    private readonly createModel: (content: string, resource: URI) => TextModel,
  ) {}

  /** One model per resource: a second reference shares it, the last dispose frees it. */
  async createModelReference(resource: URI) {
    const content = (await this.files.readFile(resource)).value.toString();
    let entry = this.models.get(resource);
    if (!entry) {
      entry = {model: this.createModel(content, resource), refs: 0};
      this.models.set(resource, entry);
    }
    entry.refs++;
    const held = entry;
    let released = false;
    return {
      object: {textEditorModel: held.model},
      dispose: () => {
        if (released) {
          return;
        }
        released = true;
        if (--held.refs === 0) {
          this.models.delete(resource);
          held.model.dispose();
        }
      },
    };
  }

  async write(resource: URI, content: string): Promise<void> {
    await this.files.writeFile(resource, VSBuffer.fromString(content));
  }

  async save(resource: URI): Promise<void> {
    const entry = this.models.get(resource);
    if (entry) {
      await this.write(resource, entry.model.getValue());
    }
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

// Thin vendor service adapters that show UI in the app: the vendor MainThreadMessageService and
// MainThreadProgress call these, and each one sends the app the same hostRequest as before
// (`showMessage`, `progress`). Message text is never logged: it can hold user data.

type Ask = (name: string, args: unknown, timeoutMs: number) => Promise<unknown>;
type Choice = {title: string; handle: number};

const WAIT = 10 * 60_000;
const PROGRESS = 10_000;

function showMessage(ask: Ask, severity: number, message: string, detail: string | undefined, source: {id?: string; label?: string}, items: Choice[]): Promise<number | undefined> {
  const answer = ask('showMessage', {severity, message, detail, extensionId: source.id, extensionName: source.label, items}, WAIT);
  if (items.length === 0) {
    answer.catch(() => {});
    return Promise.resolve(undefined);
  }
  return answer.then(h => (typeof h === 'number' ? h : undefined), () => undefined);
}

const handleOf = (action: IAction) => Number(action.id.slice(action.id.lastIndexOf('_') + 1));

/** Only what MainThreadMessageService calls: notify with extension actions, removeFilter. */
export class NotificationAdapter {
  declare readonly _serviceBrand: undefined;

  constructor(private readonly ask: Ask) {}

  notify(notification: INotification) {
    const closed = new Emitter<void>();
    const primary = notification.actions?.primary ?? [];
    const source = typeof notification.source === 'object' ? notification.source : {};
    const items = primary.map(a => ({title: a.label, handle: handleOf(a)}));
    showMessage(this.ask, notification.severity, String(notification.message), undefined, source, items).then(async handle => {
      await primary.find(a => handleOf(a) === handle)?.run();
      closed.fire();
    });
    return {onDidClose: closed.event};
  }

  removeFilter(): void {}
}

/** Only what MainThreadMessageService calls: a modal prompt. The vendor class does not pass the source: see ModalSourceMessages. */
export class DialogAdapter {
  declare readonly _serviceBrand: undefined;
  private source: {id?: string; label?: string} = {};

  constructor(private readonly ask: Ask) {}

  /** `prompt` reads the source before its first await, so a synchronous `run` that calls it cannot mix up two overlapping modals. */
  withSource<T>(source: {id?: string; label?: string}, run: () => T): T {
    this.source = source;
    try {
      return run();
    } finally {
      this.source = {};
    }
  }

  async prompt<T>(prompt: IPrompt<T>): Promise<{result?: T}> {
    const source = this.source;
    const buttons = prompt.buttons ?? [];
    const items = buttons.map(b => ({title: b.label, handle: b.run({checkboxChecked: false}) as unknown as number}));
    const handle = await showMessage(this.ask, prompt.type as number, prompt.message, typeof prompt.detail === 'object' ? prompt.detail.value : prompt.detail, source, items);
    const chosen = buttons.find((_, i) => items[i].handle === handle);
    return {result: await (chosen ?? prompt.cancelButton as {run: (r: unknown) => T} | undefined)?.run({checkboxChecked: false})};
  }
}

/** The vendor MainThreadMessageService calls the dialog for a modal message with no sender: hand it the extension from `options.source`. */
export class ModalSourceMessages implements MainThreadMessageServiceShape {
  constructor(private readonly inner: MainThreadMessageServiceShape, private readonly dialog: DialogAdapter) {}

  $showMessage(...args: Parameters<MainThreadMessageServiceShape['$showMessage']>) {
    const source = args[2].source;
    return this.dialog.withSource({id: source?.identifier.value, label: source?.label}, () => this.inner.$showMessage(...args));
  }

  dispose() {
    this.inner.dispose();
  }
}

/** Every location shows as one app progress entry. shortcut: cancel is not offered, wire onDidCancel when an extension needs it. */
export class ProgressAdapter {
  declare readonly _serviceBrand: undefined;
  private next = 0;

  constructor(private readonly ask: Ask) {}

  async withProgress<R>(options: IProgressOptions, task: (progress: IProgress<IProgressStep>) => Promise<R>): Promise<R> {
    const handle = ++this.next;
    const send = (args: object) => this.ask('progress', {handle, ...args}, PROGRESS).catch(() => {});
    const source = typeof options.source === 'object' ? options.source.label : options.source;
    send({title: options.title, extensionName: source});
    try {
      return await task({report: step => send({message: step.message})});
    } finally {
      send({done: true});
    }
  }
}

// IQuickInputService for the vendor MainThreadQuickOpen. Every quick pick and input box (stateful
// or from showQuickPick / showInputBox) is one RemoteQuickInput: the whole state goes to the app
// in one hostRequest per change, and the app answers with `quickInputEvent` calls. Typed text,
// passwords and item labels are never logged.

const BACK_BUTTON = {iconClass: 'codicon-arrow-left', tooltip: 'Back', handle: -1}; // as vendor browser/quickInput.ts, which needs the DOM
const SHOW_TIMEOUT = 10_000;
const PICK_WAIT = 10 * 60_000;
const FAILURE_MAX = 200;
const SYNCED = ['title', 'step', 'totalSteps', 'buttons', 'items', 'canSelectMany', 'value', 'placeholder', 'password', 'validationMessage', 'severity', 'busy', 'enabled', 'selectedItems', 'prompt', 'description'];

type Caller = (title: unknown) => {title?: string; extensionId?: string; extensionName?: string};
type Validation = string | {content: string; severity: number} | null | undefined;
type PickEvent = {event: string; value?: unknown; handles?: unknown; handle?: unknown};

const wireItem = (i: any) =>
  i.type === 'separator'
    ? {separator: true, label: i.label}
    : {handle: i.handle, label: i.label, description: i.description, detail: i.detail, picked: i.picked, alwaysShow: i.alwaysShow};

class RemoteQuickInput {
  [key: string]: any;
  // Seeded from the clock: ids stay unique across sidecar restarts, so the app never sees an old id again.
  private static next = Date.now();
  id = ++RemoteQuickInput.next;
  private readonly values: Record<string, unknown> = {items: [], buttons: [], selectedItems: [], value: '', enabled: true};
  private readonly emitters = {
    onDidAccept: new Emitter<void>(),
    onDidChangeValue: new Emitter<string>(),
    onDidTriggerButton: new Emitter<unknown>(),
    onDidChangeSelection: new Emitter<unknown[]>(),
    onDidChangeActive: new Emitter<unknown[]>(),
    onDidTriggerItemButton: new Emitter<unknown>(),
    onDidHide: new Emitter<void>(),
    onDidDispose: new Emitter<void>(), // ours, not vendor: lets pick() and input() settle when closed before they were shown
  };
  private visible = false;
  private queued = false;
  private disposed = false;
  private closedOnce = false;
  // The value goes to the app only after the extension set it; the app owns what the user types (an echo would overwrite newer keystrokes).
  private valueChanged = false;

  constructor(
    private readonly kind: 'quickPick' | 'inputBox',
    private readonly ask: Ask,
    private readonly caller: Caller,
    private readonly log: (text: string) => void,
    private readonly forget: (input: RemoteQuickInput) => void,
  ) {
    Object.entries(this.emitters).forEach(([name, emitter]) => (this[name] = emitter.event));
    for (const key of SYNCED) {
      Object.defineProperty(this, key, {enumerable: true, get: () => this.values[key], set: v => { this.values[key] = v; this.valueChanged ||= key === 'value'; this.schedule(); }});
    }
  }

  show(): void {
    if (this.disposed) {
      return;
    }
    if (this.closedOnce) {
      this.id = ++RemoteQuickInput.next; // a card the app closed is gone for good: a new show is a new card
      this.closedOnce = false;
    }
    this.visible = true;
    this.schedule();
  }

  hide(): void {
    this.close(true);
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.close(true);
    this.disposed = true;
    this.emitters.onDidDispose.fire();
    this.forget(this);
  }

  /** The app answered: set the state it changed without echoing it back, then fire the vendor event. */
  receive({event, value, handles, handle}: PickEvent): void {
    if (this.values.enabled === false && event !== 'hide') {
      return;
    }
    if (event === 'value' && typeof value === 'string') {
      this.values.value = value;
      this.emitters.onDidChangeValue.fire(value);
    } else if (event === 'selection' && Array.isArray(handles)) {
      const items = (this.values.items as any[]).filter(i => i.type !== 'separator' && handles.includes(i.handle));
      this.values.selectedItems = items;
      this.emitters.onDidChangeSelection.fire(items);
      if (this.values.canSelectMany !== true) {
        this.values.activeItems = items; // extensions read activeItems[0] in onDidAccept
        this.emitters.onDidChangeActive.fire(items);
      }
    } else if (event === 'accept') {
      this.emitters.onDidAccept.fire();
    } else if (event === 'button') {
      const button = (this.values.buttons as any[]).find(b => b.handle === handle);
      if (button) {
        this.emitters.onDidTriggerButton.fire(button);
      }
    } else if (event === 'hide') {
      this.close(false);
    }
  }

  private close(tellApp: boolean): void {
    if (!this.visible) {
      return;
    }
    this.visible = false;
    this.closedOnce = true;
    this.emitters.onDidHide.fire();
    if (tellApp) {
      this.send({id: this.id, closed: true});
    }
  }

  private schedule(): void {
    if (!this.visible || this.queued || this.disposed) {
      return;
    }
    this.queued = true;
    queueMicrotask(() => {
      this.queued = false;
      if (this.visible && !this.disposed) {
        this.send(this.state());
      }
    });
  }

  private state() {
    const v = this.values as Record<string, any>;
    return {
      id: this.id,
      ...this.caller(v.title),
      step: v.step,
      totalSteps: v.totalSteps,
      buttons: v.buttons.map((b: any) => ({handle: b.handle, tooltip: b.tooltip})),
      items: v.items.map(wireItem),
      selected: v.selectedItems.map((i: any) => i.handle),
      canPickMany: v.canSelectMany === true,
      value: this.takeValue(v.password === true),
      placeHolder: v.placeholder,
      prompt: v.prompt,
      password: v.password === true,
      validationMessage: v.validationMessage,
      severity: v.severity,
      busy: v.busy === true,
      enabled: v.enabled !== false,
    };
  }

  /** A typed password never travels back. */
  private takeValue(password: boolean): unknown {
    const send = this.valueChanged && !password;
    this.valueChanged = false;
    return send ? this.values.value : undefined;
  }

  private send(args: object): void {
    this.ask(this.kind, args, SHOW_TIMEOUT).catch(err => {
      this.log(`quick input failed: ${err instanceof Error ? err.message : String(err)}`);
      this.close(false);
    });
  }
}

/**
 * Only what MainThreadQuickOpen calls: backButton, pick, input, createQuickPick, createInputBox.
 * shortcut: only the Back title button is shown; item buttons and focus events (onDidFocus) are not sent, add them when an extension needs them.
 */
export class QuickInputAdapter {
  declare readonly _serviceBrand: undefined;
  readonly backButton = BACK_BUTTON;
  private readonly live = new Set<RemoteQuickInput>();

  constructor(
    private readonly ask: Ask,
    private readonly caller: Caller,
    private readonly log: (text: string) => void,
  ) {}

  createQuickPick() {
    return this.make('quickPick');
  }

  createInputBox() {
    return this.make('inputBox');
  }

  /** The app sent an event for card `id`; unknown ids are ignored. */
  dispatch(id: number, event: PickEvent): void {
    [...this.live].find(i => i.id === id)?.receive(event);
  }

  /** Host restart or exit: every prompt closes and its extension call resolves undefined. */
  closeAll(): void {
    [...this.live].forEach(i => i.dispose());
  }

  async pick(contents: Promise<any[]> | any[], options: any = {}, token?: {onCancellationRequested: (f: () => void) => unknown}) {
    const input = this.createQuickPick();
    input.title = options.title;
    input.placeholder = options.placeHolder;
    input.canSelectMany = options.canPickMany === true;
    return this.settle(input, token, done => {
      input.onDidAccept(() => done(input.canSelectMany ? [...input.selectedItems] : input.selectedItems[0]));
      Promise.resolve(contents).then(items => {
        input.items = items;
        input.selectedItems = items.filter(i => i.picked);
        input.show();
      }, () => done(undefined));
    });
  }

  async input(options: any = {}, token?: {onCancellationRequested: (f: () => void) => unknown}) {
    const input = this.createInputBox();
    Object.assign(input, {title: options.title, prompt: options.prompt, placeholder: options.placeHolder, value: options.value ?? '', password: options.password === true});
    const check = async (): Promise<boolean> => {
      const typed = input.value;
      let failure: string | undefined;
      // A failing validateInput must not take the sidecar down. The check failed, so the input is not proven invalid: accept stays possible.
      const result: Validation = await Promise.resolve()
        .then(() => options.validateInput?.(typed))
        .catch(err => {
          failure = err instanceof Error ? err.message : 'error';
        });
      if (input.value !== typed) {
        return false; // the user typed on: this answer is stale
      }
      if (failure !== undefined) {
        const message = failure.slice(0, FAILURE_MAX);
        // A deprecation notice is the extension's problem, not the user's.
        const shown = /deprecat/i.test(message) ? undefined : `${this.caller(input.title).extensionName ?? 'An extension'}: input check failed: ${typed ? message.split(typed).join('...') : message}`;
        if (shown) {
          this.log(shown);
        }
        input.validationMessage = shown;
        input.severity = shown ? Severity.Error : undefined;
        return true;
      }
      input.validationMessage = typeof result === 'string' ? result : result?.content;
      input.severity = typeof result === 'string' ? Severity.Error : result?.severity;
      return !input.validationMessage || input.severity !== Severity.Error;
    };
    return this.settle(input, token, done => {
      input.onDidChangeValue(() => void check());
      input.onDidAccept(async () => {
        if (await check()) {
          done(input.value);
        }
      });
      input.show();
    });
  }

  private settle<T>(input: RemoteQuickInput, token: {onCancellationRequested: (f: () => void) => unknown} | undefined, wire: (done: (v: T | undefined) => void) => void): Promise<T | undefined> {
    return new Promise(resolve => {
      const done = (value: T | undefined) => {
        clearTimeout(timer);
        resolve(value);
        input.dispose();
      };
      const timer = setTimeout(() => done(undefined), PICK_WAIT);
      timer.unref();
      input.onDidHide(() => done(undefined));
      input.onDidDispose(() => done(undefined));
      token?.onCancellationRequested(() => done(undefined));
      wire(done);
    });
  }

  private make(kind: 'quickPick' | 'inputBox') {
    const input = new RemoteQuickInput(kind, this.ask, this.caller, this.log, i => this.live.delete(i));
    this.live.add(input);
    return input;
  }
}
