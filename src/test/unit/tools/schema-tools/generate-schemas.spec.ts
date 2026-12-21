import fs from 'node:fs';
import path from 'node:path';
import * as operations from '@operation/index.ts';
import * as operationMetadata from '@operation/metadata/index.ts';
import camelCaseToDash from '@util/camel-case-to-dash.ts';
import {describe, expect, test} from 'vitest';

// These tests check the output of `npm run generate-schema` (part of `npm run build`).
// The jsonschema directory is gitignored, so they are skipped when it has not been generated.
const schemaDirectory = path.resolve(process.cwd(), 'jsonschema');
const operationsDirectory = path.join(schemaDirectory, 'operations');
const configurationSchemaPath = path.join(
  schemaDirectory,
  'eligius-configuration.json'
);
const schemaExists = fs.existsSync(configurationSchemaPath);

function readJson(filePath: string) {
  return JSON.parse(fs.readFileSync(filePath, {encoding: 'utf-8'}));
}

function readOperationSchema(operationName: string) {
  return readJson(
    path.join(operationsDirectory, `${camelCaseToDash(operationName)}.json`)
  );
}

const operationNames = Object.keys(operations);

describe.skipIf(!schemaExists)('generated JSON schema', () => {
  test('given the generated jsonschema/operations directory, when listing schema files against the operation exports, then every exported operation has a schema file', () => {
    // given
    const files = fs.readdirSync(operationsDirectory);

    // test
    const missing = operationNames.filter(
      name => !files.includes(`${camelCaseToDash(name)}.json`)
    );

    // expect
    expect(missing).toEqual([]);
  });

  test('given the generated configuration schema, when reading the IOperationConfiguration oneOf, then it references every exported operation', () => {
    // given
    const schema = readJson(configurationSchemaPath);
    const definitionName = Object.keys(schema.definitions).find(name =>
      name.includes('IOperationConfiguration')
    );

    // test
    const refs: string[] = schema.definitions[definitionName!].oneOf.map(
      (x: {$ref: string}) => x.$ref
    );

    // expect
    expect(refs.sort()).toEqual(
      operationNames
        .map(name => `operations/${camelCaseToDash(name)}.json`)
        .sort()
    );
  });

  test('given the endWhen schema, when reading it, then id and systemName are its only required properties and operationData is optional', () => {
    // test
    const schema = readOperationSchema('endWhen');

    // expect
    expect(schema.properties.systemName.const).toBe('endWhen');
    expect(schema.required).toEqual(['id', 'systemName']);
    expect(schema.properties.operationData).toBeDefined();
  });

  test('given the clearStorage schema, when reading it, then it describes the clear storage operation data', () => {
    // test
    const schema = readOperationSchema('clearStorage');

    // expect
    expect(schema.properties.systemName.const).toBe('clearStorage');
    expect(
      schema.properties.operationData.properties.storageType
    ).toBeDefined();
    expect(schema.properties.operationData.required).toEqual(['storageType']);
  });

  test('given the setOperationData schema, when reading it, then it describes the non-exported data interface', () => {
    // test
    const schema = readOperationSchema('setOperationData');

    // expect
    expect(schema.properties.systemName.const).toBe('setOperationData');
    expect(schema.properties.operationData.required).toEqual(['properties']);
  });

  test('given the addClass schema, when reading the operationData, then the @dependency property selectedElement is neither required nor listed', () => {
    // test
    const schema = readOperationSchema('addClass');

    // expect
    expect(schema.properties.operationData.required).toEqual(['className']);
    expect(
      schema.properties.operationData.properties.selectedElement
    ).toBeUndefined();
  });

  test('given an operation whose only data properties are dependencies, when reading its schema, then operationData is not required', () => {
    // given
    // removeElement only depends on selectedElement
    const schema = readOperationSchema('removeElement');

    // expect
    expect(schema.required).toEqual(['id', 'systemName']);
  });
  test('given the forEach schema, when reading the collection property, then it keeps the anyOf of the TypeScript type and adds no conflicting type', () => {
    // test
    const {collection} =
      readOperationSchema('forEach').properties.operationData.properties;

    // expect
    expect(collection.type).toBeUndefined();
    expect(collection.anyOf.map((x: {type: string}) => x.type)).toEqual([
      'array',
      'string',
    ]);
  });

  test('given the setVariable and log schemas, when reading their any typed values, then no type is enforced', () => {
    // test
    const setVariable = readOperationSchema('setVariable');
    const log = readOperationSchema('log');

    // expect
    expect(
      setVariable.properties.operationData.properties.value.type
    ).toBeUndefined();
    expect(
      log.properties.operationData.properties.logValue.type
    ).toBeUndefined();
  });

  test('given every operation schema, when comparing its required operation data with the operation metadata, then both list the same @required properties', () => {
    // given
    const mismatches: string[] = [];

    // test
    for (const name of operationNames) {
      const getMetadata = (
        operationMetadata as Record<string, () => {properties?: object}>
      )[name];
      const metadataRequired = Object.entries(getMetadata().properties ?? {})
        .filter(
          ([, value]) => typeof value === 'object' && value?.required === true
        )
        .map(([key]) => key)
        .sort();
      const schema = readOperationSchema(name);
      const schemaRequired = [
        ...(schema.properties.operationData.required ?? []),
      ].sort();
      if (JSON.stringify(metadataRequired) !== JSON.stringify(schemaRequired)) {
        mismatches.push(
          `${name}: metadata [${metadataRequired}] schema [${schemaRequired}]`
        );
      }
      // operationData is required exactly when one of its properties is
      expect(schema.required.includes('operationData')).toBe(
        schemaRequired.length > 0
      );
    }

    // expect
    expect(mismatches).toEqual([]);
  });

  test('given the setElementContent schema, when reading the required operation data, then insertionType is not required because it is not tagged @required', () => {
    // test
    const schema = readOperationSchema('setElementContent');

    // expect
    expect(schema.properties.operationData.required ?? []).not.toContain(
      'insertionType'
    );
  });

  test('given operations whose data type the schema generator cannot handle, when reading their schemas, then they still describe and require the @required properties', () => {
    // test
    const createElement = readOperationSchema('createElement');
    const getControllerInstance = readOperationSchema('getControllerInstance');
    const addControllerToElement = readOperationSchema(
      'addControllerToElement'
    );

    // expect
    expect(createElement.properties.operationData.required).toEqual([
      'elementName',
    ]);
    expect(
      createElement.properties.operationData.properties.elementName
    ).toBeDefined();
    expect(createElement.required).toContain('operationData');
    expect(getControllerInstance.properties.operationData.required).toEqual([
      'systemName',
    ]);
    expect(
      addControllerToElement.properties.operationData.properties.selectedElement
    ).toBeUndefined();
  });

  test('given every operation schema, when reading the id property, then it is a required string without a UUID pattern', () => {
    for (const name of operationNames) {
      // test
      const schema = readOperationSchema(name);

      // expect
      expect(schema.required).toContain('id');
      expect(schema.properties.id.type).toBe('string');
      expect(schema.properties.id.pattern).toBeUndefined();
    }
  });

  test('given the configuration schema, when reading the root required list, then it is the one derived from IEngineConfiguration', () => {
    // test
    const schema = readJson(configurationSchemaPath);

    // expect
    expect([...schema.required].sort()).toEqual(
      [
        'id',
        'engine',
        'containerSelector',
        'cssFiles',
        'language',
        'layoutTemplate',
        'availableLanguages',
        'initActions',
        'actions',
        'timelines',
      ].sort()
    );
  });

  test('given the generated configuration schema, then it has a routes property and no timelineFlow property', () => {
    // test
    const schema = readJson(configurationSchemaPath);

    // expect
    expect(schema.properties.routes).toBeDefined();
    expect(schema.properties.routes.type).toBe('array');
    expect(schema.properties.timelineFlow).toBeUndefined();
    expect(schema.additionalProperties).toBe(false);
  });

  test('given the configuration schema, when reading IPositionSourceConfig and Partial<IPositionSourceConfig>, then both forbid options when systemName is VideoPositionSource', () => {
    // test
    const {definitions} = readJson(configurationSchemaPath);

    // expect
    for (const name of [
      'IPositionSourceConfig',
      'Partial<IPositionSourceConfig>',
    ]) {
      const definition = definitions[name];
      expect(definition.if.properties.systemName.const).toBe(
        'VideoPositionSource'
      );
      expect(definition.then.properties.options.not).toEqual({});
    }
  });
});

