import type {
  IEngineConfiguration,
  IOperationConfiguration,
} from '@configuration/types.ts';
import type {TOperationData} from '@operation/types.ts';

/**
 * The canvas scene of the 008 phase 3 end-to-end spec
 * (`src/test/integration/canvas-rendering.spec.ts`), shared with the
 * linter spec, which checks that this exact configuration lints clean.
 *
 * One animation timeline `main` (10 s, RafPositionSource ticking every
 * 100 ms) and:
 * - ONE init action `SetupScene` that attaches, in this order, a
 *   LottieController (target `intro`), a CanvasController for the renderer
 *   `Globe` (target `globe`, a `template:` shader in `rendererOptions`,
 *   `maxPixelRatio` 1), a PinnedLabelController on a point anchor, one on the
 *   named anchor `ISS` with a translation key, and a CanvasController for the
 *   renderer `Sketch` with neither `target` nor `maxPixelRatio`;
 * - a timeline action `ZoomGlobe` [2, 6) that animates `globe.cameraDistance`
 *   from 10 to 2 (linear);
 * - an event action `SetZoom` on {@link SET_ZOOM_EVENT} that sets
 *   `globe.cameraDistance` to {@link SET_ZOOM_VALUE}.
 *
 * Every selector is scoped to the root element, so two engines with
 * different roots can run the scene on one page.
 */

/** The template the Globe's `rendererOptions.fragmentShader` names. */
export const GLOBE_SHADER_NAME = 'shader/globe.frag';

/** The templates the scene needs, for the importer and the linter. */
export const CANVAS_SCENE_TEMPLATES: Readonly<Record<string, string>> = {
  [GLOBE_SHADER_NAME]: 'void main() {}',
};

/** The point anchor of the `.label-point` label. */
export const POINT_ANCHOR: readonly number[] = [120, 80, 1];

/** The eventbus event that runs the `SetZoom` event action. */
export const SET_ZOOM_EVENT = 'set-globe-zoom';

/** The value the `SetZoom` event action writes. */
export const SET_ZOOM_VALUE = 42;

/** The translated text of the `ISS` label. */
export const ISS_LABEL_TEXT = 'International Space Station';

/** The inline style the point label starts with, restored on detach. */
export const POINT_LABEL_STYLE = 'margin-top: -12px;';

/** `cameraDistance` at a position inside [2, 6): 10 to 2, linear. */
export function zoomValue(position: number): number {
  return 10 - 2 * (position - 2);
}

let counter = 0;

function op(
  systemName: string,
  operationData: TOperationData
): IOperationConfiguration<TOperationData> {
  counter++;
  return {id: `canvas-scene-op-${counter}`, systemName, operationData};
}

/**
 * Builds the scene's configuration.
 *
 * @param rootId - The id of the engine's root element
 * @returns A new configuration object on every call
 */
export function createCanvasSceneConfiguration(
  rootId = 'canvas-root'
): IEngineConfiguration {
  const stage = `#${rootId} .stage`;
  return {
    id: `canvas-scene-${rootId}`,
    engine: {systemName: 'EligiusEngine'},
    containerSelector: `#${rootId}`,
    cssFiles: [],
    language: 'en-US',
    layoutTemplate: [
      '<div class="stage">',
      '<div class="intro"></div>',
      '<div class="globe">',
      `<span class="label-point" style="${POINT_LABEL_STYLE}"></span>`,
      '<span class="label-iss"></span>',
      '</div>',
      '<div class="sketch"></div>',
      '</div>',
    ].join(''),
    availableLanguages: [],
    locales: {
      'en-US': {labels: {iss: ISS_LABEL_TEXT}},
    },
    timelineProviderSettings: {
      animation: {
        positionSource: {systemName: 'RafPositionSource', tickInterval: 100},
        container: {systemName: 'DomContainerProvider', selector: stage},
      },
    },
    initActions: [
      {
        id: 'setup-scene',
        name: 'SetupScene',
        startOperations: [
          op('selectElement', {selector: '.intro'}),
          op('getControllerInstance', {systemName: 'LottieController'}),
          op('addControllerToElement', {
            target: 'intro',
            animationData: {
              v: '5.7.4',
              fr: 30,
              ip: 0,
              op: 60,
              w: 100,
              h: 100,
              layers: [],
            },
          }),
          op('selectElement', {selector: '.globe'}),
          op('getControllerInstance', {systemName: 'CanvasController'}),
          op('addControllerToElement', {
            renderer: 'Globe',
            target: 'globe',
            rendererOptions: {fragmentShader: `template:${GLOBE_SHADER_NAME}`},
            maxPixelRatio: 1,
          }),
          op('selectElement', {selector: '.label-point'}),
          op('getControllerInstance', {systemName: 'PinnedLabelController'}),
          op('addControllerToElement', {
            target: 'globe',
            anchor: [...POINT_ANCHOR],
          }),
          op('selectElement', {selector: '.label-iss'}),
          op('getControllerInstance', {systemName: 'PinnedLabelController'}),
          op('addControllerToElement', {
            target: 'globe',
            anchor: 'ISS',
            translationKey: 'labels.iss',
          }),
          op('selectElement', {selector: '.sketch'}),
          op('getControllerInstance', {systemName: 'CanvasController'}),
          op('addControllerToElement', {renderer: 'Sketch'}),
        ],
        endOperations: [],
      },
    ],
    actions: [],
    eventActions: [
      {
        id: 'set-zoom',
        name: 'SetZoom',
        eventName: SET_ZOOM_EVENT,
        startOperations: [
          op('setParameter', {
            target: 'globe',
            parameter: 'cameraDistance',
            value: SET_ZOOM_VALUE,
          }),
        ],
      },
    ],
    timelines: [
      {
        id: 'main',
        uri: 'main',
        type: 'animation',
        duration: 10,
        loop: false,
        selector: stage,
        timelineActions: [
          {
            id: 'zoom-globe',
            name: 'ZoomGlobe',
            duration: {start: 2, end: 6},
            startOperations: [
              op('animateParameter', {
                target: 'globe',
                parameter: 'cameraDistance',
                from: 10,
                to: 2,
              }),
            ],
            endOperations: [],
          },
        ],
      },
    ],
  };
}
