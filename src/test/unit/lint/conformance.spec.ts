import {readdirSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import * as controllers from '@controllers/index.ts';
import * as controllerMetadata from '@controllers/metadata/index.ts';
import {EligiusResourceImporter} from '@importer/eligius-resource-importer.ts';
import {checkShape} from '@importer/registration-shape.ts';
import {
  builtInControllerNames,
  builtInOperationNames,
  builtInProviderNames,
} from '@lint/built-in-names.ts';
import {createLintImporter} from '@lint/lint-importer.ts';
import {getOperationMetadata} from '@lint/operation-metadata.ts';
import {RESOLVING_FIELDS} from '@lint/resolving-fields.ts';
import {CANVAS_CONTROLLER_NAME} from '@lint/rules.ts';
import dashToCamelCase from '@util/dash-to-camel-case.ts';
import {describe, expect, test} from 'vitest';

const noPlaceholders = {templates: new Set<string>(), json: new Set<string>()};

const operationDir = join(__dirname, '..', '..', '..', 'operation');

/**
 * The helper calls through which an operation resolves property chains. An
 * operation that calls one of them resolves chains in some field and must be
 * listed in RESOLVING_FIELDS; one that calls none passes chains on as text
 * and must not be listed. (Imports alone do not count: `setVariable` and
 * `invokeObjectMethod` import scope and guard helpers from the same modules
 * without resolving anything.)
 */
const resolvingCalls = [
  'resolvePropertyValues(',
  'resolveExternalPropertyChain(',
  'resolveEventArguments(',
  'resolvePropertyChain(',
  'getPropertyChainValue(',
  'getParsedExpression(',
  'parseExpression(',
  'evaluateExpression(',
];

describe('lint conformance with the runtime', () => {
  test('given the operation sources, when the operations that call a resolving helper are listed, then they are exactly the operations in RESOLVING_FIELDS', () => {
    const resolving = readdirSync(operationDir)
      .filter(
        file =>
          file.endsWith('.ts') && file !== 'index.ts' && file !== 'types.ts'
      )
      .filter(file => {
        const source = readFileSync(join(operationDir, file), 'utf8').replace(
          /^import[\s\S]*?;$/gm,
          ''
        );
        return resolvingCalls.some(call => source.includes(call));
      })
      .map(file => dashToCamelCase(file.replace(/\.ts$/, '')))
      .sort();

    expect(resolving).toEqual(Object.keys(RESOLVING_FIELDS).sort());
  });

  test('given the runtime importer, when its name lists are compared with the lint lists, then they are equal', () => {
    const importer = new EligiusResourceImporter();
    expect([...builtInOperationNames].sort()).toEqual(
      importer.getOperationNames().sort()
    );
    expect([...builtInControllerNames].sort()).toEqual(
      importer.getControllerNames().sort()
    );
    expect(builtInProviderNames).toEqual(importer.getProviderNames());
  });

  test('given the generated CanvasController metadata, then it has a required renderer property, and the controllers barrel exports a class named CANVAS_CONTROLLER_NAME', () => {
    const metadata = controllerMetadata.CanvasController();
    expect(metadata.properties?.renderer).toMatchObject({required: true});

    const exported = (controllers as Record<string, unknown>)[
      CANVAS_CONTROLLER_NAME
    ];
    expect(typeof exported).toBe('function');
    expect((exported as {name: string}).name).toBe(CANVAS_CONTROLLER_NAME);
    expect(
      (controllerMetadata as Record<string, unknown>)[CANVAS_CONTROLLER_NAME]
    ).toBe(controllerMetadata.CanvasController);
  });

  test('given customRenderers [Globe] for the lint importer and renderers {Globe} for the runtime importer, then both list Globe as their renderer names', () => {
    class Globe {
      setup(): void {}
      render(): void {}
      dispose(): void {}
    }
    const lintImporter = createLintImporter(
      {customRenderers: ['Globe']},
      noPlaceholders
    );
    const runtimeImporter = new EligiusResourceImporter({
      renderers: {Globe},
    });
    expect(lintImporter.getRendererNames?.()).toEqual(['Globe']);
    expect(runtimeImporter.getRendererNames()).toEqual(['Globe']);
  });

  test('given no renderers for either importer, then both renderer name lists are empty', () => {
    expect(createLintImporter({}, noPlaceholders).getRendererNames?.()).toEqual(
      []
    );
    expect(new EligiusResourceImporter().getRendererNames()).toEqual([]);
  });

  test('given customChoreographies [ChartIntro] for the lint importer and choreographies {ChartIntro} for the runtime importer, then both list ChartIntro as their choreography names', () => {
    class ChartIntro {
      build(): any {}
    }
    const lintImporter = createLintImporter(
      {customChoreographies: ['ChartIntro']},
      noPlaceholders
    );
    const runtimeImporter = new EligiusResourceImporter({
      choreographies: {ChartIntro},
    });
    expect(lintImporter.getChoreographyNames?.()).toEqual(['ChartIntro']);
    expect(runtimeImporter.getChoreographyNames()).toEqual(['ChartIntro']);
  });

  test('given no choreographies for either importer, then both choreography name lists are empty', () => {
    expect(
      createLintImporter({}, noPlaceholders).getChoreographyNames?.()
    ).toEqual([]);
    expect(new EligiusResourceImporter().getChoreographyNames()).toEqual([]);
  });

  test('given a declared choreography, when the lint importer imports it, then its stand-in passes the shape check of the runtime importers', () => {
    const lintImporter = createLintImporter(
      {customChoreographies: ['ChartIntro']},
      noPlaceholders
    );
    const {ChartIntro} = lintImporter.import('ChartIntro');
    expect(checkShape('choreography', ChartIntro)).toBeUndefined();
  });

  test('given the generated runChoreography metadata, then it has the required choreography property that E321 checks', () => {
    expect(
      getOperationMetadata('runChoreography')?.properties?.choreography
    ).toMatchObject({required: true});
  });
});