// ajv is a devDependency; a missing install fails this file instead of
// skipping the validation tests
const ajvModule: any = await import('ajv');
const AjvClass: any = ajvModule.default ?? ajvModule;

describe.skipIf(!schemaExists)(
  'generated JSON schema validation with ajv',
  () => {
    function createAjv() {
      const ajv = new AjvClass({strict: false, allErrors: true});
      for (const file of fs.readdirSync(operationsDirectory)) {
        ajv.addSchema(readJson(path.join(operationsDirectory, file)));
      }
      return ajv;
    }

    function validateOperation(
      systemName: string,
      operationData?: Record<string, unknown>
    ) {
      const ajv = createAjv();
      const schema = readOperationSchema(systemName);
      const validate = ajv.getSchema(schema.$id);
      const valid = validate({id: 'op-id', systemName, operationData});
      return {valid, errors: validate.errors};
    }

    test('given forEach over a literal array or a property chain, when validated, then both pass and a number fails', () => {
      expect(validateOperation('forEach', {collection: [1, 2, 3]}).valid).toBe(
        true
      );
      expect(
        validateOperation('forEach', {collection: 'operationData.items'}).valid
      ).toBe(true);
      expect(validateOperation('forEach', {collection: 5}).valid).toBe(false);
    });

    test('given setVariable with a number and log with an object, when validated, then both pass', () => {
      expect(
        validateOperation('setVariable', {name: 'n', value: 42}).valid
      ).toBe(true);
      expect(validateOperation('log', {logValue: {a: 1}}).valid).toBe(true);
    });

    test('given setParameter with a number, a number array, a string or a boolean value, when validated, then each passes and an object value or a missing value fails', () => {
      for (const value of [2, [1, 0.5, 0], 'label', true]) {
        expect(
          validateOperation('setParameter', {
            target: 'scene',
            parameter: 'speed',
            value,
          }).valid
        ).toBe(true);
      }
      expect(
        validateOperation('setParameter', {
          target: 'scene',
          parameter: 'speed',
          value: {a: 1},
        }).valid
      ).toBe(false);
      expect(
        validateOperation('setParameter', {target: 'scene', parameter: 'speed'})
          .valid
      ).toBe(false);
    });

    test('given animateParameter with number or number array values and an optional easing, when validated, then they pass, and an unknown easing, a string value or a missing to fails', () => {
      const base = {target: 'scene', parameter: 'speed'};
      expect(
        validateOperation('animateParameter', {...base, from: 0, to: 1}).valid
      ).toBe(true);
      expect(
        validateOperation('animateParameter', {
          ...base,
          from: [0, 0, 0],
          to: [1, 0.5, 0],
          easing: 'easeInOutCubic',
        }).valid
      ).toBe(true);
      expect(
        validateOperation('animateParameter', {
          ...base,
          from: 0,
          to: 1,
          easing: 'easeInOutQuart',
        }).valid
      ).toBe(false);
      expect(
        validateOperation('animateParameter', {...base, from: '0', to: 1}).valid
      ).toBe(false);
      expect(
        validateOperation('animateParameter', {...base, from: 0}).valid
      ).toBe(false);
    });

    test('given setElementContent without insertionType, when validated, then it passes', () => {
      expect(
        validateOperation('setElementContent', {template: '<p/>'}).valid
      ).toBe(true);
    });

    test('given createElement and getControllerInstance without their @required data, when validated, then both fail', () => {
      expect(validateOperation('createElement', {}).valid).toBe(false);
      expect(validateOperation('createElement').valid).toBe(false);
      expect(
        validateOperation('createElement', {elementName: 'div'}).valid
      ).toBe(true);
      expect(validateOperation('getControllerInstance', {}).valid).toBe(false);
    });

    test('given a full configuration using these operations, when validated against eligius-configuration.json, then it passes', () => {
      // given
      const ajv = createAjv();
      const validate = ajv.compile(readJson(configurationSchemaPath));
      const configuration = {
        id: 'config-id',
        engine: {systemName: 'EligiusEngine'},
        timelineProviderSettings: {
          animation: {positionSource: {systemName: 'RafPositionSource'}},
        },
        containerSelector: '#app',
        cssFiles: [],
        language: 'en-US',
        layoutTemplate: '<div></div>',
        availableLanguages: [],
        initActions: [
          {
            id: 'init-1',
            name: 'Init',
            startOperations: [
              {
                id: 'op-1',
                systemName: 'setVariable',
                operationData: {name: 'count', value: 42},
              },
              {
                id: 'op-2',
                systemName: 'forEach',
                operationData: {collection: 'operationData.items'},
              },
              {
                id: 'op-3',
                systemName: 'log',
                operationData: {logValue: {a: 1}},
              },
              {id: 'op-4', systemName: 'endForEach'},
            ],
            endOperations: [],
          },
        ],
        actions: [],
        timelines: [],
      };

      // test
      const valid = validate(configuration);

      // expect
      expect(validate.errors ?? []).toEqual([]);
      expect(valid).toBe(true);
    });

    // Compiled once; formats play no part in the position source rules
    let compiledConfigurationSchema: any;
    function validateProviderConfiguration(overrides: {
      timelineProviderSettings?: Record<string, unknown>;
      timelines?: unknown[];
      routes?: unknown[];
    }) {
      if (!compiledConfigurationSchema) {
        const ajv = new AjvClass({
          strict: false,
          allErrors: true,
          validateFormats: false,
        });
        for (const file of fs.readdirSync(operationsDirectory)) {
          ajv.addSchema(readJson(path.join(operationsDirectory, file)));
        }
        compiledConfigurationSchema = ajv.compile(
          readJson(configurationSchemaPath)
        );
      }
      const validate = compiledConfigurationSchema;
      const valid = validate({
        id: 'config-id',
        engine: {systemName: 'EligiusEngine'},
        timelineProviderSettings: {
          animation: {positionSource: {systemName: 'RafPositionSource'}},
        },
        containerSelector: '#app',
        cssFiles: [],
        language: 'en-US',
        layoutTemplate: '<div></div>',
        availableLanguages: [],
        initActions: [],
        actions: [],
        timelines: [],
        ...overrides,
      });
      return {valid, errors: (validate.errors ?? []) as any[]};
    }

    const videoSource = {
      systemName: 'VideoPositionSource',
      selector: '#video',
      sources: [{src: '/a.mp4', type: 'video/mp4'}],
    };

    test('given a VideoPositionSource with options in timelineProviderSettings, when validated against eligius-configuration.json, then it fails at the options property', () => {
      // test
      const {valid, errors} = validateProviderConfiguration({
        timelineProviderSettings: {
          mediaplayer: {positionSource: {...videoSource, options: {}}},
        },
      });

      // expect
      expect(valid).toBe(false);
      expect(
        errors.some(error =>
          error.instancePath.endsWith('/positionSource/options')
        )
      ).toBe(true);
    });

    test('given a VideoPositionSource with selector, sources and poster, when validated, then it passes', () => {
      // test
      const {valid, errors} = validateProviderConfiguration({
        timelineProviderSettings: {
          mediaplayer: {positionSource: {...videoSource, poster: '/a.jpg'}},
        },
      });

      // expect
      expect(errors).toEqual([]);
      expect(valid).toBe(true);
    });

    test('given a VideoPositionSource with loadTimeout 10000, when validated, then it passes', () => {
      // test
      const {valid, errors} = validateProviderConfiguration({
        timelineProviderSettings: {
          mediaplayer: {positionSource: {...videoSource, loadTimeout: 10000}},
        },
      });

      // expect
      expect(errors).toEqual([]);
      expect(valid).toBe(true);
    });

    test('given a VideoPositionSource with loadTimeout as a string, when validated, then it fails at loadTimeout', () => {
      // test
      const {valid, errors} = validateProviderConfiguration({
        timelineProviderSettings: {
          mediaplayer: {
            positionSource: {...videoSource, loadTimeout: '10000'},
          },
        },
      });

      // expect
      expect(valid).toBe(false);
      expect(
        errors.some(error =>
          error.instancePath.endsWith('/positionSource/loadTimeout')
        )
      ).toBe(true);
    });

    test('given a RafPositionSource with an options key, when validated, then it passes', () => {
      // test
      const {valid, errors} = validateProviderConfiguration({
        timelineProviderSettings: {
          animation: {
            positionSource: {systemName: 'RafPositionSource', options: {}},
          },
        },
      });

      // expect
      expect(errors).toEqual([]);
      expect(valid).toBe(true);
    });

    test('given the generated schema, when a route with both action and position or with neither is validated, then it fails, and an action route and a position route pass', () => {
      // given
      const validateRoutes = (routes: unknown[]) =>
        validateProviderConfiguration({routes});

      // test
      const actionRoute = validateRoutes([
        {name: 'intro', timelineUri: 'main', action: 'Intro'},
      ]);
      const positionRoute = validateRoutes([
        {name: 'middle', timelineUri: 'main', position: 12.5},
      ]);
      const both = validateRoutes([
        {name: 'intro', timelineUri: 'main', action: 'Intro', position: 0},
      ]);
      const neither = validateRoutes([{name: 'intro', timelineUri: 'main'}]);

      // expect
      expect(actionRoute.errors).toEqual([]);
      expect(actionRoute.valid).toBe(true);
      expect(positionRoute.errors).toEqual([]);
      expect(positionRoute.valid).toBe(true);
      expect(both.valid).toBe(false);
      expect(
        both.errors.every(error => error.instancePath.startsWith('/routes/0'))
      ).toBe(true);
      expect(neither.valid).toBe(false);
      expect(
        neither.errors.every(error =>
          error.instancePath.startsWith('/routes/0')
        )
      ).toBe(true);
    });

    test('given a timeline positionSource override naming VideoPositionSource with options, when validated, then it fails', () => {
      // test
      const {valid, errors} = validateProviderConfiguration({
        timelines: [
          {
            id: 't1',
            uri: 't1',
            type: 'mediaplayer',
            duration: 10,
            loop: false,
            selector: '#s',
            timelineActions: [],
            positionSource: {systemName: 'VideoPositionSource', options: {}},
          },
        ],
      });

      // expect
      expect(valid).toBe(false);
      expect(
        errors.some(
          error => error.instancePath === '/timelines/0/positionSource/options'
        )
      ).toBe(true);
    });
  }
);
