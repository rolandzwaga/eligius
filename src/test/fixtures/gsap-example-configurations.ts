import type {
  IEngineConfiguration,
  ITimelineActionConfiguration,
} from '@configuration/types.ts';

/**
 * The configurations that the documentation shows for position-bound tweens
 * and choreographies, completed so that they can be run, linted and validated
 * against the JSON schema. Keep the README examples equal to the timeline actions in here.
 */

/**
 * An entrance on an element that the action creates: a title slides and fades
 * in during the first 0.6 seconds, stays, and is removed when the action ends.
 */
export function createTweenEntranceConfiguration(): IEngineConfiguration {
  return createConfiguration('tween-entrance', '<div id="stage"></div>', {
    id: 'ta-title',
    name: 'ShowTitle',
    duration: {start: 2, end: 10},
    startOperations: [
      {
        id: 's1',
        systemName: 'selectElement',
        operationData: {selector: '#stage'},
      },
      {
        id: 's2',
        systemName: 'setElementContent',
        operationData: {
          template: "<h1 id='title'>Hello</h1>",
          insertionType: 'append',
        },
      },
      {
        id: 's3',
        systemName: 'selectElement',
        operationData: {selector: '#title'},
      },
      {
        id: 's4',
        systemName: 'tween',
        operationData: {
          from: {autoAlpha: 0, y: 40, duration: 0.6, ease: 'power2.out'},
        },
      },
    ],
    endOperations: [
      {
        id: 'e1',
        systemName: 'selectElement',
        operationData: {selector: '#title'},
      },
      {id: 'e2', systemName: 'removeElement', operationData: {}},
    ],
  });
}

/**
 * An entrance and an exit on an element of the layout that the stylesheet
 * hides. The tween has no `duration`, so its keyframes fill the action.
 */
export function createTweenKeyframesConfiguration(): IEngineConfiguration {
  return createConfiguration(
    'tween-keyframes',
    '<style>#badge {opacity: 0; visibility: hidden}</style><div id="badge">New</div>',
    {
      id: 'ta-badge',
      name: 'Badge',
      duration: {start: 12, end: 20},
      startOperations: [
        {
          id: 'b1',
          systemName: 'selectElement',
          operationData: {selector: '#badge'},
        },
        {
          id: 'b2',
          systemName: 'tween',
          operationData: {
            to: {
              ease: 'none',
              keyframes: {
                '0%': {autoAlpha: 0, scale: 0.8},
                '10%': {autoAlpha: 1, scale: 1},
                '90%': {autoAlpha: 1, scale: 1},
                '100%': {autoAlpha: 0, scale: 0.8},
              },
            },
          },
        },
      ],
      endOperations: [],
    }
  );
}

/**
 * A choreography of the host: the bars of a chart rise one after the other and
 * the background changes. The host registers the class `ChartIntro` under
 * `choreographies` with its importer.
 */
export function createChoreographyConfiguration(): IEngineConfiguration {
  return createConfiguration(
    'choreography',
    '<div id="chart"><div class="bar"></div><div class="bar"></div><div class="bar"></div></div>',
    {
      id: 'ta-chart',
      name: 'Chart',
      duration: {start: 4, end: 10},
      startOperations: [
        {
          id: 'c1',
          systemName: 'selectElement',
          operationData: {selector: '#chart'},
        },
        {
          id: 'c2',
          systemName: 'runChoreography',
          operationData: {
            choreography: 'ChartIntro',
            options: {color: '#224466'},
          },
        },
      ],
      endOperations: [],
    }
  );
}

/**
 * One 24 second timeline with the given action, and an init action that loads
 * GSAP before the first picture.
 */
function createConfiguration(
  id: string,
  layoutTemplate: string,
  timelineAction: ITimelineActionConfiguration
): IEngineConfiguration {
  return {
    id,
    engine: {systemName: 'EligiusEngine'},
    containerSelector: '#app',
    cssFiles: [],
    language: 'en-US',
    layoutTemplate,
    availableLanguages: [],
    timelineProviderSettings: {
      animation: {
        positionSource: {systemName: 'RafPositionSource'},
        container: {systemName: 'DomContainerProvider', selector: '#app'},
      },
    },
    initActions: [
      {
        id: 'init-gsap',
        name: 'LoadGsap',
        startOperations: [
          {id: 'i1', systemName: 'loadGsap', operationData: {}},
        ],
        endOperations: [],
      },
    ],
    actions: [],
    eventActions: [],
    timelines: [
      {
        id: 'timeline-1',
        uri: 'main',
        type: 'animation',
        duration: 24,
        loop: false,
        selector: '#app',
        timelineActions: [timelineAction],
      },
    ],
  };
}
