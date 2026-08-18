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

type VendorCollection = {
  set(id: ServiceIdentifier<unknown>, instance: unknown): unknown;
  get(id: ServiceIdentifier<unknown>): unknown;
};

type VendorIS = {
  invokeFunction<R>(fn: (accessor: {get<T>(id: ServiceIdentifier<T>): T}) => R): R;
  dispose(): void;
};

export class InstantiationService {
  readonly source = 'vs/platform/instantiation' as const;

  constructor(
    private readonly collection: VendorCollection,
    private readonly inner: VendorIS,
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

let services: InstantiationService | null = null;

function loadVendor(): {
  InstantiationService: new (services: object, strict?: boolean) => VendorIS;
  ServiceCollection: new () => VendorCollection;
} {
  // ponytail: tsc excludes vendor/; Metro/Jest follow require() + .js→.ts
  const instantiationService =
    require('../../vendor/vscode/src/vs/platform/instantiation/common/instantiationService');
  const serviceCollection =
    require('../../vendor/vscode/src/vs/platform/instantiation/common/serviceCollection');
  return {
    InstantiationService: instantiationService.InstantiationService,
    ServiceCollection: serviceCollection.ServiceCollection,
  };
}

export function bootServices(): InstantiationService {
  const vendor = loadVendor();
  const collection = new vendor.ServiceCollection();
  const inner = new vendor.InstantiationService(collection, true);
  const locator = new InstantiationService(collection, inner);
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
