/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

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

type ServiceCollection = {
  set(id: ServiceIdentifier<unknown>, instance: unknown): unknown;
  get(id: ServiceIdentifier<unknown>): unknown;
};

type LocatorInner = {
  invokeFunction<R>(fn: (accessor: {get<T>(id: ServiceIdentifier<T>): T}) => R): R;
  dispose(): void;
};

export class InstantiationService {
  readonly source = 'vs/platform/instantiation' as const;

  constructor(
    private readonly collection: ServiceCollection,
    private readonly inner: LocatorInner,
  ) {}

  get<T>(id: ServiceIdentifier<T>): T {
    const instance = this.inner.invokeFunction(accessor => accessor.get(id));
    if (instance === undefined || instance === null) {
      throw new Error(`Unknown service ${String(id)}`);
    }
    return instance;
  }

  register<T>(id: ServiceIdentifier<T>, instance: T): void {
    this.collection.set(id, instance);
  }

  dispose(): void {
    this.inner.dispose();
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

export interface ITelemetryService {
  readonly telemetryLevel: 'NONE';
}

export const ITelemetryService = createDecorator<ITelemetryService>('telemetryService');

export class NullTelemetryService implements ITelemetryService {
  readonly telemetryLevel = 'NONE' as const;
}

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

// ponytail: Map locator. Metro cannot transform vendor InstantiationService (`declare` fields + vs/base graph). Re-wrap vendor when a Node/EH path owns it.
class ServiceMap implements ServiceCollection, LocatorInner {
  private readonly bag = new Map<ServiceIdentifier<unknown>, unknown>();

  set(id: ServiceIdentifier<unknown>, instance: unknown): this {
    this.bag.set(id, instance);
    return this;
  }

  get(id: ServiceIdentifier<unknown>): unknown {
    return this.bag.get(id);
  }

  invokeFunction<R>(fn: (accessor: {get<T>(id: ServiceIdentifier<T>): T}) => R): R {
    return fn({
      get: <T>(id: ServiceIdentifier<T>) => this.get(id) as T,
    });
  }

  dispose(): void {
    this.bag.clear();
  }
}

let services: InstantiationService | null = null;

export function bootServices(): InstantiationService {
  const bag = new ServiceMap();
  const locator = new InstantiationService(bag, bag);
  locator.register(ILogService, new NullLogService());
  locator.register(ICommandService, new EmptyCommandService());
  locator.register(ITelemetryService, new NullTelemetryService());
  services = locator;
  return locator;
}

export function disposeServices(): void {
  services?.dispose();
  services = null;
}

export function getServices(): InstantiationService {
  if (!services) {
    throw new Error('host not ready');
  }
  return services;
}
