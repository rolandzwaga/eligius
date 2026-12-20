import fs from 'node:fs';
import path from 'node:path';
import {PinnedLabelController as pinnedLabelControllerMetadata} from '@controllers/metadata/pinned-label-controller.ts';
import {
  type IPinnedLabelControllerOperationData,
  PinnedLabelController,
} from '@controllers/pinned-label-controller.ts';
import type {
  IProjectedPoint,
  IProjectionTarget,
  TProjectionAnchor,
} from '@controllers/types.ts';
import {Eventbus} from '@eventbus/eventbus.ts';
import type {IEventbus} from '@eventbus/types.ts';
import {addControllerToElement} from '@operation/add-controller-to-element.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {applyOperation} from '@util/apply-operation.ts';
import $ from 'jquery';
import {beforeEach, describe, expect, test, vi} from 'vitest';

// The jsonschema directory is gitignored (output of `npm run generate-schema`),
// so the schema check is skipped when it has not been generated.
const addControllerToElementSchemaPath = path.resolve(
  process.cwd(),
  'jsonschema',
  'operations',
  'add-controller-to-element.json'
);
const schemaExists = fs.existsSync(addControllerToElementSchemaPath);

function createOperationData(
  overrides: Record<string, unknown> = {}
): IPinnedLabelControllerOperationData {
  return {
    selectedElement: $('#label'),
    target: 'globe',
    anchor: [1, 2, 3],
    ...overrides,
  } as IPinnedLabelControllerOperationData;
}

type TProject = (anchor: TProjectionAnchor, out: IProjectedPoint) => boolean;

interface ITestProjectionTarget extends IProjectionTarget {
  projectionVersion: number;
  project: ReturnType<typeof vi.fn<TProject>>;
}

/**
 * A hand-made projection target, as a CanvasController registers one. Its
 * element defaults to `#stage`, which contains `#label`.
 */
function createProjectionTarget(
  project: TProject,
  element: Element = document.getElementById('stage') as HTMLElement
): ITestProjectionTarget {
  return {
    element,
    projectionVersion: 1,
    setParameter: vi.fn(),
    project: vi.fn<TProject>(project),
  };
}

/** Writes a fixed point and returns true. */
function projectTo(x: number, y: number, visible = true): TProject {
  return (_anchor, out) => {
    out.x = x;
    out.y = y;
    out.visible = visible;
    return true;
  };
}

/**
 * Attaches a PinnedLabelController to `#label` with the given data overrides
 * and returns everything a placement spec needs.
 */
function attachLabel(
  overrides: Record<string, unknown> = {},
  eventbus: IEventbus = new Eventbus()
) {
  const services = createMockServices();
  const controller = new PinnedLabelController();
  controller.init(createOperationData(overrides));
  controller.attach(eventbus, services);
  const element = document.getElementById('label') as HTMLElement;
  return {controller, services, eventbus, element};
}

/** Counts writes to `style.transform` of one element. */
function spyOnTransformWrites(element: HTMLElement): {count: () => number} {
  const {style} = element;
  let count = 0;
  let value = style.transform;
  Object.defineProperty(style, 'transform', {
    configurable: true,
    get: () => value,
    set: (next: string) => {
      count++;
      value = next;
    },
  });
  return {count: () => count};
}

