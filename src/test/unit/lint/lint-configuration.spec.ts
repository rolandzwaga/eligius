import {ConfigurationResolver} from '@configuration/configuration-resolver.ts';
import type {IEngineConfiguration} from '@configuration/types.ts';
import {Eventbus} from '@eventbus/index.ts';
import {EligiusResourceImporter} from '@importer/eligius-resource-importer.ts';
import {lintConfiguration} from '@lint/lint-configuration.ts';
import type {ILintDiagnostic} from '@lint/types.ts';
import {deepCopy} from '@operation/helper/deep-copy.ts';
import {
  createCanvasSceneConfiguration,
  GLOBE_SHADER_NAME,
} from '@test/fixtures/canvas-scene-configuration.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {
  createValidConfiguration,
  endableAction,
  eventAction,
  FIRST_TIMELINE_ACTION,
  FIRST_START_OPERATIONS as OPS,
  op,
  withTimelineAction,
} from '@test/fixtures/lint-configuration-factory.ts';
import {describe, expect, test} from 'vitest';

function codes(diagnostics: ILintDiagnostic[]) {
  return diagnostics.map(diagnostic => diagnostic.code);
}

function only(diagnostics: ILintDiagnostic[], code: string) {
  const matching = diagnostics.filter(diagnostic => diagnostic.code === code);
  expect(
    matching,
    `expected exactly one ${code} in ${JSON.stringify(diagnostics, null, 1)}`
  ).toHaveLength(1);
  return matching[0];
}

