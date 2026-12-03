import type {IAction} from '@action/types.ts';
import {vi} from 'vitest';
import type {IEngineServices} from '@/engine-services.ts';

export interface IMockServicesOptions {
  /** What `getAction` returns, by name; other names throw `Unknown action` */
  actions?: Record<string, IAction>;
  /**
   * What `getImport` returns, by name; other names throw. `createInstance`
   * constructs these with `new` (no arguments).
   */
  imports?: Record<string, unknown>;
  /** What `getEngineRoot` returns; without it, `getEngineRoot` throws */
  engineRoot?: JQuery<HTMLElement>;
}

export type TMockServices = {
  [K in keyof IEngineServices]: IEngineServices[K] &
    ReturnType<typeof vi.fn<(...args: any[]) => any>>;
};

/**
 * Creates engine services for specs. Every method is a `vi.fn`, answering
 * from `options` and throwing for anything it was not given, like the real
 * services do for unknown names.
 *
 * @param options - The actions, imports and engine root to answer with
 * @returns Mock services
 */
export function createMockServices(
  options: IMockServicesOptions = {}
): TMockServices & IEngineServices {
  const {actions = {}, imports = {}, engineRoot} = options;

  const getImport = vi.fn((systemName: string): unknown => {
    if (Object.hasOwn(imports, systemName)) {
      return imports[systemName];
    }
    throw new Error(
      `Failed to import '${systemName}': module does not export '${systemName}'`
    );
  });

  return {
    getAction: vi.fn((systemName: string): IAction => {
      if (Object.hasOwn(actions, systemName)) {
        return actions[systemName];
      }
      throw new Error(`Unknown action '${systemName}'.`);
    }),
    getImport,
    createInstance: vi.fn((systemName: string) => {
      const ctor = getImport(systemName) as new () => unknown;
      return new ctor();
    }),
    getEngineRoot: vi.fn((): JQuery<HTMLElement> => {
      if (!engineRoot) {
        throw new Error('createMockServices: no engineRoot given');
      }
      return engineRoot;
    }),
  } as TMockServices & IEngineServices;
}
