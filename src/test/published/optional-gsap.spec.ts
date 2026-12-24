import {readdirSync, readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {dirname, resolve} from 'node:path';
import {describe, expect, test, vi} from 'vitest';

/**
 * Runs against the BUILT package (`npm run test:published`, which builds first).
 * gsap is an optional peer dependency: no entry may import it when it is loaded,
 * and its source (not open source) must never end up in dist.
 */

vi.mock('gsap', () => {
  throw new Error('no entry may import gsap when it is loaded');
});
vi.mock('gsap/Flip', () => {
  throw new Error('no entry may import gsap/Flip when it is loaded');
});
vi.mock('gsap/ScrollTrigger', () => {
  throw new Error('no entry may import gsap/ScrollTrigger when it is loaded');
});

const distDirectory = resolve(import.meta.dirname, '../../../dist');

// `import ... from 'gsap'`, `export ... from 'gsap/x'` and `import 'gsap'`, but
// not the dynamic `import('gsap')`.
const staticGsapImport =
  /^\s*(?:(?:import|export)\b[^'"();]*?\bfrom|import)\s*['"]gsap(?:\/[^'"]*)?['"]/m;

// The licence comment of GSAP's own files and the region comment the bundler
// writes around an inlined module.
const gsapSource =
  /@license Copyright[^\n]*GreenSock|#region[^\n]*node_modules\/gsap\//;

describe('the built package and the optional gsap peer', () => {
  test('given gsap, gsap/Flip and gsap/ScrollTrigger throw on import, when eligius, eligius/runtime, eligius/metadata, eligius/lint and eligius/configuration-api are imported, then all load', async () => {
    const entries = await Promise.all([
      import('eligius'),
      import('eligius/runtime'),
      import('eligius/metadata'),
      import('eligius/lint'),
      import('eligius/configuration-api'),
    ]);

    for (const entry of entries) {
      expect(Object.keys(entry).length).toBeGreaterThan(0);
    }
  });

  test('given the built files, when dist/*.mjs is scanned, then every import of an optional peer is directly inside a try block, which webpack needs to build without it', () => {
    const source = readdirSync(distDirectory)
      .filter(name => name.endsWith('.mjs'))
      .map(name => readFileSync(resolve(distDirectory, name), 'utf8'))
      .join('\n');

    for (const peer of ['gsap', 'lottie-web']) {
      const all = source.match(
        new RegExp(`\\bimport\\(["']${peer}["']\\)`, 'g')
      );
      const guarded = source.match(
        new RegExp(`\\btry\\s*\\{[^{}]*\\bimport\\(["']${peer}["']\\)`, 'g')
      );
      expect(all, peer).not.toBeNull();
      expect(guarded, peer).toHaveLength(all!.length);
    }
  });

  test('given the built files, when dist/*.mjs is scanned, then no file has a static import of gsap and none contains GSAP source', () => {
    // the patterns recognise what they look for
    const require = createRequire(import.meta.url);
    const gsapCore = readFileSync(
      resolve(dirname(require.resolve('gsap/package.json')), 'gsap-core.js'),
      'utf8'
    );
    expect(gsapCore).toMatch(gsapSource);
    expect("import {gsap} from 'gsap';").toMatch(staticGsapImport);
    expect('import "gsap/Flip";').toMatch(staticGsapImport);
    expect("const gsap = await import('gsap');").not.toMatch(staticGsapImport);

    const files = readdirSync(distDirectory).filter(file =>
      file.endsWith('.mjs')
    );
    expect(files).toContain('index.mjs');
    for (const file of files) {
      const content = readFileSync(resolve(distDirectory, file), 'utf8');
      expect(content, file).not.toMatch(staticGsapImport);
      expect(content, file).not.toMatch(gsapSource);
    }
  });
});
