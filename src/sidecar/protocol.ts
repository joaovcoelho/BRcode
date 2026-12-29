/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import type {MainContext} from '../../vendor/vscode/src/vs/workbench/api/common/extHost.protocol.js';
import type {ProxyIdentifier} from '../../vendor/vscode/src/vs/workbench/services/extensions/common/proxyIdentifier.js';

type ShapeOf<Id> = Id extends ProxyIdentifier<infer Shape> ? Shape : never;

/** A handler may answer without a promise: the RPC layer awaits it. */
type Handler<Method> = Method extends (...args: infer Args) => infer Result
  ? (...args: Args) => [Result] extends [void] ? unknown : Awaited<Result> | Promise<Awaited<Result>>
  : never;

// VS Code registers this service under an older name.
type Sid<Name extends string> = Name extends 'MainThreadLanguageModelTools' ? 'MainThreadChatSkills' : Name;

type HandlersOf<Name extends string, Shape> = {
  [Method in keyof Shape & string as `${Name}.${Method}`]?: Handler<Shape[Method]>;
};

type Intersect<Union> = (Union extends unknown ? (x: Union) => void : never) extends (x: infer All) => void ? All : never;

/** `MainThreadX.$method` handlers with the signatures of the pinned VS Code, so an upgrade that changes one fails the typecheck. */
export type MainThreadHandlers = Intersect<
  {[Name in keyof typeof MainContext & string]: HandlersOf<Sid<Name>, ShapeOf<(typeof MainContext)[Name]>>}[keyof typeof MainContext & string]
>;
