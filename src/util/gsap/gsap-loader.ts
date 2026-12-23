import type {IGsapCore} from './types.ts';

let core: IGsapCore | undefined;
let loading: Promise<IGsapCore> | null = null;

/**
 * Returns the GSAP instance synchronously, without starting a load.
 *
 * @returns the instance, or `undefined` as long as no `importGsap()` resolved
 */
export const getImportedGsap = (): IGsapCore | undefined => core;

/**
 * Loads gsap, an optional peer dependency, on first use and caches it. A failed
 * load is not cached, so a later call tries again.
 *
 * This is the only module that may import gsap. The `.then(ok, fail)` form
 * matters: esbuild fails a host's build on a bare `import()` of a package that
 * is not installed.
 *
 * @returns the `gsap` object
 * @throws when gsap cannot be imported; the message says how to install it and
 * `cause` holds the import error
 */
export function importGsap(): Promise<IGsapCore> {
  loading ??= import('gsap').then(
    module => {
      core = (module.gsap ?? module.default) as IGsapCore;
      return core;
    },
    (error: unknown) => {
      loading = null;
      throw new Error(
        'GSAP is an optional peer dependency of Eligius. Install it with: npm install gsap',
        {cause: error}
      );
    }
  );
  return loading;
}