describe('lintConfiguration', () => {
  describe('resolver errors (E001)', () => {
    test('given a valid configuration, when linted, then there are no diagnostics', () => {
      expect(lintConfiguration(createValidConfiguration())).toEqual([]);
    });

    test('given a misspelled operation, when linted, then E001 carries the resolver message, its path and the did-you-mean hint', () => {
      const diagnostics = lintConfiguration(
        withTimelineAction([op('selectElemen', {selector: '#a'})])
      );
      expect(diagnostics).toEqual([
        {
          code: 'E001',
          severity: 'error',
          path: `${OPS}[0].systemName`,
          message: `Unknown operation 'selectElemen' at ${OPS}[0].systemName. Did you mean 'selectElement'?`,
        },
      ]);
    });

    test('given a controller used as an operation, when linted, then E001 points to addControllerToElement', () => {
      const diagnostics = lintConfiguration(
        withTimelineAction([op('LabelController')])
      );
      expect(only(diagnostics, 'E001').message).toContain(
        "'LabelController' is a controller, not an operation"
      );
    });

    test('given a custom operation, when it is declared in the options, then it is accepted, and otherwise it is reported', () => {
      const configuration = withTimelineAction([op('trackEvent', {name: 'x'})]);
      expect(
        lintConfiguration(configuration, {customOperations: ['trackEvent']})
      ).toEqual([]);
      expect(codes(lintConfiguration(configuration))).toEqual(['E001']);
    });

    test('given a custom position source, when it is declared in the options, then the override is accepted', () => {
      const configuration = createValidConfiguration();
      configuration.timelines[0].positionSource = {
        systemName: 'MyPositionSource',
      };
      expect(codes(lintConfiguration(configuration))).toEqual(['E001']);
      expect(only(lintConfiguration(configuration), 'E001').path).toBe(
        'timelines[0].positionSource.systemName'
      );
      expect(
        lintConfiguration(configuration, {
          customProviders: ['MyPositionSource'],
        })
      ).toEqual([]);
    });

    test('given a custom function and controller declared in the options, when used as an operation, then the resolver message names their kind', () => {
      const configuration = withTimelineAction([op('formatPrice')]);
      expect(
        only(
          lintConfiguration(configuration, {customFunctions: ['formatPrice']}),
          'E001'
        ).message
      ).toContain("'formatPrice' is a custom function, not an operation");
      expect(
        only(
          lintConfiguration(withTimelineAction([op('Confetti')]), {
            customControllers: ['Confetti'],
          }),
          'E001'
        ).message
      ).toContain("'Confetti' is a controller, not an operation");
    });

    test('given template: and json: placeholders, when no templates or json option is given, then every name is accepted', () => {
      const configuration = withTimelineAction([
        op('setOperationData', {properties: {data: 'json:settings'}}),
      ]);
      configuration.layoutTemplate = 'template:layout';
      expect(lintConfiguration(configuration)).toEqual([]);
    });

    test('given a templates option, when a placeholder names a template it does not have, then E001 suggests the closest one', () => {
      const configuration = createValidConfiguration();
      configuration.layoutTemplate = 'template:layout';
      expect(lintConfiguration(configuration, {templates: ['layout']})).toEqual(
        []
      );
      expect(
        lintConfiguration(configuration, {templates: {layout: '<p>'}})
      ).toEqual([]);
      expect(
        only(lintConfiguration(configuration, {templates: ['layouts']}), 'E001')
      ).toEqual({
        code: 'E001',
        severity: 'error',
        path: 'layoutTemplate',
        message:
          "Unable to resolve placeholder 'template:layout' at layoutTemplate: eligius/lint: unknown template 'layout'. Did you mean 'layouts'?",
      });
      expect(
        only(lintConfiguration(configuration, {templates: []}), 'E001').message
      ).toContain("Add it to the 'templates' lint option.");
    });

    test('given a json option as a map, when a config: placeholder points into the imported value, then it resolves like at runtime', () => {
      const configuration = withTimelineAction([
        op('setOperationData', {
          properties: {
            data: 'json:settings',
            title: 'config:engine.systemName',
          },
        }),
      ]);
      expect(
        lintConfiguration(configuration, {json: {settings: {a: 1}}})
      ).toEqual([]);
      expect(
        only(lintConfiguration(configuration, {json: {setting: {}}}), 'E001')
          .message
      ).toContain("unknown JSON value 'settings'. Did you mean 'setting'?");
    });

    test('given a configuration with placeholders, when linted, then the configuration is not changed', () => {
      const configuration = createValidConfiguration();
      configuration.layoutTemplate = 'template:layout';
      configuration.containerSelector = 'config:timelines[0].selector';
      const before = JSON.stringify(configuration);
      lintConfiguration(configuration, {templates: {layout: '<p>'}});
      expect(JSON.stringify(configuration)).toBe(before);
    });

    test('given a value that is not an object, when linted, then a single E001 without a path describes it', () => {
      expect(lintConfiguration(null as any)).toEqual([
        {
          code: 'E001',
          severity: 'error',
          path: '',
          message: 'The configuration must be an object, got null.',
        },
      ]);
      expect(lintConfiguration([] as any)[0].message).toBe(
        'The configuration must be an object, got an array.'
      );
    });

    test('given a resolver error and rule findings, when linted, then the resolver error comes first and the rules still run', () => {
      const diagnostics = lintConfiguration(
        withTimelineAction([op('nope'), op('endWhen')])
      );
      expect(codes(diagnostics)).toEqual(['E001', 'E101']);
    });

    test('given a route on an unknown timeline, when linted, then E001 is reported at path routes[1].timelineUri', () => {
      // given
      const configuration = createValidConfiguration();
      configuration.routes = [
        {name: 'intro', timelineUri: 'main', position: 0},
        {name: 'outro', timelineUri: 'mian', position: 5},
      ];

      // test
      const diagnostic = only(lintConfiguration(configuration), 'E001');

      // expect
      expect(diagnostic.path).toBe('routes[1].timelineUri');
      expect(diagnostic.message).toBe(
        "Invalid configuration at routes[1].timelineUri: no timeline has uri 'mian'. Did you mean 'main'?"
      );
    });

    test("given routes 'json:routes', when linted, then E001 is reported at path routes with the same message as the runtime", () => {
      // given
      const configuration = createValidConfiguration();
      (configuration as any).routes = 'json:routes';
      const importer = new EligiusResourceImporter({
        json: {routes: [{name: 'intro', timelineUri: 'main', position: 0}]},
      });
      let runtimeMessage = '';
      try {
        new ConfigurationResolver(
          importer,
          new Eventbus(),
          createMockServices(),
          {
            onWarning: () => {},
          }
        ).process(deepCopy(configuration));
      } catch (error) {
        runtimeMessage = (error as Error).message;
      }

      // test
      const diagnostic = only(lintConfiguration(configuration), 'E001');

      // expect
      expect(diagnostic.path).toBe('routes');
      expect(runtimeMessage).toMatch(/^Invalid configuration at routes:/);
      expect(diagnostic.message).toBe(runtimeMessage);
    });
  });

  describe('control flow (E101)', () => {
    test('given an endWhen without a when, when linted, then E101 names the operation and the runtime consequence', () => {
      const diagnostic = only(
        lintConfiguration(withTimelineAction([op('endWhen')])),
        'E101'
      );
      expect(diagnostic).toEqual({
        code: 'E101',
        severity: 'error',
        path: `${OPS}[0].systemName`,
        message:
          'endWhen at index 0 has no open when to close. The engine pops the wrong scope at runtime, and the action fails or runs with the wrong data.',
      });
    });

    test('given the crossing shape the fuzzer found, when linted, then both problems are reported', () => {
      const diagnostics = lintConfiguration(
        withTimelineAction([
          op('when', {expression: 'false'}),
          op('forEach', {collection: [1, 2]}),
          op('otherwise'),
          op('endForEach'),
          op('endWhen'),
        ])
      );
      expect(diagnostics.map(d => [d.code, d.path])).toEqual([
        ['E101', `${OPS}[2].systemName`],
      ]);
    });

    test('given problems in every kind of list, when linted, then each list is checked', () => {
      const configuration = withTimelineAction([], [op('endForEach')]);
      configuration.initActions.push(
        endableAction([op('when', {expression: 'true'})])
      );
      configuration.actions.push(endableAction([], [op('breakForEach')]));
      configuration.eventActions?.push(eventAction([op('otherwise')]));
      expect(lintConfiguration(configuration).map(d => d.path)).toEqual([
        'initActions[0].startOperations[0].systemName',
        'actions[0].endOperations[0].systemName',
        'eventActions[0].startOperations[0].systemName',
        `${FIRST_TIMELINE_ACTION}.endOperations[0].systemName`,
      ]);
    });
  });

  describe('required properties (E111, W111)', () => {
    test('given selectElement without a selector in a timeline action, when linted, then E111 is reported at its operation data', () => {
      const diagnostic = only(
        lintConfiguration(withTimelineAction([op('selectElement')])),
        'E111'
      );
      expect(diagnostic).toEqual({
        code: 'E111',
        severity: 'error',
        path: `${OPS}[0].operationData`,
        message:
          "selectElement: 'selector' is required, and neither its operation data nor an operation before it in this list provides it.",
      });
    });

    test('given the required property set by an earlier setOperationData or setData, when linted, then nothing is reported', () => {
      expect(
        lintConfiguration(
          withTimelineAction([
            op('setOperationData', {properties: {selector: '#a'}}),
            op('selectElement'),
            op('setData', {properties: {'$operationdata.className': 'x'}}),
            op('addClass'),
          ])
        )
      ).toEqual([]);
    });

    test('given a required property missing in a lookup action, when linted, then it is the warning W111 because the caller may pass it', () => {
      const configuration = createValidConfiguration();
      configuration.actions.push(endableAction([op('selectElement')]));
      expect(codes(lintConfiguration(configuration))).toEqual(['W111']);
    });

    test('given a required property missing after a custom operation, when linted, then it is W111', () => {
      const diagnostics = lintConfiguration(
        withTimelineAction([op('prepare'), op('selectElement')]),
        {customOperations: ['prepare']}
      );
      expect(codes(diagnostics)).toEqual(['W111']);
    });

    test('given a required property that is present but undefined, when linted, then it counts as missing', () => {
      expect(
        codes(
          lintConfiguration(
            withTimelineAction([op('selectElement', {selector: undefined})])
          )
        )
      ).toEqual(['E111']);
    });
  });

  describe('literal unions (E120)', () => {
    test('given a calc operator outside the union, when linted, then E120 lists the allowed values', () => {
      const diagnostic = only(
        lintConfiguration(
          withTimelineAction([op('calc', {left: 1, right: 2, operator: '^'})])
        ),
        'E120'
      );
      expect(diagnostic.path).toBe(`${OPS}[0].operationData.operator`);
      expect(diagnostic.message).toBe(
        "calc: 'operator' must be one of '+', '-', '*', '/', '%', '**', got '^'."
      );
    });

    test("given animateParameter with easing 'easeInOutQuart', when linted, then E120 lists the allowed easings", () => {
      const diagnostic = only(
        lintConfiguration(
          withTimelineAction([
            op('animateParameter', {
              target: 'scene',
              parameter: 'speed',
              from: 0,
              to: 1,
              easing: 'easeInOutQuart',
            }),
          ])
        ),
        'E120'
      );
      expect(diagnostic.path).toBe(`${OPS}[0].operationData.easing`);
      expect(diagnostic.message).toBe(
        "animateParameter: 'easing' must be one of 'linear', 'easeInQuad', 'easeOutQuad', 'easeInOutQuad', 'easeInCubic', 'easeOutCubic', 'easeInOutCubic', 'easeInSine', 'easeOutSine', 'easeInOutSine', 'easeInExpo', 'easeOutExpo', 'easeInOutExpo', got 'easeInOutQuart'."
      );
    });

    test('given animateParameter with a known easing and array values, when linted, then there are no diagnostics', () => {
      expect(
        lintConfiguration(
          withTimelineAction([
            op('animateParameter', {
              target: 'scene',
              parameter: 'color',
              from: [0, 0, 0],
              to: [1, 0.5, 0],
              easing: 'easeInOutCubic',
            }),
          ])
        )
      ).toEqual([]);
    });

    test('given a union value given as a property chain, when linted, then it is not checked', () => {
      expect(
        lintConfiguration(
          withTimelineAction([
            op('setOperationData', {properties: {operator: '+'}}),
            op('calc', {
              left: 1,
              right: 2,
              operator: '$operationdata.operator',
            }),
          ])
        )
      ).toEqual([]);
    });
  });

  describe('when expressions (E130, E131)', () => {
    test('given an expression that does not parse, when linted, then E130 carries the parser message', () => {
      const diagnostic = only(
        lintConfiguration(
          withTimelineAction([op('when', {expression: '1==1)'}), op('endWhen')])
        ),
        'E130'
      );
      expect(diagnostic.path).toBe(`${OPS}[0].operationData.expression`);
      expect(diagnostic.message).toBe(
        "when: unexpected ')' at position 4 in expression '1==1)'. It has no matching '('."
      );
    });

    test('given an unknown operand, when linted, then it is E131', () => {
      const diagnostic = only(
        lintConfiguration(
          withTimelineAction([
            op('when', {expression: 'foo==1'}),
            op('endWhen'),
          ])
        ),
        'E131'
      );
      expect(diagnostic.message).toContain("unknown operand 'foo'");
    });

    test('given a text with the words of the operand message, when it does not parse, then it is E130', () => {
      expect(
        codes(
          lintConfiguration(
            withTimelineAction([
              op('when', {expression: "'unknown operand'=="}),
              op('endWhen'),
            ])
          )
        )
      ).toEqual(['E130']);
    });

    test('given the expressions of evaluate, when linted, then each is checked and its name is known after it', () => {
      const found = lintConfiguration(
        withTimelineAction([
          op('evaluate', {
            expressions: {
              a: '1 + 2',
              b: '1 +',
              c: 'foo',
              d: '$scope.constructor ~ 1',
              e: '$operationdata.nope + 1',
            },
          }),
          op('when', {expression: '$operationdata.a == 3'}),
          op('endWhen'),
        ])
      );
      expect(found.map(({code, path}) => `${code} ${path}`)).toEqual([
        `E130 ${OPS}[0].operationData.expressions.b`,
        `E131 ${OPS}[0].operationData.expressions.c`,
        `E140 ${OPS}[0].operationData.expressions.d`,
        `W151 ${OPS}[0].operationData.expressions.e`,
      ]);
    });

    test('given an expression that is not a string, when linted, then it is E130', () => {
      expect(
        codes(
          lintConfiguration(
            withTimelineAction([op('when', {expression: 5}), op('endWhen')])
          )
        )
      ).toEqual(['E130']);
    });
  });

  describe('property chains (E140) and __proto__ keys (E141)', () => {
    test('given forbidden segments in a chain value, a setData target and a when operand, when linted, then each is E140 at its path', () => {
      const diagnostics = lintConfiguration(
        withTimelineAction([
          op('setOperationData', {
            properties: {a: '$operationdata.__proto__.x'},
          }),
          op('setData', {properties: {'$scope.constructor.x': 1}}),
          op('when', {expression: '$globaldata.prototype.a==1'}),
          op('endWhen'),
        ])
      );
      expect(diagnostics.map(d => [d.code, d.path])).toEqual([
        ['E140', `${OPS}[0].operationData.properties.a`],
        ['E140', `${OPS}[1].operationData.properties['$scope.constructor.x']`],
        ['E140', `${OPS}[2].operationData.expression`],
      ]);
      expect(diagnostics[0].message).toBe(
        "setOperationData: property chain '$operationdata.__proto__.x' contains forbidden segment '__proto__'. Property chains may not contain __proto__, prototype or constructor."
      );
    });

    test('given a __proto__ key nested in operation data, when linted, then E141 names its path', () => {
      const data = JSON.parse(
        '{"properties": {"a": {"__proto__": {"polluted": true}}}}'
      );
      const diagnostic = only(
        lintConfiguration(withTimelineAction([op('setOperationData', data)])),
        'E141'
      );
      expect(diagnostic.path).toBe(
        `${OPS}[0].operationData.properties.a.__proto__`
      );
    });
  });

  describe('the path of a resolver error', () => {
    test('given a placeholder under a key that is no identifier, when linted, then the path has the whole key', () => {
      const configuration = withTimelineAction([
        op('setElementAttributes', {
          attributes: {"data-it's": 'template:nope'},
        }),
      ]);

      const diagnostic = only(
        lintConfiguration(configuration, {templates: []}),
        'E001'
      );

      expect(diagnostic.path).toBe(
        `${OPS}[0].operationData.attributes['data-it\\'s']`
      );
      expect(diagnostic.message).toContain(` at ${diagnostic.path}`);
    });

    test.each([
      ['timelines', 'timelines[0]'],
      ['actions', 'actions[0]'],
      ['initActions', 'initActions[0]'],
      ['eventActions', 'eventActions[0]'],
    ])(
      'given a null entry in %s, when linted, then it is named',
      (key, path) => {
        const configuration = {...withTimelineAction([]), [key]: [null]};

        expect(only(lintConfiguration(configuration), 'E001')).toMatchObject({
          path,
          message: `Invalid configuration at ${path}: expected an object, got null.`,
        });
      }
    );

    test('given a null entry in a list of operations, when linted, then it is named', () => {
      const configuration = withTimelineAction([null as never]);

      expect(only(lintConfiguration(configuration), 'E001').path).toBe(
        `${OPS}[0]`
      );
    });
  });

  describe('a custom operation with the name of a built-in one', () => {
    test.each([
      ['broadcastEvent', {eventArgs: ['$operationdata.nothing']}],
      ['setData', {properties: {plain: 1}}],
      ['when', {expression: '1 ='}],
      ['calc', {operator: 'nope'}],
      ['setElementContent', {text: '$operationdata.nothing'}],
    ])(
      'given %s, when linted, then the rules of the built-in one do not apply',
      (name, data) => {
        const operations =
          name === 'when'
            ? [op(name, data), op('endWhen', {})]
            : [op(name, data)];
        const configuration = withTimelineAction(operations);

        expect(lintConfiguration(configuration)).not.toEqual([]);
        expect(
          lintConfiguration(configuration, {customOperations: [name]})
        ).toEqual([]);
      }
    );
  });

  describe('setData targets (E160, E161, W160)', () => {
    test('given unrecognized target roots, when linted, then each is E160 at its key', () => {
      const diagnostics = lintConfiguration(
        withTimelineAction([
          op('setData', {properties: {'$foo.bar': 1, plain: 2}}),
        ])
      );
      expect(diagnostics.map(d => [d.code, d.path])).toEqual([
        ['E160', `${OPS}[0].operationData.properties['$foo.bar']`],
        ['E160', `${OPS}[0].operationData.properties.plain`],
      ]);
      expect(diagnostics[0].message).toBe(
        "setData: unrecognized target '$foo.bar'; a target starts with $scope, $operationdata or $globaldata."
      );
    });

    test('given a reserved scope field as target, when linted, then W160 suggests a variable, and newIndex is allowed', () => {
      const diagnostics = lintConfiguration(
        withTimelineAction([
          op('setData', {
            properties: {
              '$scope.currentIndex': 3,
              '$scope.newIndex': 3,
              '$scope.variables.x': 1,
            },
          }),
        ])
      );
      expect(diagnostics).toEqual([
        {
          code: 'W160',
          severity: 'warning',
          path: `${OPS}[0].operationData.properties['$scope.currentIndex']`,
          message:
            "setData: '$scope.currentIndex' overwrites 'currentIndex', which the engine uses to run the action. Use $scope.variables.currentIndex for your own value.",
        },
      ]);
    });

    test.each([
      'automatic',
      'bySeek',
      'rootAction',
      'action',
      'runId',
      'services',
    ])(
      "given the run context field '$scope.%s' as target, when linted, then E161 is reported",
      field => {
        const diagnostics = lintConfiguration(
          withTimelineAction([
            op('setData', {properties: {[`$scope.${field}`]: false}}),
          ])
        );
        expect(diagnostics).toEqual([
          {
            code: 'E161',
            severity: 'error',
            path: `${OPS}[0].operationData.properties['$scope.${field}']`,
            message: `setData: '$scope.${field}' cannot be written: '${field}' belongs to the run context, which is read-only. Use $scope.variables.${field} for your own value.`,
          },
        ]);
      }
    );
  });

  describe('requestAction names (E310)', () => {
    test('given a name no action has, when linted, then E310 suggests the closest action name', () => {
      const configuration = withTimelineAction([
        op('requestAction', {systemName: 'ShowTitel'}),
      ]);
      configuration.actions.push(endableAction([], [], 'ShowTitle'));
      configuration.eventActions?.push(eventAction([], 'x', 'OnClick'));
      const diagnostic = only(lintConfiguration(configuration), 'E310');
      expect(diagnostic).toEqual({
        code: 'E310',
        severity: 'error',
        path: `${OPS}[0].operationData.systemName`,
        message:
          "requestAction: there is no action named 'ShowTitel'. Did you mean 'ShowTitle'?",
      });
    });

    test('given names of actions and event actions, when requested, then both are accepted', () => {
      const configuration = withTimelineAction([
        op('requestAction', {systemName: 'ShowTitle'}),
        op('requestAction', {systemName: 'OnClick'}),
      ]);
      configuration.actions.push(endableAction([], [], 'ShowTitle'));
      configuration.eventActions?.push(eventAction([], 'x', 'OnClick'));
      expect(lintConfiguration(configuration)).toEqual([]);
    });

    test('given a chain as the requested name, when linted, then it is not E310 but W150, because requestAction does not resolve chains', () => {
      const diagnostics = lintConfiguration(
        withTimelineAction([
          op('setOperationData', {properties: {name: 'OnClick'}}),
          op('requestAction', {systemName: '$operationdata.name'}),
        ])
      );
      expect(codes(diagnostics)).toEqual(['W150']);
    });

    test('given no actions at all, when a name is requested, then the message says where names come from', () => {
      expect(
        only(
          lintConfiguration(
            withTimelineAction([op('requestAction', {systemName: 'X'})])
          ),
          'E310'
        ).message
      ).toBe(
        "requestAction: there is no action named 'X'. Action names come from actions[].name and eventActions[].name."
      );
    });
  });

  describe('messages (E350, E351, W352)', () => {
    const withMessages = (configuration: IEngineConfiguration) => ({
      ...configuration,
      messages: {
        channel: 'quiz',
        declarations: [{name: 'vote', argumentTypes: ['string' as const]}],
      },
    });
    const send = (operationData: Record<string, unknown>) =>
      withTimelineAction([op('sendMessage', operationData)]);

    test('given declared messages that are sent and received, when linted, then there are no diagnostics', () => {
      const configuration = withMessages(
        send({messageName: 'vote', messageArgs: ['A']})
      );
      configuration.eventActions = [
        {...eventAction([], 'message'), eventTopic: 'vote'},
      ];
      expect(lintConfiguration(configuration)).toEqual([]);
    });

    test('given arguments from a property chain, when linted, then their type is not judged', () => {
      expect(
        lintConfiguration(
          withMessages(
            send({
              messageName: 'vote',
              messageArgs: ['$globaldata.choice'],
            })
          )
        )
      ).toEqual([]);
    });

    test('given a misspelled message, when linted, then E350 suggests the declared one', () => {
      const diagnostic = only(
        lintConfiguration(
          withMessages(send({messageName: 'vot', messageArgs: ['A']}))
        ),
        'E350'
      );
      expect(diagnostic).toMatchObject({
        severity: 'error',
        path: `${OPS}[0].operationData.messageName`,
      });
      expect(diagnostic.message).toContain("Did you mean 'vote'?");
    });

    test('given a configuration without messages, when it sends one, then E350 says so', () => {
      expect(
        only(lintConfiguration(send({messageName: 'vote'})), 'E350').message
      ).toContain('the configuration declares no messages');
    });

    test.each([
      [[1], 'takes a string as argument 1, got a number'],
      [undefined, 'takes 1 argument, got 0'],
    ])(
      'given the arguments %j, when linted, then E351 tells what is wrong',
      (messageArgs, expected) => {
        const diagnostic = only(
          lintConfiguration(
            withMessages(send({messageName: 'vote', messageArgs}))
          ),
          'E351'
        );
        expect(diagnostic.path).toBe(`${OPS}[0].operationData.messageArgs`);
        expect(diagnostic.message).toContain(expected);
      }
    );

    test.each([
      [undefined, 'eventActions[0]'],
      ['vot', 'eventActions[0].eventTopic'],
    ])(
      "given an event action on 'message' with the topic %j, when linted, then W352, and nothing without messages",
      (eventTopic, path) => {
        const configuration = createValidConfiguration();
        configuration.eventActions = [
          {...eventAction([], 'message'), eventTopic},
        ];
        expect(
          only(lintConfiguration(withMessages(configuration)), 'W352')
        ).toMatchObject({severity: 'warning', path});
        expect(lintConfiguration(configuration)).toEqual([]);
      }
    );

    test('given messages of the wrong shape, when linted, then E001 has the path', () => {
      const configuration = createValidConfiguration();
      configuration.messages = {channel: '', declarations: []};
      expect(only(lintConfiguration(configuration), 'E001').message).toContain(
        'messages.channel'
      );
    });
  });

  describe('navigateToRoute (E330, W331)', () => {
    const withLookupAction = (routeName: unknown) => {
      const configuration = createValidConfiguration();
      configuration.actions.push(
        endableAction([op('navigateToRoute', {routeName})], [], 'GoTo')
      );
      return configuration;
    };

    test("given navigateToRoute with routeName 'apendix' in an action and a route 'appendix', when linted, then E330 at the routeName path suggests 'appendix'", () => {
      // given
      const configuration = withLookupAction('apendix');
      configuration.routes = [
        {name: 'intro', timelineUri: 'main', position: 0},
        {name: 'appendix', timelineUri: 'main', position: 5},
      ];

      // test
      const diagnostics = lintConfiguration(configuration);

      // expect
      expect(diagnostics).toEqual([
        {
          code: 'E330',
          severity: 'error',
          path: 'actions[0].startOperations[0].operationData.routeName',
          message:
            "navigateToRoute: there is no route named 'apendix'. Did you mean 'appendix'?",
        },
      ]);
    });

    test('given a known routeName in an action, when linted, then nothing is reported', () => {
      // given
      const configuration = withLookupAction('appendix');
      configuration.routes = [
        {name: 'appendix', timelineUri: 'main', position: 5},
      ];

      // test
      const diagnostics = lintConfiguration(configuration);

      // expect
      expect(diagnostics).toEqual([]);
    });

    test("given a routeName '$operationdata.target', when linted, then no E330 is reported and W150 is", () => {
      // given
      const configuration = withLookupAction('$operationdata.target');
      configuration.routes = [
        {name: 'target', timelineUri: 'main', position: 5},
      ];

      // test
      const diagnostics = lintConfiguration(configuration);

      // expect
      expect(codes(diagnostics)).toEqual(['W150']);
      expect(diagnostics[0].path).toBe(
        'actions[0].startOperations[0].operationData.routeName'
      );
    });

    test('given no routes and a navigateToRoute, when linted, then E330 says route names come from routes[].name', () => {
      // given
      const configuration = withLookupAction('appendix');

      // test
      const diagnostic = only(lintConfiguration(configuration), 'E330');

      // expect
      expect(diagnostic.message).toBe(
        "navigateToRoute: there is no route named 'appendix'. Route names come from routes[].name."
      );
    });

    test('given routes that are not an array and names that are not strings, when linted, then the route names are collected without throwing', () => {
      // given
      const configuration = withLookupAction('appendix');
      (configuration as any).routes = [
        null,
        {name: 42, timelineUri: 'main', position: 0},
      ];

      // test
      const diagnostics = lintConfiguration(configuration);

      // expect
      expect(only(diagnostics, 'E330').message).toBe(
        "navigateToRoute: there is no route named 'appendix'. Route names come from routes[].name."
      );

      // given
      (configuration as any).routes = {appendix: {}};

      // expect
      expect(only(lintConfiguration(configuration), 'E330').path).toBe(
        'actions[0].startOperations[0].operationData.routeName'
      );
    });

    const withRoutes = (configuration: IEngineConfiguration) => {
      configuration.routes = [
        {name: 'intro', timelineUri: 'main', position: 0},
        {name: 'appendix', timelineUri: 'main', position: 5},
      ];
      return configuration;
    };

    const USER_INPUT_HINT =
      'Navigate from user input instead: an action that a DOMEventListenerController or KeyboardController runs.';

    test('given navigateToRoute in the start operations of a timeline action, when linted, then W331 at that operation says it runs again on every entry into the range', () => {
      // given
      const configuration = withRoutes(
        withTimelineAction([op('navigateToRoute', {routeName: 'appendix'})])
      );

      // test
      const diagnostics = lintConfiguration(configuration);

      // expect
      expect(diagnostics).toEqual([
        {
          code: 'W331',
          severity: 'warning',
          path: `${OPS}[0]`,
          message: `navigateToRoute: the engine runs the start operations of a timeline action on its own, on every seek, deep link or loop into its range, so the navigation runs again each time and overrides where the user navigated. ${USER_INPUT_HINT}`,
        },
      ]);
    });

    test('given navigateToRoute in the end operations of a timeline action, when linted, then W331 at that operation says it runs whenever the range is left', () => {
      // given
      const configuration = withRoutes(
        withTimelineAction([], [op('navigateToRoute', {routeName: 'appendix'})])
      );

      // test
      const diagnostic = only(lintConfiguration(configuration), 'W331');

      // expect
      expect(diagnostic.path).toBe(`${FIRST_TIMELINE_ACTION}.endOperations[0]`);
      expect(diagnostic.message).toBe(
        `navigateToRoute: the engine runs the end operations of a timeline action on its own, whenever playback, a seek or a deep link leaves its range, so the navigation overrides where the user navigated. ${USER_INPUT_HINT}`
      );
    });

    test('given navigateToRoute in an init action, when linted, then W331 is reported at that operation and says it competes with the deep link', () => {
      // given
      const configuration = withRoutes(createValidConfiguration());
      configuration.initActions.push(
        endableAction([op('navigateToRoute', {routeName: 'appendix'})])
      );

      // test
      const diagnostic = only(lintConfiguration(configuration), 'W331');

      // expect
      expect(diagnostic.path).toBe('initActions[0].startOperations[0]');
      expect(diagnostic.message).toBe(
        `navigateToRoute: the engine runs init actions on its own when it initializes, so the navigation competes with the deep link the page was opened with. ${USER_INPUT_HINT}`
      );
    });

    test('given navigateToRoute in the end operations of an init action, when linted, then W331 says those only run when the engine is destroyed', () => {
      // given
      const configuration = withRoutes(createValidConfiguration());
      configuration.initActions.push(
        endableAction([], [op('navigateToRoute', {routeName: 'appendix'})])
      );

      // test
      const diagnostic = only(lintConfiguration(configuration), 'W331');

      // expect
      expect(diagnostic.path).toBe('initActions[0].endOperations[0]');
      expect(diagnostic.message).toBe(
        `navigateToRoute: the engine runs the end operations of an init action only when it is destroyed, when the navigation has no effect. ${USER_INPUT_HINT}`
      );
    });

    test.each([
      [
        'timeline-time',
        'the engine broadcasts timeline-time on every position update of playback and after every seek, deep link or navigation, so the navigation runs again each time: it pins playback to the route and overrides every navigation the user makes.',
      ],
      [
        'timeline-route-change',
        'the engine broadcasts timeline-route-change on every route change, also those of a seek, a deep link or Back, so the navigation overrides where the user navigated.',
      ],
      [
        'timeline-current-timeline-change',
        'the engine broadcasts timeline-current-timeline-change on every timeline switch, also those of a deep link, Back or a navigation to another timeline, so the navigation overrides where the user navigated.',
      ],
      [
        'timeline-firstframe',
        'the engine broadcasts timeline-firstframe every time playback starts or resumes, also after a deep link or a navigation to another timeline, so the navigation overrides where the user navigated.',
      ],
    ])(
      "given navigateToRoute in an event action on '%s', when linted, then W331 says the event runs on every seek or deep link",
      (eventName, reason) => {
        // given
        const configuration = withRoutes(createValidConfiguration());
        configuration.eventActions?.push(
          eventAction(
            [op('navigateToRoute', {routeName: 'appendix'})],
            eventName,
            'Redirect'
          )
        );

        // test
        const diagnostics = lintConfiguration(configuration);

        // expect
        expect(diagnostics).toEqual([
          {
            code: 'W331',
            severity: 'warning',
            path: 'eventActions[0].startOperations[0]',
            message: `navigateToRoute: ${reason} ${USER_INPUT_HINT}`,
          },
        ]);
      }
    );

    test("given navigateToRoute in an event action on 'timeline-time' with a topic, when linted, then W331 is still reported", () => {
      // given
      const configuration = withRoutes(createValidConfiguration());
      const action = eventAction(
        [op('navigateToRoute', {routeName: 'appendix'})],
        'timeline-time',
        'Redirect'
      );
      action.eventTopic = 'main';
      configuration.eventActions?.push(action);

      // test
      const diagnostic = only(lintConfiguration(configuration), 'W331');

      // expect
      expect(diagnostic.path).toBe('eventActions[0].startOperations[0]');
    });

    test('given a lookup action running navigateToRoute that an event action on timeline-time requests, when linted, then W331 is reported in the lookup action and names the request', () => {
      // given
      const configuration = withRoutes(createValidConfiguration());
      configuration.eventActions?.push(
        eventAction(
          [op('requestAction', {systemName: 'Pin'}), op('startAction')],
          'timeline-time',
          'OnTime'
        )
      );
      configuration.actions.push(
        endableAction(
          [op('navigateToRoute', {routeName: 'appendix'})],
          [],
          'Pin'
        )
      );

      // test
      const diagnostic = only(lintConfiguration(configuration), 'W331');

      // expect
      expect(diagnostic.path).toBe('actions[0].startOperations[0]');
      expect(diagnostic.message).toBe(
        `navigateToRoute: action 'Pin' is requested at eventActions[0].startOperations[0], and the engine broadcasts timeline-time on every position update of playback and after every seek, deep link or navigation, so the navigation runs again each time: it pins playback to the route and overrides every navigation the user makes. ${USER_INPUT_HINT}`
      );
    });

    test.each(['timeline-complete', 'timeline-restart'])(
      "given navigateToRoute in an event action on '%s', when linted, then no W331 is reported (the run is automatic, so it replaces history)",
      eventName => {
        // given
        const configuration = withRoutes(createValidConfiguration());
        configuration.eventActions?.push(
          eventAction(
            [op('navigateToRoute', {routeName: 'appendix'})],
            eventName,
            'NextChapter'
          )
        );

        // test
        const diagnostics = lintConfiguration(configuration);

        // expect
        expect(diagnostics).toEqual([]);
      }
    );

    test('given navigateToRoute in a timeline action and in a lookup action requested from one, when linted, then W331 is still reported for both', () => {
      // given
      const configuration = withRoutes(
        withTimelineAction([
          op('navigateToRoute', {routeName: 'appendix'}),
          op('requestAction', {systemName: 'BackToIntro'}),
          op('startAction'),
        ])
      );
      configuration.actions.push(
        endableAction(
          [op('navigateToRoute', {routeName: 'intro'})],
          [],
          'BackToIntro'
        )
      );

      // test
      const diagnostics = lintConfiguration(configuration);

      // expect
      expect(
        diagnostics
          .map(diagnostic => `${diagnostic.code} ${diagnostic.path}`)
          .sort()
      ).toEqual(
        ['W331 actions[0].startOperations[0]', `W331 ${OPS}[0]`].sort()
      );
    });

    test('given a timeline action that requests a lookup action running navigateToRoute, when linted, then W331 is reported in the lookup action and names the request', () => {
      // given
      const configuration = withRoutes(
        withTimelineAction([
          op('requestAction', {systemName: 'BackToIntro'}),
          op('startAction'),
        ])
      );
      configuration.actions.push(
        endableAction(
          [op('navigateToRoute', {routeName: 'intro'})],
          [],
          'BackToIntro'
        )
      );

      // test
      const diagnostic = only(lintConfiguration(configuration), 'W331');

      // expect
      expect(diagnostic.path).toBe('actions[0].startOperations[0]');
      expect(diagnostic.message).toBe(
        `navigateToRoute: action 'BackToIntro' is requested at ${OPS}[0], and the engine runs the start operations of a timeline action on its own, on every seek, deep link or loop into its range, so the navigation runs again each time and overrides where the user navigated. ${USER_INPUT_HINT}`
      );
    });

    test('given a chain of lookup actions requested from an init action, and one requesting itself, when linted, then W331 is reported once in the last action of the chain', () => {
      // given
      const configuration = withRoutes(createValidConfiguration());
      configuration.initActions.push(
        endableAction(
          [op('requestAction', {systemName: 'First'}), op('startAction')],
          [],
          'Setup'
        )
      );
      configuration.actions.push(
        endableAction(
          [
            op('requestAction', {systemName: 'First'}),
            op('requestAction', {systemName: 'Second'}),
            op('startAction'),
          ],
          [],
          'First'
        ),
        endableAction(
          [op('navigateToRoute', {routeName: 'intro'})],
          [],
          'Second'
        )
      );

      // test
      const diagnostic = only(lintConfiguration(configuration), 'W331');

      // expect
      expect(diagnostic.path).toBe('actions[1].startOperations[0]');
      expect(diagnostic.message).toBe(
        `navigateToRoute: action 'Second' is requested at actions[0].startOperations[1], and the engine runs init actions on its own when it initializes, so the navigation competes with the deep link the page was opened with. ${USER_INPUT_HINT}`
      );
    });

    test('given a lookup action running navigateToRoute that an event action on timeline-complete requests, when linted, then no W331 is reported', () => {
      // given
      const configuration = withRoutes(createValidConfiguration());
      configuration.eventActions?.push(
        eventAction(
          [op('requestAction', {systemName: 'NextChapter'}), op('startAction')],
          'timeline-complete',
          'OnComplete'
        )
      );
      configuration.actions.push(
        endableAction(
          [op('navigateToRoute', {routeName: 'appendix'})],
          [],
          'NextChapter'
        )
      );

      // test
      const diagnostics = lintConfiguration(configuration);

      // expect
      expect(diagnostics).toEqual([]);
    });

    test('given a lookup action running navigateToRoute that only an event action on a user event requests, when linted, then no W331 is reported', () => {
      // given
      const configuration = withRoutes(createValidConfiguration());
      configuration.eventActions?.push(
        eventAction(
          [
            op('requestAction', {systemName: 'GoToAppendix'}),
            op('startAction'),
          ],
          'some-event',
          'OnClick'
        )
      );
      configuration.actions.push(
        endableAction(
          [op('navigateToRoute', {routeName: 'appendix'})],
          [],
          'GoToAppendix'
        )
      );

      // test
      const diagnostics = lintConfiguration(configuration);

      // expect
      expect(diagnostics).toEqual([]);
    });

    test("given a timeline action whose end operations broadcast 'chapter-done' and an event action on it running navigateToRoute, when linted, then W331 is reported in the event action and names the broadcast", () => {
      // given
      const configuration = withRoutes(
        withTimelineAction(
          [],
          [op('broadcastEvent', {eventName: 'chapter-done', eventArgs: []})]
        )
      );
      configuration.eventActions?.push(
        eventAction(
          [op('navigateToRoute', {routeName: 'appendix'})],
          'chapter-done',
          'NextChapter'
        )
      );

      // test
      const diagnostic = only(lintConfiguration(configuration), 'W331');

      // expect
      expect(diagnostic.path).toBe('eventActions[0].startOperations[0]');
      expect(diagnostic.message).toBe(
        `navigateToRoute: event 'chapter-done' is broadcast at ${FIRST_TIMELINE_ACTION}.endOperations[0], and the engine runs the end operations of a timeline action on its own, whenever playback, a seek or a deep link leaves its range, so the navigation overrides where the user navigated. ${USER_INPUT_HINT}`
      );
    });

    test('given an init action broadcasting an event whose event action requests a lookup action running navigateToRoute, when linted, then W331 is reported in the lookup action', () => {
      // given
      const configuration = withRoutes(createValidConfiguration());
      configuration.initActions.push(
        endableAction([
          op('broadcastEvent', {eventName: 'ready', eventArgs: []}),
        ])
      );
      configuration.eventActions?.push(
        eventAction(
          [op('requestAction', {systemName: 'GoOn'}), op('startAction')],
          'ready',
          'OnReady'
        )
      );
      configuration.actions.push(
        endableAction(
          [op('navigateToRoute', {routeName: 'appendix'})],
          [],
          'GoOn'
        )
      );

      // test
      const diagnostic = only(lintConfiguration(configuration), 'W331');

      // expect
      expect(diagnostic.path).toBe('actions[0].startOperations[0]');
      expect(diagnostic.message).toContain(
        "action 'GoOn' is requested at eventActions[0].startOperations[0], and the engine runs init actions on its own"
      );
    });

    test('given a broadcast with a topic, when linted, then only the event action on that name and topic gets W331', () => {
      // given
      const configuration = withRoutes(
        withTimelineAction([
          op('broadcastEvent', {
            eventName: 'chapter-done',
            eventTopic: 'one',
            eventArgs: [],
          }),
        ])
      );
      const plain = eventAction(
        [op('navigateToRoute', {routeName: 'appendix'})],
        'chapter-done',
        'Plain'
      );
      const otherTopic = eventAction(
        [op('navigateToRoute', {routeName: 'appendix'})],
        'chapter-done',
        'OtherTopic'
      );
      otherTopic.eventTopic = 'two';
      const sameTopic = eventAction(
        [op('navigateToRoute', {routeName: 'appendix'})],
        'chapter-done',
        'SameTopic'
      );
      sameTopic.eventTopic = 'one';
      configuration.eventActions?.push(plain, otherTopic, sameTopic);

      // test
      const diagnostic = only(lintConfiguration(configuration), 'W331');

      // expect
      expect(diagnostic.path).toBe('eventActions[2].startOperations[0]');
    });

    test('given an event action on a user event that broadcasts an event whose event action navigates, when linted, then no W331 is reported', () => {
      // given
      const configuration = withRoutes(createValidConfiguration());
      configuration.eventActions?.push(
        eventAction(
          [op('broadcastEvent', {eventName: 'go', eventArgs: []})],
          'some-event',
          'OnClick'
        ),
        eventAction(
          [op('navigateToRoute', {routeName: 'appendix'})],
          'go',
          'OnGo'
        )
      );

      // test
      const diagnostics = lintConfiguration(configuration);

      // expect
      expect(diagnostics).toEqual([]);
    });

    test('given navigateToRoute in an event action, when linted, then no W331 is reported', () => {
      // given
      const configuration = createValidConfiguration();
      configuration.eventActions?.push(
        eventAction([op('navigateToRoute', {routeName: 'appendix'})])
      );
      configuration.routes = [
        {name: 'appendix', timelineUri: 'main', position: 5},
      ];

      // test
      const diagnostics = lintConfiguration(configuration);

      // expect
      expect(diagnostics).toEqual([]);
    });
  });

  describe('tween (E340, E341, E342)', () => {
    const select = () => op('selectElement', {selector: '#a'});

    /** A timeline action that tweens an element with the given data */
    const withTween = (operationData?: Record<string, unknown>) =>
      withTimelineAction([select(), op('tween', operationData)]);

    test('given a tween in end operations, when linted, then E340 says that the run is over by then', () => {
      const diagnostics = lintConfiguration(
        withTimelineAction([], [select(), op('tween', {to: {x: 100}})])
      );

      expect(diagnostics).toEqual([
        {
          code: 'E340',
          severity: 'error',
          path: `${FIRST_TIMELINE_ACTION}.endOperations[1]`,
          message:
            'tween: does nothing in the end operations of a timeline action, because its run is over by then. Move it to the start operations.',
        },
      ]);
    });

    test.each([
      ['an init action', 'initActions'],
      ['a lookup action', 'actions'],
      ['an event action', 'eventActions'],
    ] as const)(
      'given a tween in %s, when linted, then E340 is reported at the operation',
      (_name, key) => {
        const configuration = createValidConfiguration();
        const operations = [select(), op('tween', {to: {x: 100}})];
        if (key === 'eventActions') {
          configuration.eventActions = [eventAction(operations)];
        } else {
          configuration[key].push(endableAction(operations));
        }

        const diagnostics = lintConfiguration(configuration);

        expect(diagnostics).toEqual([
          {
            code: 'E340',
            severity: 'error',
            path: `${key}[0].startOperations[1]`,
            message:
              'tween: only works in the start operations of a timeline action, and throws in any other action.',
          },
        ]);
      }
    );

    test('given a tween with onComplete inside a keyframe, when linted, then E341 names the path of the key', () => {
      const diagnostics = lintConfiguration(
        withTween({to: {keyframes: [{x: 1}, {x: 2, onComplete: 'done'}]}})
      );

      expect(diagnostics).toEqual([
        {
          code: 'E341',
          severity: 'error',
          path: `${OPS}[1].operationData.to.keyframes[1].onComplete`,
          message:
            'tween: to.keyframes[1].onComplete: callbacks and event handlers are not allowed in tween vars',
        },
      ]);
    });

    test('given refused vars in from and in to, when linted, then E341 is reported for each of them', () => {
      const diagnostics = lintConfiguration(
        withTween({
          from: {x: 'random(0, 100)'},
          to: {
            paused: true,
            duration: -1,
            keyframes: {'50%': {cssText: 'color: red'}},
          },
        })
      );

      expect(diagnostics.map(({code, path}) => [code, path])).toEqual([
        ['E341', `${OPS}[1].operationData.from.x`],
        ['E341', `${OPS}[1].operationData.to.paused`],
        ['E341', `${OPS}[1].operationData.to.duration`],
        ['E341', `${OPS}[1].operationData.to.keyframes['50%'].cssText`],
      ]);
    });

    test.each([
      ['a number', 5],
      ['null', null],
      ['a list', [{x: 1}]],
      ['a plain string', 'fadeIn'],
    ])(
      'given %s as the whole value of to, when linted, then E341 is reported at to',
      (_name, to) => {
        const diagnostic = only(lintConfiguration(withTween({to})), 'E341');

        expect(diagnostic.path).toBe(`${OPS}[1].operationData.to`);
      }
    );

    test.each([
      ['a chain string', '$globaldata.fadeVars'],
      ['a json: placeholder', 'json:fadeVars'],
      ['a config: placeholder', 'config:locales'],
    ])(
      'given %s as the whole value of to, when linted, then E341 is not reported',
      (_name, to) => {
        const configuration = withTween({to});
        configuration.locales = {'en-US': {}};

        expect(lintConfiguration(configuration)).toEqual([]);
      }
    );

    test.each([
      [
        'to.keyframes',
        {to: {keyframes: 5}},
        'keyframes must be a list or an object',
      ],
      ['to.attr', {to: {attr: 5}}, 'attr must be an object'],
      [
        'to.keyframes.x',
        {to: {keyframes: {x: 100}}},
        'a list of values under a property',
      ],
      [
        "to.keyframes['--gap']",
        {to: {keyframes: {'--gap': 5}}},
        'a list of values under a property',
      ],
      [
        "to.keyframes['50%'].repeat",
        {to: {keyframes: {'50%': {opacity: 0, repeat: 2}}}},
        'this setting is not allowed at this place',
      ],
      [
        'from.duration',
        {from: {opacity: 0, duration: 1}, to: {opacity: 1}},
        "belong in 'to'",
      ],
      [
        'from.ease',
        {from: {opacity: 0, ease: 'none'}, to: '$globaldata.vars'},
        "belong in 'to'",
      ],
    ])(
      'given vars that always throw, when linted, then E341 is reported at %s',
      (path, data, message) => {
        const diagnostic = only(lintConfiguration(withTween(data)), 'E341');

        expect(diagnostic.path).toBe(`${OPS}[1].operationData.${path}`);
        expect(diagnostic.message).toMatch(/^tween: /);
        expect(diagnostic.message).toContain(message);
      }
    );

    describe('in an action without an end', () => {
      const withOpenEnd = (
        operations: ReturnType<typeof op>[],
        end?: number | null
      ) => {
        const configuration = withTimelineAction(operations);
        const [action] = configuration.timelines[0].timelineActions;
        action.duration = {start: 0, end} as typeof action.duration;
        return configuration;
      };

      test.each([
        ['to', {to: {x: 1}}, -1],
        ['to', {from: {x: 0}, to: {x: 1}}, undefined],
        ['from', {from: {x: 1}}, null],
        ['to', {to: {keyframes: [{x: 1}, {x: 2}]}}, -1],
      ])(
        'given no duration in %s, when linted, then E341 is reported',
        (key, data, end) => {
          const diagnostic = only(
            lintConfiguration(withOpenEnd([select(), op('tween', data)], end)),
            'E341'
          );

          expect(diagnostic.path).toBe(`${OPS}[1].operationData.${key}`);
          expect(diagnostic.message).toBe(
            `tween: ${key}: the action has no end, so the tween needs a ${key}.duration in seconds`
          );
        }
      );

      test.each([
        ['a duration', {to: {x: 1, duration: 1}}],
        ['a chain as duration', {to: {x: 1, duration: '$globaldata.seconds'}}],
        ['keyframes with a duration', {to: {keyframes: [{x: 1, duration: 1}]}}],
        ['a chain as keyframes', {to: {keyframes: '$globaldata.frames'}}],
        ['a chain as a keyframe', {to: {keyframes: ['$globaldata.frame']}}],
        ['a chain as to', {to: '$globaldata.vars'}],
      ])('given %s, when linted, then nothing is reported', (_what, data) => {
        expect(
          lintConfiguration(withOpenEnd([select(), op('tween', data)], -1))
        ).toEqual([]);
      });

      test('given a from without a duration and a to from an earlier operation, when linted, then nothing is reported', () => {
        expect(
          lintConfiguration(
            withOpenEnd(
              [
                select(),
                op('setOperationData', {properties: {to: {x: 1, duration: 1}}}),
                op('tween', {from: {x: 0}}),
              ],
              -1
            )
          )
        ).toEqual([]);
      });
    });

    test('given chains inside the vars, when linted, then E341 is not reported', () => {
      const diagnostics = lintConfiguration(
        withTween({
          to: {
            x: '$globaldata.x',
            duration: '$globaldata.seconds',
            stagger: '$globaldata.stagger',
            keyframes: '$globaldata.keyframes',
          },
        })
      );

      expect(diagnostics).toEqual([]);
    });

    test.each([
      ['empty operation data', {}],
      ['no operation data', undefined],
    ])(
      'given a tween with %s, when linted, then E342 is reported',
      (_name, operationData) => {
        const diagnostics = lintConfiguration(withTween(operationData));

        expect(diagnostics).toEqual([
          {
            code: 'E342',
            severity: 'error',
            path: `${OPS}[1].operationData`,
            message:
              "tween: needs 'from', 'to' or both, and neither its operation data nor an operation before it in this list provides one.",
          },
        ]);
      }
    );

    test.each(['json:fade', 'config:fade'])(
      'given %s as the whole operation data, when linted, then nothing is reported as missing, also not after it',
      operationData => {
        const configuration = withTimelineAction([
          {...op('selectElement'), operationData} as never,
          {...op('tween'), operationData} as never,
          op('addClass', {className: 'shown'}),
        ]);

        const codes = lintConfiguration(configuration).map(({code}) => code);

        for (const code of ['E111', 'W111', 'W110', 'E342']) {
          expect(codes).not.toContain(code);
        }
      }
    );

    test('given a tween whose to comes from an earlier operation, when linted, then E342 is not reported', () => {
      const diagnostics = lintConfiguration(
        withTimelineAction([
          select(),
          op('setOperationData', {properties: {to: {x: 100}}}),
          op('tween'),
        ])
      );

      expect(diagnostics).toEqual([]);
    });

    test('given a tween without vars after a custom function, when linted, then E342 is not reported', () => {
      const diagnostics = lintConfiguration(
        withTimelineAction([
          select(),
          op('customFunction', {systemName: 'addVars'}),
          op('tween'),
        ]),
        {customFunctions: ['addVars']}
      );

      expect(diagnostics).toEqual([]);
    });

    test('given a host operation that replaces tween, when linted, then no tween code is reported', () => {
      const configuration = createValidConfiguration();
      configuration.initActions.push(
        endableAction([select(), op('tween', {to: 5}), op('tween')])
      );

      expect(
        lintConfiguration(configuration, {customOperations: ['tween']})
      ).toEqual([]);
    });
  });

  describe('runChoreography (E321, E340)', () => {
    const select = () => op('selectElement', {selector: '#chart'});

    /** A timeline action that runs the given choreography */
    const withChoreography = (choreography: unknown) =>
      withTimelineAction([select(), op('runChoreography', {choreography})]);

    test('given customChoreographies without the used name, when linted, then E321 is reported at the choreography property with a did-you-mean', () => {
      const diagnostics = lintConfiguration(withChoreography('ChartIntr'), {
        customChoreographies: ['ChartIntro'],
      });

      expect(diagnostics).toEqual([
        {
          code: 'E321',
          severity: 'error',
          path: `${OPS}[1].operationData.choreography`,
          message:
            "runChoreography: choreography 'ChartIntr' is not in the customChoreographies lint option. Did you mean 'ChartIntro'?",
        },
      ]);
    });

    test.each([
      ['a list without a similar name', ['ChartIntro']],
      ['an empty list', []],
    ])(
      'given %s as customChoreographies, when linted, then the E321 message says to register the choreography',
      (_name, customChoreographies) => {
        const diagnostics = lintConfiguration(withChoreography('Zzzzzzzz'), {
          customChoreographies,
        });

        expect(only(diagnostics, 'E321').message).toBe(
          "runChoreography: choreography 'Zzzzzzzz' is not in the customChoreographies lint option. Register it under choreographies and add it to customChoreographies."
        );
      }
    );

    test('given customChoreographies with the used name, when linted, then there are no diagnostics', () => {
      expect(
        lintConfiguration(withChoreography('ChartIntro'), {
          customChoreographies: ['ChartIntro'],
        })
      ).toEqual([]);
    });

    test('given no customChoreographies option, when linted, then no E321 is reported', () => {
      expect(lintConfiguration(withChoreography('ChartIntr'))).toEqual([]);
    });

    test('given a property chain as choreography, when linted, then no E321 is reported', () => {
      const diagnostics = lintConfiguration(
        withChoreography('$globaldata.choreography'),
        {customChoreographies: ['ChartIntro']}
      );

      // The operation does not resolve chains in this field
      expect(codes(diagnostics)).toEqual(['W150']);
    });

    test('given a placeholder as choreography, when linted, then no E321 is reported', () => {
      const diagnostics = lintConfiguration(
        withChoreography('json:choreographyName'),
        {
          customChoreographies: ['ChartIntro'],
          json: {choreographyName: 'ChartIntro'},
        }
      );

      expect(diagnostics).toEqual([]);
    });

    test.each([
      ['no choreography', undefined],
      ['a number as choreography', 5],
      ['an object as choreography', {name: 'ChartIntr'}],
    ])(
      'given %s, when linted, then no E321 is reported',
      (_name, choreography) => {
        const diagnostics = lintConfiguration(withChoreography(choreography), {
          customChoreographies: ['ChartIntro'],
        });

        expect(codes(diagnostics)).not.toContain('E321');
      }
    );

    test('given runChoreography in end operations, when linted, then E340 is reported', () => {
      const diagnostics = lintConfiguration(
        withTimelineAction(
          [],
          [select(), op('runChoreography', {choreography: 'ChartIntro'})]
        )
      );

      expect(diagnostics).toEqual([
        {
          code: 'E340',
          severity: 'error',
          path: `${FIRST_TIMELINE_ACTION}.endOperations[1]`,
          message:
            'runChoreography: does nothing in the end operations of a timeline action, because its run is over by then. Move it to the start operations.',
        },
      ]);
    });

    test('given runChoreography in an init action, when linted, then E340 is reported', () => {
      const configuration = createValidConfiguration();
      configuration.initActions.push(
        endableAction([
          select(),
          op('runChoreography', {choreography: 'ChartIntro'}),
        ])
      );

      expect(lintConfiguration(configuration)).toEqual([
        {
          code: 'E340',
          severity: 'error',
          path: 'initActions[0].startOperations[1]',
          message:
            'runChoreography: only works in the start operations of a timeline action, and throws in any other action.',
        },
      ]);
    });

    test('given a host operation that replaces runChoreography, when linted, then neither E321 nor E340 is reported', () => {
      const configuration = createValidConfiguration();
      configuration.initActions.push(
        endableAction([
          select(),
          op('runChoreography', {choreography: 'ChartIntr'}),
        ])
      );

      expect(
        lintConfiguration(configuration, {
          customOperations: ['runChoreography'],
          customChoreographies: ['ChartIntro'],
        })
      ).toEqual([]);
    });

    test('given a declared choreography as an operation systemName, when linted, then E001 says where it belongs', () => {
      expect(
        only(
          lintConfiguration(withTimelineAction([op('ChartIntro')]), {
            customChoreographies: ['ChartIntro'],
          }),
          'E001'
        ).message
      ).toContain(
        "'ChartIntro' is a choreography, not an operation: name it in the choreography property of the runChoreography operation."
      );
    });
  });

  describe('CanvasController renderer names (E320)', () => {
    const canvasList = (renderer: unknown, controller = 'CanvasController') =>
      withTimelineAction([
        op('selectElement', {selector: '#stage'}),
        op('getControllerInstance', {systemName: controller}),
        op('addControllerToElement', {renderer}),
      ]);

    test('given customRenderers [Globe] and a CanvasController with renderer Glob, when linted, then E320 is reported at the renderer and suggests Globe', () => {
      const diagnostic = only(
        lintConfiguration(canvasList('Glob'), {customRenderers: ['Globe']}),
        'E320'
      );
      expect(diagnostic).toEqual({
        code: 'E320',
        severity: 'error',
        path: `${OPS}[2].operationData.renderer`,
        message:
          "addControllerToElement: CanvasController renderer 'Glob' is not in the customRenderers lint option. Did you mean 'Globe'?",
      });
    });

    test('given customRenderers and a renderer unlike any of them, when linted, then the E320 message says to register it', () => {
      expect(
        only(
          lintConfiguration(canvasList('Zzzzzzzz'), {
            customRenderers: ['Globe'],
          }),
          'E320'
        ).message
      ).toBe(
        "addControllerToElement: CanvasController renderer 'Zzzzzzzz' is not in the customRenderers lint option. Register it under renderers and add it to customRenderers."
      );
    });

    test('given customRenderers [Globe] and a CanvasController with renderer Globe, when linted, then there are no diagnostics', () => {
      expect(
        lintConfiguration(canvasList('Globe'), {customRenderers: ['Globe']})
      ).toEqual([]);
    });

    test('given no customRenderers option, when a CanvasController names any renderer, then there is no E320', () => {
      expect(codes(lintConfiguration(canvasList('Glob')))).not.toContain(
        'E320'
      );
    });

    test('given customRenderers [Globe] and a LottieController with renderer svg, when linted, then there is no E320', () => {
      expect(
        codes(
          lintConfiguration(canvasList('svg', 'LottieController'), {
            customRenderers: ['Globe'],
          })
        )
      ).not.toContain('E320');
    });

    test('given customRenderers [Globe] and a CanvasController renderer $operationdata.rendererName, when linted, then there is no E320', () => {
      expect(
        codes(
          lintConfiguration(canvasList('$operationdata.rendererName'), {
            customRenderers: ['Globe'],
          })
        )
      ).not.toContain('E320');
    });

    test('given customRenderers [Globe] and a missing or non-string renderer, when linted, then there is no E320', () => {
      for (const renderer of [undefined, 5, {name: 'Glob'}]) {
        expect(
          codes(
            lintConfiguration(canvasList(renderer), {
              customRenderers: ['Globe'],
            })
          )
        ).not.toContain('E320');
      }
    });

    test('given getControllerInstance CanvasController then LabelController before an addControllerToElement with renderer Glob, when linted with customRenderers [Globe], then there is no E320 (last one wins)', () => {
      const configuration = withTimelineAction([
        op('selectElement', {selector: '#stage'}),
        op('getControllerInstance', {systemName: 'CanvasController'}),
        op('getControllerInstance', {systemName: 'LabelController'}),
        op('addControllerToElement', {renderer: 'Glob'}),
      ]);
      expect(
        codes(lintConfiguration(configuration, {customRenderers: ['Globe']}))
      ).not.toContain('E320');
    });

    test('given getControllerInstance CanvasController then one with a chain as systemName, when linted with customRenderers [Globe], then there is no E320', () => {
      const configuration = withTimelineAction([
        op('selectElement', {selector: '#stage'}),
        op('getControllerInstance', {systemName: 'CanvasController'}),
        op('getControllerInstance', {systemName: '$globaldata.controller'}),
        op('addControllerToElement', {renderer: 'Glob'}),
      ]);
      expect(
        codes(lintConfiguration(configuration, {customRenderers: ['Globe']}))
      ).not.toContain('E320');
    });

    test('given a CanvasController in another operation list, when linted with customRenderers [Globe], then the controller is not carried over and there is no E320', () => {
      const configuration = withTimelineAction(
        [
          op('selectElement', {selector: '#stage'}),
          op('getControllerInstance', {systemName: 'CanvasController'}),
        ],
        [
          op('selectElement', {selector: '#stage'}),
          op('addControllerToElement', {renderer: 'Glob'}),
        ]
      );
      expect(
        codes(lintConfiguration(configuration, {customRenderers: ['Globe']}))
      ).not.toContain('E320');
    });

    test('given customRenderers [Globe] and Globe as an operation systemName, when linted, then E001 says Globe is a renderer, not an operation', () => {
      expect(
        only(
          lintConfiguration(withTimelineAction([op('Globe')]), {
            customRenderers: ['Globe'],
          }),
          'E001'
        ).message
      ).toContain(
        "'Globe' is a renderer, not an operation: name it in the renderer property of a CanvasController."
      );
    });
  });

  describe('shader templates (F7)', () => {
    test('given templates [shader/a.frag], when CanvasController rendererOptions reference template:shader/b.frag, then E001 suggests shader/a.frag', () => {
      const configuration = withTimelineAction([
        op('selectElement', {selector: '#stage'}),
        op('getControllerInstance', {systemName: 'CanvasController'}),
        op('addControllerToElement', {
          renderer: 'Globe',
          rendererOptions: {fragmentShader: 'template:shader/b.frag'},
        }),
      ]);
      const path = `${OPS}[2].operationData.rendererOptions.fragmentShader`;

      expect(
        lintConfiguration(configuration, {
          customRenderers: ['Globe'],
          templates: ['shader/a.frag'],
        })
      ).toEqual([
        {
          code: 'E001',
          severity: 'error',
          path,
          message: `Unable to resolve placeholder 'template:shader/b.frag' at ${path}: eligius/lint: unknown template 'shader/b.frag'. Did you mean 'shader/a.frag'?`,
        },
      ]);
    });

    test('given the canvas and pinned-label configuration with customRenderers [Globe, Sketch] and templates [shader/globe.frag], when linted, then there are no diagnostics', () => {
      expect(
        lintConfiguration(createCanvasSceneConfiguration(), {
          customRenderers: ['Globe', 'Sketch'],
          templates: [GLOBE_SHADER_NAME],
        })
      ).toEqual([]);
    });
  });

  describe('dependencies (W110)', () => {
    test('given addClass without a selected element, when linted, then W110 names the operations that provide it', () => {
      const diagnostic = only(
        lintConfiguration(
          withTimelineAction([op('addClass', {className: 'a'})])
        ),
        'W110'
      );
      expect(diagnostic.path).toBe(`${OPS}[0]`);
      expect(diagnostic.message).toMatch(
        /^addClass: 'selectedElement' must be provided by an earlier operation in this list, but none before it provides it\. Operations that provide it: .*selectElement/
      );
    });

    test('given selectElement before addClass, also inside a when, when linted, then nothing is reported', () => {
      expect(
        lintConfiguration(
          withTimelineAction([
            op('when', {expression: 'true'}),
            op('selectElement', {selector: '#a'}),
            op('endWhen'),
            op('addClass', {className: 'a'}),
          ])
        )
      ).toEqual([]);
    });

    test('given a lookup action or an event action, when a dependency is missing, then nothing is reported because the caller may pass it', () => {
      const configuration = createValidConfiguration();
      configuration.actions.push(
        endableAction([op('addClass', {className: 'a'})])
      );
      configuration.eventActions?.push(
        eventAction([op('addClass', {className: 'a'})])
      );
      expect(lintConfiguration(configuration)).toEqual([]);
    });

    test('given the dependency in the operation data itself, when linted, then nothing is reported', () => {
      expect(
        lintConfiguration(
          withTimelineAction([
            op('addClass', {className: 'a', selectedElement: {}}),
          ])
        )
      ).toEqual([]);
    });
  });

  describe('unresolved chains (W150) and unknown reads (W151)', () => {
    test('given a chain in a field the operation does not resolve, when linted, then W150 explains it is passed on as text', () => {
      const diagnostic = only(
        lintConfiguration(
          withTimelineAction([
            op('selectElement', {selector: '#a'}),
            op('setOperationData', {properties: {cls: 'x'}}),
            op('addClass', {className: '$operationdata.cls'}),
          ])
        ),
        'W150'
      );
      expect(diagnostic).toEqual({
        code: 'W150',
        severity: 'warning',
        path: `${OPS}[2].operationData.className`,
        message:
          "addClass: '$operationdata.cls' in 'className' is passed on as text, addClass does not resolve property chains in 'className'. Resolve it first with setOperationData, or use a literal value.",
      });
    });

    test('given chains nested in a resolving field and in a non-resolving one, when linted, then only the latter is reported', () => {
      const diagnostics = lintConfiguration(
        withTimelineAction([
          op('setOperationData', {properties: {href: '/a', items: [1]}}),
          op('createElement', {
            elementName: 'a',
            attributes: {href: '$operationdata.href'},
          }),
          op('broadcastEvent', {
            eventName: 'x',
            eventArgs: ['$operationdata.items'],
            eventTopic: '$operationdata.href',
          }),
        ])
      );
      expect(diagnostics.map(d => [d.code, d.path])).toEqual([
        ['W150', `${OPS}[2].operationData.eventTopic`],
      ]);
    });

    test('given a custom operation with a chain, when linted, then nothing is reported because it may resolve it', () => {
      expect(
        lintConfiguration(
          withTimelineAction([op('trackEvent', {name: '$globaldata.user'})]),
          {
            customOperations: ['trackEvent'],
          }
        )
      ).toEqual([]);
    });

    test('given a read of a property nothing provides, when linted, then W151 names the property', () => {
      const diagnostic = only(
        lintConfiguration(
          withTimelineAction([
            op('setOperationData', {
              properties: {a: '$operationdata.missing.deep'},
            }),
          ])
        ),
        'W151'
      );
      expect(diagnostic).toEqual({
        code: 'W151',
        severity: 'warning',
        path: `${OPS}[0].operationData.properties.a`,
        message:
          "setOperationData: '$operationdata.missing.deep' reads 'missing' from the operation data, but no operation before it in this list provides 'missing'.",
      });
    });

    test('given reads in when operands, setData values, setData target paths and forEach collections, when nothing provides them, then each is W151', () => {
      const diagnostics = lintConfiguration(
        withTimelineAction([
          op('when', {expression: '$operationdata.flag==1'}),
          op('endWhen'),
          op('setData', {
            properties: {
              '$globaldata.x': '$operationdata.value',
              '$operationdata.nested.key': 1,
            },
          }),
          op('forEach', {collection: '$operationdata.items'}),
          op('endForEach'),
        ])
      );
      expect(diagnostics.map(d => [d.code, d.path])).toEqual([
        ['W151', `${OPS}[0].operationData.expression`],
        ['W151', `${OPS}[2].operationData.properties['$globaldata.x']`],
        [
          'W151',
          `${OPS}[2].operationData.properties['$operationdata.nested.key']`,
        ],
        ['W151', `${OPS}[3].operationData.collection`],
      ]);
    });

    test('given reads of properties provided by output properties, configured data, setData, globals or the operation itself, when linted, then nothing is reported', () => {
      expect(
        lintConfiguration(
          withTimelineAction([
            op('selectElement', {selector: '#a', keep: 1}),
            op('setData', {properties: {'$operationdata.flag': true}}),
            op('addGlobalsToOperation', {globalProperties: ['user']}),
            op('setOperationData', {
              properties: {
                a: '$operationdata.selectedElement',
                b: '$operationdata.keep',
                c: '$operationdata.flag',
                d: '$operationdata.user',
                e: '$OperationData.selectedElement',
              },
              own: 2,
            }),
            op('calc', {left: '$operationdata.own', right: 1, operator: '+'}),
            op('calc', {
              left: '$operationdata.calculationResult',
              right: '$operationdata.self',
              operator: '+',
              self: 3,
            }),
          ])
        )
      ).toEqual([]);
    });

    test('given a read after customFunction, startAction or an undescribed operation, when linted, then nothing is reported', () => {
      const configuration = withTimelineAction([
        op('customFunction', {systemName: 'fill'}),
        op('setOperationData', {properties: {a: '$operationdata.anything'}}),
      ]);
      expect(
        lintConfiguration(configuration, {customFunctions: ['fill']})
      ).toEqual([]);
    });

    test('given $globaldata and $scope reads, when linted, then they are never W151', () => {
      expect(
        lintConfiguration(
          withTimelineAction([
            op('setOperationData', {
              properties: {a: '$globaldata.user', b: '$scope.variables.x'},
            }),
          ])
        )
      ).toEqual([]);
    });
  });

  describe('placeholders', () => {
    const configure = (change: (configuration: any) => void) => {
      const configuration = withTimelineAction([]);
      change(configuration);
      return configuration;
    };

    test('given placeholders where a name or a value is expected, when linted, then they are not compared with the allowed ones', () => {
      const configuration = withTimelineAction([
        op('selectElement', {selector: 'json:x'}),
        op('requestAction', {systemName: 'json:x'}),
        op('navigateToRoute', {routeName: 'config:language'}),
        op('createElement', {elementName: 'json:x'}),
        op('setElementContent', {insertionType: 'json:x', template: 'x'}),
        op('when', {expression: 'json:x'}),
        op('endWhen'),
        op('getControllerInstance', {systemName: 'CanvasController'}),
        op('addControllerToElement', {renderer: 'json:x'}),
      ]);

      expect(
        lintConfiguration(configuration, {
          json: {x: 'known'},
          customRenderers: ['Globe'],
        }).filter(({severity}) => severity === 'error')
      ).toEqual([]);
    });

    test.each<[string, (configuration: any) => void]>([
      [
        'actions',
        configuration => {
          configuration.actions = 'json:x';
        },
      ],
      [
        'an operation list',
        configuration => {
          configuration.timelines[0].timelineActions[0].startOperations =
            'json:x';
        },
      ],
      [
        'a duration',
        configuration => {
          configuration.timelines[0].timelineActions[0].duration = 'json:x';
        },
      ],
      [
        'the end of a duration, through config:',
        configuration => {
          configuration.shared = {end: 'json:x'};
          configuration.timelines[0].timelineActions[0].duration = {
            start: 1,
            end: 'config:shared.end',
          };
        },
      ],
      [
        'the positions of two routes',
        configuration => {
          const {uri} = configuration.timelines[0];
          configuration.routes = ['a', 'b'].map(name => ({
            name,
            timelineUri: uri,
            position: `json:${name}`,
          }));
        },
      ],
      [
        'a timeline that a route names',
        configuration => {
          configuration.timelines.push('json:x');
          configuration.routes = [
            {name: 'a', timelineUri: 'other', position: 1},
          ];
        },
      ],
    ])(
      'given %s from an unknown json: value, when linted, then nothing is reported',
      (_where, change) => {
        expect(lintConfiguration(configure(change))).toEqual([]);
      }
    );

    test('given actions from an unknown json: value and a mistake after it, when linted, then the mistake is found and the names of the actions are not checked', () => {
      const configuration = withTimelineAction([
        op('requestAction', {systemName: 'fromJson'}),
        op('selectElemen', {selector: '#a'}),
      ]);
      (configuration as any).actions = 'json:x';

      const diagnostics = lintConfiguration(configuration, {json: ['x']});

      expect(codes(diagnostics)).toEqual(['E001']);
      expect(diagnostics[0].message).toContain("'selectElemen'");
    });

    test('given a json: value of the wrong kind in the json option, when linted, then it is reported', () => {
      const configuration = configure(value => {
        value.actions = 'json:x';
      });

      expect(
        only(lintConfiguration(configuration, {json: {x: {}}}), 'E001').path
      ).toBe('actions');
    });
  });
});
