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
 * This is the only module that may import gsap. The import must stay
 * inside a `try` block: webpack and esbuild fail a host's build on an
 * `import()` of a package that is not installed, unless a `try` surrounds it.
 * A rejection handler (`.then(ok, fail)`) is enough for esbuild only.
 *
 * @returns the `gsap` object
 * @throws when gsap cannot be imported; the message says how to install it and
 * `cause` holds the import error
 */
export function importGsap(): Promise<IGsapCore> {
  loading ??= loadCore();
  return loading;
}

async function loadCore(): Promise<IGsapCore> {
  try {
    const module = await import('gsap');
    core = (module.gsap ?? module.default) as IGsapCore;
    return core;
  } catch (error) {
    loading = null;
    throw new Error(
      'GSAP is an optional peer dependency of Eligius. Install it with: npm install gsap',
      {cause: error}
    );
  }
}
