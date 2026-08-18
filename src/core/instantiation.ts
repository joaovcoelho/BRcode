/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// ponytail: Metro blocks vendor; upgrade is allowlist + real InstantiationService later

export type ServiceIdentifier<T> = {
  (...args: unknown[]): void;
  readonly type: T;
  toString(): string;
};

export function createDecorator<T>(serviceId: string): ServiceIdentifier<T> {
  const id = function () {
    throw new Error(`@${serviceId} is a service id, not a constructor`);
  } as unknown as ServiceIdentifier<T>;
  id.toString = () => serviceId;
  return id;
}

export class ServiceCollection {
  private readonly entries = new Map<string, unknown>();

  set<T>(id: ServiceIdentifier<T>, instance: T): void {
    this.entries.set(String(id), instance);
  }

  get<T>(id: ServiceIdentifier<T>): T | undefined {
    return this.entries.get(String(id)) as T | undefined;
  }

  has(id: ServiceIdentifier<unknown>): boolean {
    return this.entries.has(String(id));
  }
}

export class InstantiationService {
  constructor(private readonly collection: ServiceCollection) {}

  get<T>(id: ServiceIdentifier<T>): T {
    const instance = this.collection.get(id);
    if (instance === undefined) {
      throw new Error(`Unknown service ${String(id)}`);
    }
    return instance;
  }

  register<T>(id: ServiceIdentifier<T>, instance: T): void {
    this.collection.set(id, instance);
  }
}

export interface ILogService {
  trace(message: string, ...args: unknown[]): void;
  debug(message: string, ...args: unknown[]): void;
  info(message: string, ...args: unknown[]): void;
  warn(message: string, ...args: unknown[]): void;
  error(message: string | Error, ...args: unknown[]): void;
}

export const ILogService = createDecorator<ILogService>('logService');

export interface ICommandService {
  executeCommand<R = unknown>(commandId: string, ...args: unknown[]): Promise<R | undefined>;
}

export const ICommandService = createDecorator<ICommandService>('commandService');

class NullLogService implements ILogService {
  trace(): void {}
  debug(): void {}
  info(): void {}
  warn(): void {}
  error(): void {}
}

class EmptyCommandService implements ICommandService {
  executeCommand(): Promise<undefined> {
    return Promise.resolve(undefined);
  }
}

let services: InstantiationService | null = null;

export function bootServices(): InstantiationService {
  const collection = new ServiceCollection();
  const locator = new InstantiationService(collection);
  locator.register(ILogService, new NullLogService());
  locator.register(ICommandService, new EmptyCommandService());
  services = locator;
  return locator;
}

export function disposeServices(): void {
  services = null;
}

export function getServices(): InstantiationService {
  if (!services) {
    throw new Error('host not ready');
  }
  return services;
}