describe('PinnedLabelController', () => {
  beforeEach(() => {
    document.body.innerHTML =
      '<div id="stage"><div id="label">Original</div></div>';
  });

  describe('metadata', () => {
    test('given the generated metadata PinnedLabelController(), then its properties are target, anchor and translationKey in that order with their types, and selectedElement is the dependent property', () => {
      // given
      const metadata = pinnedLabelControllerMetadata();

      // expect
      expect(Object.keys(metadata.properties ?? {})).toEqual([
        'target',
        'anchor',
        'translationKey',
      ]);
      expect(metadata.properties?.target).toEqual({
        type: 'ParameterType:string',
        required: true,
      });
      expect(metadata.properties?.anchor).toEqual({
        type: 'ParameterType:array|ParameterType:string',
        required: true,
      });
      expect(metadata.properties?.translationKey).toEqual({
        type: 'ParameterType:labelId',
      });
      expect(metadata.dependentProperties).toEqual(['selectedElement']);
    });

    test('given the class, then its configurationKeys are the metadata property names and its name is PinnedLabelController', () => {
      expect([...PinnedLabelController.configurationKeys]).toEqual([
        'target',
        'anchor',
        'translationKey',
      ]);
      expect(new PinnedLabelController().name).toBe('PinnedLabelController');
    });

    test.skipIf(!schemaExists)(
      'given the generated addControllerToElement schema, then its operationData allows additional properties, so the anchor union needs no schema change',
      () => {
        // given
        const schema = JSON.parse(
          fs.readFileSync(addControllerToElementSchemaPath, {encoding: 'utf-8'})
        ) as {properties: {operationData: {additionalProperties: unknown}}};

        // expect
        expect(schema.properties.operationData.additionalProperties).toBe(true);
      }
    );
  });

  describe('init', () => {
    test.each([
      ['a point', [1, 2, 3]],
      ['a named anchor', 'ISS'],
    ])(
      'given %s as anchor, when init runs, then it accepts',
      (_label, anchor) => {
        // given
        const controller = new PinnedLabelController();

        // test + expect
        expect(() =>
          controller.init(createOperationData({anchor}))
        ).not.toThrow();
        expect(controller.operationData?.anchor).toEqual(anchor);
      }
    );

    test('given an array anchor, when init runs, then it is stored as a frozen copy', () => {
      // given
      const controller = new PinnedLabelController();
      const anchor = [1, 2, 3];
      const operationData = createOperationData({anchor});

      // test
      controller.init(operationData);
      anchor[0] = 9;

      // expect
      const stored = controller.operationData?.anchor;
      expect(stored).toEqual([1, 2, 3]);
      expect(stored).not.toBe(anchor);
      expect(Object.isFrozen(stored)).toBe(true);
      expect(controller.operationData).not.toBe(operationData);
    });

    test.each([
      ['[]', []],
      ["[1, 'a']", [1, 'a']],
      ['[NaN]', [Number.NaN]],
      ['[Infinity]', [Number.POSITIVE_INFINITY]],
      ["''", ''],
      ['5', 5],
      ['undefined', undefined],
    ])(
      'given anchor %s, when init runs, then it throws naming anchor',
      (_label, anchor) => {
        // given
        const controller = new PinnedLabelController();

        // test + expect
        expect(() => controller.init(createOperationData({anchor}))).toThrow(
          /^PinnedLabelController: anchor /
        );
      }
    );

    test.each([
      ['missing', undefined],
      ['empty', ''],
      ['a number', 5],
    ])(
      'given a target that is %s, when init runs, then it throws naming target',
      (_label, target) => {
        // given
        const controller = new PinnedLabelController();

        // test + expect
        expect(() => controller.init(createOperationData({target}))).toThrow(
          /^PinnedLabelController: target /
        );
      }
    );
  });

  describe('addControllerToElement', () => {
    test('given valid data, when addControllerToElement runs, then the returned operation data no longer has target, anchor or translationKey', async () => {
      // given
      const eventbus = new Eventbus();
      eventbus.onRequest('request-translation', () => 'Paris');
      const selectedElement = $('#label');
      const controller = new PinnedLabelController();

      // test
      const data = (await applyOperation(
        addControllerToElement,
        {
          selectedElement,
          controllerInstance: controller,
          target: 'globe',
          anchor: 'ISS',
          translationKey: 'labels.paris',
        },
        {
          currentIndex: -1,
          operations: [],
          eventbus,
          services: createMockServices(),
        }
      )) as Record<string, unknown>;

      // expect
      for (const key of ['target', 'anchor', 'translationKey']) {
        expect(key in data).toBe(false);
      }
      expect(data.selectedElement).toBe(selectedElement);
      expect(controller.operationData?.anchor).toBe('ISS');

      controller.detach(eventbus);
    });
  });

  describe('translated text', () => {
    test("given translationKey 'labels.paris' and a responder returning markup with a script, when attached, then the sanitised text is rendered and a language-change renders the new text", () => {
      // given
      const eventbus = new Eventbus();
      let text = 'Paris<script>x()</script>';
      const keys: string[] = [];
      eventbus.onRequest('request-translation', (key: string) => {
        keys.push(key);
        return text;
      });
      const controller = new PinnedLabelController();
      controller.init(createOperationData({translationKey: 'labels.paris'}));

      // test
      controller.attach(eventbus, createMockServices());

      // expect
      expect($('#label').html()).toBe('Paris');
      expect(keys).toEqual(['labels.paris']);

      // test
      text = 'Parijs';
      eventbus.broadcast('language-change', ['nl-NL']);

      // expect
      expect($('#label').html()).toBe('Parijs');

      controller.detach(eventbus);
    });

    test('given no translationKey, when attached, then the element content is unchanged', () => {
      // given
      const eventbus = new Eventbus();
      eventbus.onRequest('request-translation', () => 'Paris');
      const controller = new PinnedLabelController();
      controller.init(createOperationData());

      // test
      controller.attach(eventbus, createMockServices());

      // expect
      expect($('#label').html()).toBe('Original');

      controller.detach(eventbus);
    });

    test('given an attached label with a translationKey, when detached twice, then a language-change no longer renders and nothing throws', () => {
      // given
      const eventbus = new Eventbus();
      let text = 'Paris';
      eventbus.onRequest('request-translation', () => text);
      const controller = new PinnedLabelController();
      controller.init(createOperationData({translationKey: 'labels.paris'}));
      controller.attach(eventbus, createMockServices());

      // test
      controller.detach(eventbus);
      expect(() => controller.detach(eventbus)).not.toThrow();
      text = 'Parijs';
      eventbus.broadcast('language-change', ['nl-NL']);

      // expect
      expect($('#label').html()).toBe('Paris');
    });

    test('given a translation request that throws, when attached, then attach throws and a detach releases the inner label listener', () => {
      // given
      const eventbus = new Eventbus();
      let fail = true;
      let requests = 0;
      eventbus.onRequest('request-translation', () => {
        requests++;
        if (fail) {
          throw new Error('no locale');
        }
        return 'Paris';
      });
      const controller = new PinnedLabelController();
      controller.init(createOperationData({translationKey: 'labels.paris'}));

      // test
      expect(() => controller.attach(eventbus, createMockServices())).toThrow(
        'no locale'
      );
      expect(() => controller.detach(eventbus)).not.toThrow();
      fail = false;
      requests = 0;
      eventbus.broadcast('language-change', ['nl-NL']);

      // expect
      expect(requests).toBe(0);
      expect(
        (document.getElementById('label') as HTMLElement).style.cssText
      ).toBe('');
    });
  });

  describe('placement', () => {
    test('given a projection target globe whose project writes {x: 120, y: 40.3, visible: true}, when a frame is emitted at devicePixelRatio 2, then transform is translate(120px, 40.5px) translate(-50%, -50%) and visibility is visible', () => {
      // given
      vi.stubGlobal('devicePixelRatio', 2);
      const {controller, services, eventbus, element} = attachLabel();
      const target = createProjectionTarget(projectTo(120, 40.3));
      services.getParameterRegistry().register('globe', target);

      // test
      services.emitFrame();

      // expect
      expect(element.style.transform).toBe(
        'translate(120px, 40.5px) translate(-50%, -50%)'
      );
      expect(element.style.visibility).toBe('visible');
      expect(target.project).toHaveBeenCalledWith(
        [1, 2, 3],
        expect.objectContaining({x: 120, y: 40.3, visible: true})
      );
      expect(services.onFrame).toHaveBeenCalledWith(expect.any(Function), {
        phase: 'overlay',
      });

      controller.detach(eventbus);
    });

    test('given the projection reports visible false, when a frame is emitted, then visibility is hidden', () => {
      // given
      const {controller, services, eventbus, element} = attachLabel();
      let visible = true;
      const target = createProjectionTarget((_anchor, out) => {
        out.x = 10;
        out.y = 20;
        out.visible = visible;
        return true;
      });
      services.getParameterRegistry().register('globe', target);
      services.emitFrame();
      expect(element.style.visibility).toBe('visible');

      // test
      visible = false;
      target.projectionVersion++;
      services.emitFrame();

      // expect
      expect(element.style.visibility).toBe('hidden');

      controller.detach(eventbus);
    });

    test('given no target registered, when a frame is emitted, then the label stays hidden; when the target registers, then the next frame places it', () => {
      // given
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const {controller, services, eventbus, element} = attachLabel();

      // test
      services.emitFrame();

      // expect
      expect(element.style.visibility).toBe('hidden');
      expect(element.style.transform).toBe('');

      // test
      services
        .getParameterRegistry()
        .register('globe', createProjectionTarget(projectTo(5, 6)));
      services.emitFrame();

      // expect
      expect(element.style.visibility).toBe('visible');
      expect(element.style.transform).toBe(
        'translate(5px, 6px) translate(-50%, -50%)'
      );
      expect(warn).not.toHaveBeenCalled();

      controller.detach(eventbus);
    });

    test('given a target that is unregistered and registered again as a new object, when frames are emitted, then the label hides while it is missing and the new target is projected', () => {
      // given
      const {controller, services, eventbus, element} = attachLabel();
      const registry = services.getParameterRegistry();
      const first = createProjectionTarget(projectTo(5, 6));
      const remove = registry.register('globe', first);
      services.emitFrame();

      // test
      remove();
      services.emitFrame();

      // expect
      expect(element.style.visibility).toBe('hidden');

      // test
      const second = createProjectionTarget(projectTo(7, 8));
      registry.register('globe', second);
      services.emitFrame();

      // expect
      expect(second.project).toHaveBeenCalledTimes(1);
      expect(element.style.visibility).toBe('visible');
      expect(element.style.transform).toBe(
        'translate(7px, 8px) translate(-50%, -50%)'
      );

      controller.detach(eventbus);
    });

    test('given projectionVersion unchanged over 100 frames, then project was called once', () => {
      // given
      const {controller, services, eventbus} = attachLabel();
      const target = createProjectionTarget(projectTo(1, 1));
      services.getParameterRegistry().register('globe', target);

      // test
      for (let i = 0; i < 100; i++) {
        services.emitFrame({position: i});
      }

      // expect
      expect(target.project).toHaveBeenCalledTimes(1);

      controller.detach(eventbus);
    });

    test('given projectionVersion incremented between frames with an unchanged projection, then project is called again and style.transform was written once in total', () => {
      // given
      const {controller, services, eventbus, element} = attachLabel();
      const writes = spyOnTransformWrites(element);
      const target = createProjectionTarget(projectTo(30, 40));
      services.getParameterRegistry().register('globe', target);

      // test
      services.emitFrame();
      target.projectionVersion++;
      services.emitFrame();
      target.projectionVersion++;
      services.emitFrame();

      // expect
      expect(target.project).toHaveBeenCalledTimes(3);
      expect(writes.count()).toBe(1);
      expect(element.style.transform).toBe(
        'translate(30px, 40px) translate(-50%, -50%)'
      );

      controller.detach(eventbus);
    });

    test("given anchor 'ISS' and a target whose project writes a new x on each version, when three frames with new versions are emitted, then the transform follows each new x", () => {
      // given
      const {controller, services, eventbus, element} = attachLabel({
        anchor: 'ISS',
      });
      const anchors: TProjectionAnchor[] = [];
      const target = createProjectionTarget((anchor, out) => {
        anchors.push(anchor);
        out.x = target.projectionVersion * 10;
        out.y = 50;
        out.visible = true;
        return true;
      });
      services.getParameterRegistry().register('globe', target);
      const transforms: string[] = [];

      // test
      for (let i = 0; i < 3; i++) {
        target.projectionVersion++;
        services.emitFrame();
        transforms.push(element.style.transform);
      }

      // expect
      expect(anchors).toEqual(['ISS', 'ISS', 'ISS']);
      expect(transforms).toEqual([
        'translate(20px, 50px) translate(-50%, -50%)',
        'translate(30px, 50px) translate(-50%, -50%)',
        'translate(40px, 50px) translate(-50%, -50%)',
      ]);

      controller.detach(eventbus);
    });

    test("given anchor 'Mars' and a target whose project returns false, when three frames with new versions are emitted, then the label stays hidden and reportError is called once naming 'Mars' and the target; when project starts returning true, then the next frame with a new version shows the label", () => {
      // given
      const eventbus = new Eventbus();
      const reportError = vi
        .spyOn(eventbus, 'reportError')
        .mockImplementation(() => {});
      const {controller, services, element} = attachLabel(
        {anchor: 'Mars'},
        eventbus
      );
      let known = false;
      const target = createProjectionTarget((anchor, out) => {
        if (!known) {
          return false;
        }
        return projectTo(11, 12)(anchor, out);
      });
      services.getParameterRegistry().register('globe', target);

      // test
      for (let i = 0; i < 3; i++) {
        target.projectionVersion++;
        services.emitFrame();
      }

      // expect
      expect(target.project).toHaveBeenCalledTimes(3);
      expect(element.style.visibility).toBe('hidden');
      expect(reportError).toHaveBeenCalledTimes(1);
      const [error, context] = reportError.mock.calls[0];
      expect((error as Error).message).toBe(
        "PinnedLabelController: target 'globe' cannot project anchor 'Mars': its renderer has no project method or does not know this anchor."
      );
      expect(context).toEqual({source: 'PinnedLabelController'});

      // test
      known = true;
      target.projectionVersion++;
      services.emitFrame();

      // expect
      expect(element.style.visibility).toBe('visible');
      expect(element.style.transform).toBe(
        'translate(11px, 12px) translate(-50%, -50%)'
      );
      expect(reportError).toHaveBeenCalledTimes(1);

      controller.detach(eventbus);
    });

    test('given an eventbus without reportError and a project that returns false, when frames with new versions are emitted, then console.warn is called once', () => {
      // given
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const eventbus = new Eventbus();
      Object.defineProperty(eventbus, 'reportError', {value: undefined});
      const {controller, services} = attachLabel({}, eventbus);
      const target = createProjectionTarget(() => false);
      services.getParameterRegistry().register('globe', target);

      // test
      for (let i = 0; i < 3; i++) {
        target.projectionVersion++;
        services.emitFrame();
      }

      // expect
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith(
        "PinnedLabelController: target 'globe' cannot project anchor '[1, 2, 3]': its renderer has no project method or does not know this anchor."
      );

      controller.detach(eventbus);
    });

    test('given a project that returns false, when the controller is attached again, then the unknown anchor is reported again', () => {
      // given
      const eventbus = new Eventbus();
      const reportError = vi
        .spyOn(eventbus, 'reportError')
        .mockImplementation(() => {});
      const {controller, services} = attachLabel({}, eventbus);
      const target = createProjectionTarget(() => false);
      services.getParameterRegistry().register('globe', target);
      services.emitFrame();

      // test
      controller.attach(eventbus, services);
      services.emitFrame();

      // expect
      expect(reportError).toHaveBeenCalledTimes(2);

      controller.detach(eventbus);
    });

    test("given a plain parameter target 'intro' without project, when frames are emitted, then the label stays hidden and console.warn is called once", () => {
      // given
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const {controller, services, eventbus, element} = attachLabel({
        target: 'intro',
      });
      services.getParameterRegistry().register('intro', {setParameter() {}});

      // test
      for (let i = 0; i < 5; i++) {
        services.emitFrame({position: i});
      }

      // expect
      expect(element.style.visibility).toBe('hidden');
      expect(element.style.transform).toBe('');
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0][0])).toContain("'intro'");

      controller.detach(eventbus);
    });

    test('given a target whose element does not contain the label, when frames are emitted, then console.warn is called once naming the CanvasController element', () => {
      // given
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const {controller, services, eventbus, element} = attachLabel();
      const elsewhere = document.createElement('div');
      document.body.appendChild(elsewhere);
      const target = createProjectionTarget(projectTo(3, 4), elsewhere);
      services.getParameterRegistry().register('globe', target);

      // test
      for (let i = 0; i < 3; i++) {
        target.projectionVersion++;
        services.emitFrame();
      }

      // expect
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0][0])).toContain(
        'the label is not inside the CanvasController element'
      );
      expect(element.style.visibility).toBe('visible');

      controller.detach(eventbus);
    });

    test('given a render-phase subscriber that changes the projected point and bumps projectionVersion, when a frame is emitted, then the label shows the new point in that same frame', () => {
      // given
      const {controller, services, eventbus, element} = attachLabel({
        anchor: 'ISS',
      });
      let x = 100;
      const target = createProjectionTarget((_anchor, out) => {
        out.x = x;
        out.y = 7;
        out.visible = true;
        return true;
      });
      services.getParameterRegistry().register('globe', target);
      services.emitFrame();
      // a render handler, subscribed after the label, that moves the anchor
      services.onFrame(
        () => {
          x += 5;
          target.projectionVersion++;
        },
        {phase: 'render'}
      );

      // test
      services.emitFrame();

      // expect
      expect(element.style.transform).toBe(
        'translate(105px, 7px) translate(-50%, -50%)'
      );

      controller.detach(eventbus);
    });

    test('given project throws, when three frames with new versions are emitted, then the label is hidden and the error is reported once', () => {
      // given
      const eventbus = new Eventbus();
      const reportError = vi
        .spyOn(eventbus, 'reportError')
        .mockImplementation(() => {});
      const {controller, services, element} = attachLabel({}, eventbus);
      let fail = false;
      const failure = new Error('lost');
      const target = createProjectionTarget((anchor, out) => {
        if (fail) {
          throw failure;
        }
        return projectTo(1, 2)(anchor, out);
      });
      services.getParameterRegistry().register('globe', target);
      services.emitFrame();
      expect(element.style.visibility).toBe('visible');

      // test
      fail = true;
      for (let i = 0; i < 3; i++) {
        target.projectionVersion++;
        services.emitFrame();
      }

      // expect
      expect(target.project).toHaveBeenCalledTimes(4);
      expect(element.style.visibility).toBe('hidden');
      expect(reportError).toHaveBeenCalledTimes(1);
      const [error, context] = reportError.mock.calls[0];
      expect((error as Error).message).toContain("target 'globe'");
      expect((error as Error).cause).toBe(failure);
      expect(context).toEqual({source: 'PinnedLabelController'});

      controller.detach(eventbus);
    });

    test('given an eventbus without reportError and a project that throws, when frames are emitted, then console.error is called once', () => {
      // given
      const consoleError = vi
        .spyOn(console, 'error')
        .mockImplementation(() => {});
      const eventbus = new Eventbus();
      Object.defineProperty(eventbus, 'reportError', {value: undefined});
      const {controller, services} = attachLabel({}, eventbus);
      const target = createProjectionTarget(() => {
        throw new Error('lost');
      });
      services.getParameterRegistry().register('globe', target);

      // test
      for (let i = 0; i < 3; i++) {
        target.projectionVersion++;
        services.emitFrame();
      }

      // expect
      expect(consoleError).toHaveBeenCalledTimes(1);

      controller.detach(eventbus);
    });

    test('given frames are emitted, then getBoundingClientRect, offsetLeft and clientWidth of the label are never read', () => {
      // given
      const {controller, services, eventbus, element} = attachLabel();
      const rect = vi.spyOn(element, 'getBoundingClientRect');
      const offsetLeft = vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get');
      const clientWidth = vi.spyOn(Element.prototype, 'clientWidth', 'get');
      const target = createProjectionTarget((_anchor, out) => {
        out.x = target.projectionVersion;
        out.y = 2;
        out.visible = target.projectionVersion % 3 !== 0;
        return true;
      });
      services.getParameterRegistry().register('globe', target);

      // test
      for (let i = 0; i < 10; i++) {
        target.projectionVersion++;
        services.emitFrame({position: i});
      }

      // expect
      expect(rect).not.toHaveBeenCalled();
      expect(offsetLeft).not.toHaveBeenCalled();
      expect(clientWidth).not.toHaveBeenCalled();

      controller.detach(eventbus);
    });

    test('given 1000 attach and detach cycles, then no frame subscriber, no language-change handler and no inline style written by the controller remains', () => {
      // given
      const eventbus = new Eventbus();
      let requests = 0;
      eventbus.onRequest('request-translation', () => {
        requests++;
        return 'Paris';
      });
      const services = createMockServices();
      const target = createProjectionTarget(projectTo(1, 2));
      services.getParameterRegistry().register('globe', target);
      const controller = new PinnedLabelController();
      controller.init(createOperationData({translationKey: 'labels.paris'}));
      const element = document.getElementById('label') as HTMLElement;

      // test
      for (let i = 0; i < 1000; i++) {
        controller.attach(eventbus, services);
        target.projectionVersion++;
        services.emitFrame();
        controller.detach(eventbus);
      }
      requests = 0;
      target.projectionVersion++;
      services.emitFrame();
      eventbus.broadcast('language-change', ['nl-NL']);

      // expect
      expect(services.onFrame).toHaveBeenCalledTimes(1000);
      expect(target.project).toHaveBeenCalledTimes(1000);
      expect(requests).toBe(0);
      expect(element.style.cssText).toBe('');
    });
  });

  describe('inline styles', () => {
    test('given an element with inline style position relative and top 4px, when attached, then it is absolute at 0, 0 and hidden, and detach restores the original inline styles', () => {
      // given
      const element = document.getElementById('label') as HTMLElement;
      element.setAttribute('style', 'position: relative; top: 4px');
      const eventbus = new Eventbus();
      const controller = new PinnedLabelController();
      controller.init(createOperationData());

      // test
      controller.attach(eventbus, createMockServices());

      // expect
      expect(element.style.position).toBe('absolute');
      expect(element.style.left).toBe('0px');
      expect(element.style.top).toBe('0px');
      expect(element.style.visibility).toBe('hidden');

      // test
      controller.detach(eventbus);

      // expect
      expect(element.style.position).toBe('relative');
      expect(element.style.top).toBe('4px');
      expect(element.style.left).toBe('');
      expect(element.style.visibility).toBe('');
      expect(element.style.transform).toBe('');
    });

    test('given an attached label, when attached again, then detach still restores the original inline styles', () => {
      // given
      const element = document.getElementById('label') as HTMLElement;
      element.setAttribute('style', 'visibility: visible; transform: scale(2)');
      const eventbus = new Eventbus();
      const services = createMockServices();
      const controller = new PinnedLabelController();
      controller.init(createOperationData());

      // test
      controller.attach(eventbus, services);
      controller.attach(eventbus, services);
      controller.detach(eventbus);

      // expect
      expect(element.style.visibility).toBe('visible');
      expect(element.style.transform).toBe('scale(2)');
      expect(element.style.position).toBe('');
      expect(element.style.left).toBe('');
      expect(element.style.top).toBe('');
    });
  });
});
