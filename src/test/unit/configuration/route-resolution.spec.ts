import type {ITimelineAction} from '@action/types.ts';
import {
  assertRouteShapes,
  resolveRoutes,
} from '@configuration/route-resolution.ts';
import type {
  IResolvedTimelineConfiguration,
  TRouteConfiguration,
} from '@configuration/types.ts';
import {createMockTimelineAction} from '@test/fixtures/action-factory.ts';
import {describe, expect, test} from 'vitest';

function createTimeline(
  uri: string,
  timelineActions: ITimelineAction[] = [],
  duration = 60
): IResolvedTimelineConfiguration {
  return {
    id: `${uri}-id`,
    uri,
    type: 'animation',
    duration,
    loop: false,
    selector: '#app',
    timelineActions,
  };
}

describe('resolveRoutes', () => {
  test("given an action route, when routes are resolved, then its position is that timeline action's duration.start", () => {
    // given
    const timelines = [
      createTimeline('main', [
        createMockTimelineAction({start: 0, end: 10}, 'intro'),
        createMockTimelineAction({start: 12.5, end: 30}, 'chapter-2'),
      ]),
    ];
    const routes: TRouteConfiguration[] = [
      {name: 'chapter-2', timelineUri: 'main', action: 'chapter-2'},
    ];

    // test
    const resolved = resolveRoutes(routes, timelines);

    // expect
    expect(resolved).toEqual([
      {name: 'chapter-2', timelineUri: 'main', position: 12.5, menu: true},
    ]);
  });

  test('given a position route, when routes are resolved, then its position is kept', () => {
    // given
    const timelines = [createTimeline('main')];
    const routes: TRouteConfiguration[] = [
      {name: 'middle', timelineUri: 'main', position: 27.3},
    ];

    // test
    const resolved = resolveRoutes(routes, timelines);

    // expect
    expect(resolved).toEqual([
      {name: 'middle', timelineUri: 'main', position: 27.3, menu: true},
    ]);
  });

  test('given no routes, when resolved, then the result is an empty array', () => {
    // test
    const resolved = resolveRoutes(undefined, [createTimeline('main')]);

    // expect
    expect(resolved).toEqual([]);
  });

  test('given routes on two timelines, when resolved, then declaration order is kept and every route is frozen', () => {
    // given
    const timelines = [
      createTimeline('main', [
        createMockTimelineAction({start: 5, end: 10}, 'intro'),
      ]),
      createTimeline('extra', [
        createMockTimelineAction({start: 2, end: 8}, 'bonus'),
      ]),
    ];
    const routes: TRouteConfiguration[] = [
      {name: 'bonus', timelineUri: 'extra', action: 'bonus'},
      {name: 'late', timelineUri: 'main', position: 40},
      {name: 'intro', timelineUri: 'main', action: 'intro'},
    ];

    // test
    const resolved = resolveRoutes(routes, timelines);

    // expect
    expect(resolved).toEqual([
      {name: 'bonus', timelineUri: 'extra', position: 2, menu: true},
      {name: 'late', timelineUri: 'main', position: 40, menu: true},
      {name: 'intro', timelineUri: 'main', position: 5, menu: true},
    ]);
    for (const route of resolved) {
      expect(Object.isFrozen(route)).toBe(true);
    }
  });

  test('given a route configuration, when resolved, then the result is a new object without the action key', () => {
    // given
    const timelines = [
      createTimeline('main', [
        createMockTimelineAction({start: 3, end: 10}, 'intro'),
      ]),
    ];
    const route: TRouteConfiguration = {
      name: 'intro',
      timelineUri: 'main',
      action: 'intro',
    };

    // test
    const [resolved] = resolveRoutes([route], timelines);

    // expect
    expect(resolved).not.toBe(route);
    expect(Object.keys(resolved)).toEqual([
      'name',
      'timelineUri',
      'position',
      'menu',
    ]);
    expect(Object.isFrozen(route)).toBe(false);
  });
});

describe('assertRouteShapes', () => {
  test('given routes that is not an array, when shapes are asserted, then it throws at routes', () => {
    // test + expect
    expect(() => assertRouteShapes({})).toThrowError(
      'Invalid configuration at routes: expected an array of routes, got an object. The list itself cannot be a json: or config: placeholder; placeholders are only supported inside a route.'
    );
    expect(() => assertRouteShapes('json:routes')).toThrowError(
      /^Invalid configuration at routes: expected an array of routes, got a string\./
    );
  });

  test('given no routes, when shapes are asserted, then it does not throw', () => {
    // test + expect
    expect(() => assertRouteShapes(undefined)).not.toThrow();
    expect(() => assertRouteShapes([])).not.toThrow();
  });

  test('given a route that is not a plain object, when shapes are asserted, then it throws at routes[1]', () => {
    // given
    const routes = [
      {name: 'intro', timelineUri: 'main', position: 0},
      'json:route',
    ];

    // test + expect
    expect(() => assertRouteShapes(routes)).toThrowError(
      /^Invalid configuration at routes\[1\]: expected a route object \{name, timelineUri, action or position\}, got a string\.$/
    );
  });

  test.each(['chapter/2', 'chapter 2'])(
    'given a route name with a slash or a space (%s), when shapes are asserted, then it throws at routes[0].name listing the allowed characters',
    name => {
      // given
      const routes = [{name, timelineUri: 'main', position: 0}];

      // test + expect
      expect(() => assertRouteShapes(routes)).toThrowError(
        `Invalid configuration at routes[0].name: '${name}' is not a valid route name. A route name starts with a letter or digit and contains only letters (A-Z, a-z), digits (0-9), '.', '_', '~' and '-', so it can stand in a URL hash unencoded.`
      );
    }
  );

  test("given a route name 'json:x', when shapes are asserted, then it throws at routes[0].name", () => {
    // given
    const routes = [{name: 'json:x', timelineUri: 'main', position: 0}];

    // test + expect
    expect(() => assertRouteShapes(routes)).toThrowError(
      /^Invalid configuration at routes\[0\]\.name: 'json:x' is not a valid route name\./
    );
  });

  test('given a route name that is not a string, when shapes are asserted, then it throws at routes[0].name', () => {
    // given
    const routes = [{name: 5, timelineUri: 'main', position: 0}];

    // test + expect
    expect(() => assertRouteShapes(routes)).toThrowError(
      /^Invalid configuration at routes\[0\]\.name: expected a route name, got 5\. A route name starts with a letter or digit/
    );
  });

  test('given valid route names, when shapes are asserted, then it does not throw', () => {
    // given
    const routes = [
      {name: 'Chapter-2.part_1~a', timelineUri: 'main', position: 0},
      {name: '2', timelineUri: 'main', position: 1},
    ];

    // test + expect
    expect(() => assertRouteShapes(routes)).not.toThrow();
  });
});

describe('resolveRoutes validation', () => {
  function resolve(routes: unknown[], timelines = [defaultTimeline()]) {
    return () => resolveRoutes(routes, timelines);
  }

  function defaultTimeline() {
    return createTimeline('main', [
      createMockTimelineAction({start: 0, end: 10}, 'intro'),
      createMockTimelineAction({start: 20, end: 30}, 'chapter-2'),
    ]);
  }

  test('given two routes named intro, when resolved, then it throws Duplicate route name citing both paths', () => {
    // given
    const routes = [
      {name: 'intro', timelineUri: 'main', position: 0},
      {name: 'other', timelineUri: 'main', position: 5},
      {name: 'intro', timelineUri: 'main', position: 8},
    ];

    // test + expect
    expect(resolve(routes)).toThrowError(
      "Duplicate route name 'intro' at routes[0].name and routes[2].name. Route names must be unique, rename one of them."
    );
  });

  test("given timelineUri 'mian', when resolved, then it throws at routes[0].timelineUri with Did you mean 'main'", () => {
    // given
    const routes = [{name: 'intro', timelineUri: 'mian', position: 0}];

    // test + expect
    expect(resolve(routes)).toThrowError(
      "Invalid configuration at routes[0].timelineUri: no timeline has uri 'mian'. Did you mean 'main'?"
    );
  });

  test('given a timelineUri unlike any timeline uri, when resolved, then it throws at routes[0].timelineUri listing nothing to suggest', () => {
    // given
    const routes = [{name: 'intro', timelineUri: 'zzzzzzzz', position: 0}];

    // test + expect
    expect(resolve(routes)).toThrowError(
      "Invalid configuration at routes[0].timelineUri: no timeline has uri 'zzzzzzzz'. Use the uri of one of the timelines."
    );
  });

  test('given a timelineUri that is not a string, when resolved, then it throws at routes[0].timelineUri', () => {
    // given
    const routes = [{name: 'intro', timelineUri: 7, position: 0}];

    // test + expect
    expect(resolve(routes)).toThrowError(
      'Invalid configuration at routes[0].timelineUri: expected the uri of a timeline, got 7.'
    );
  });

  test('given a route with both action and position, when resolved, then it throws at routes[0]', () => {
    // given
    const routes = [
      {name: 'intro', timelineUri: 'main', action: 'intro', position: 0},
    ];

    // test + expect
    expect(resolve(routes)).toThrowError(
      "Invalid configuration at routes[0]: route 'intro' has both an action and a position. Give it one of them: action (the name of a timeline action on timeline 'main') or position (seconds)."
    );
  });

  test('given a route with neither action nor position, when resolved, then it throws at routes[0]', () => {
    // given
    const routes = [{name: 'intro', timelineUri: 'main'}];

    // test + expect
    expect(resolve(routes)).toThrowError(
      "Invalid configuration at routes[0]: route 'intro' has neither an action nor a position. Give it one of them: action (the name of a timeline action on timeline 'main') or position (seconds)."
    );
  });

  test("given an action name that exists only on another timeline, when resolved, then it throws at routes[0].action with a did-you-mean over this timeline's actions", () => {
    // given
    const timelines = [
      defaultTimeline(),
      createTimeline('extra', [
        createMockTimelineAction({start: 2, end: 8}, 'chapter-3'),
      ]),
    ];
    const routes = [{name: 'three', timelineUri: 'main', action: 'chapter-3'}];

    // test + expect
    expect(resolve(routes, timelines)).toThrowError(
      "Invalid configuration at routes[0].action: no timeline action named 'chapter-3' on timeline 'main'. Did you mean 'chapter-2'?"
    );
  });

  test('given an action name unlike any on the timeline, when resolved, then it throws at routes[0].action without a suggestion', () => {
    // given
    const routes = [{name: 'x', timelineUri: 'main', action: 'zzzzzzzzzz'}];

    // test + expect
    expect(resolve(routes)).toThrowError(
      "Invalid configuration at routes[0].action: no timeline action named 'zzzzzzzzzz' on timeline 'main'. Check the spelling, or route to a position instead."
    );
  });

  test('given an action that is not a string, when resolved, then it throws at routes[0].action', () => {
    // given
    const routes = [{name: 'x', timelineUri: 'main', action: 3}];

    // test + expect
    expect(resolve(routes)).toThrowError(
      'Invalid configuration at routes[0].action: expected the name of a timeline action, got 3.'
    );
  });

  test('given an action name shared by two actions on the timeline, when resolved, then it throws at routes[0].action as ambiguous', () => {
    // given
    const timelines = [
      createTimeline('main', [
        createMockTimelineAction({start: 0, end: 10}, 'scene'),
        createMockTimelineAction({start: 20, end: 30}, 'scene'),
      ]),
    ];
    const routes = [{name: 'scene', timelineUri: 'main', action: 'scene'}];

    // test + expect
    expect(resolve(routes, timelines)).toThrowError(
      "Invalid configuration at routes[0].action: the name 'scene' is ambiguous, 2 timeline actions on timeline 'main' have it. Rename the actions so the name is unique, or route to a position instead."
    );
  });

  test('given an action route onto a zero-length action, when resolved, then it throws at routes[0].action', () => {
    // given
    const timelines = [
      createTimeline('main', [
        createMockTimelineAction({start: 5, end: 5}, 'flash'),
      ]),
    ];
    const routes = [{name: 'flash', timelineUri: 'main', action: 'flash'}];

    // test + expect
    expect(resolve(routes, timelines)).toThrowError(
      "Invalid configuration at routes[0].action: timeline action 'flash' on timeline 'main' has zero length (start and end are both 5), so a seek to its start never starts it. Give the action an end after its start, or route to a position instead."
    );
  });

  test('given an action route onto an action with an open end, when resolved, then it resolves to its start', () => {
    // given
    const timelines = [
      createTimeline('main', [
        createMockTimelineAction({start: 5, end: -1}, 'open'),
      ]),
    ];
    const routes = [{name: 'open', timelineUri: 'main', action: 'open'}];

    // test
    const resolved = resolveRoutes(routes, timelines);

    // expect
    expect(resolved).toEqual([
      {name: 'open', timelineUri: 'main', position: 5, menu: true},
    ]);
  });

  test.each([
    [-1, '-1'],
    [Number.NaN, 'a non-finite number'],
    [Number.POSITIVE_INFINITY, 'a non-finite number'],
    ['5', 'a string'],
  ])(
    'given position %s, when resolved, then it throws at routes[0].position',
    (position, described) => {
      // given
      const routes = [{name: 'x', timelineUri: 'main', position}];

      // test + expect
      expect(resolve(routes)).toThrowError(
        `Invalid configuration at routes[0].position: expected a number of seconds >= 0, got ${described}.`
      );
    }
  );

  test('given position 61 on a 60 s animation timeline, when resolved, then it throws at routes[0].position', () => {
    // given
    const routes = [{name: 'late', timelineUri: 'main', position: 61}];

    // test + expect
    expect(resolve(routes)).toThrowError(
      "Invalid configuration at routes[0].position: position 61 is past the end of timeline 'main' (duration 60)."
    );
  });

  test('given position 60 on a 60 s animation timeline, when resolved, then it resolves', () => {
    // given
    const routes = [{name: 'end', timelineUri: 'main', position: 60}];

    // test
    const resolved = resolveRoutes(routes, [defaultTimeline()]);

    // expect
    expect(resolved).toEqual([
      {name: 'end', timelineUri: 'main', position: 60, menu: true},
    ]);
  });

  test('given position 61 on a 60 s mediaplayer timeline, when resolved, then it resolves', () => {
    // given
    const timeline: IResolvedTimelineConfiguration = {
      ...createTimeline('video'),
      type: 'mediaplayer',
    };
    const routes = [{name: 'late', timelineUri: 'video', position: 61}];

    // test
    const resolved = resolveRoutes(routes, [timeline]);

    // expect
    expect(resolved).toEqual([
      {name: 'late', timelineUri: 'video', position: 61, menu: true},
    ]);
  });

  test('given an action route whose action starts past the duration of an animation timeline, when resolved, then it throws at routes[0].action', () => {
    // given
    const timelines = [
      createTimeline('main', [
        createMockTimelineAction({start: 70, end: 80}, 'late'),
      ]),
    ];
    const routes = [{name: 'late', timelineUri: 'main', action: 'late'}];

    // test + expect
    expect(resolve(routes, timelines)).toThrowError(
      "Invalid configuration at routes[0].action: timeline action 'late' starts at 70, past the end of timeline 'main' (duration 60)."
    );
  });

  test('given a position route at 20 and an action route whose action starts at 20 on one timeline, when resolved, then it throws at routes[1] naming routes[0]', () => {
    // given
    const routes = [
      {name: 'twenty', timelineUri: 'main', position: 20},
      {name: 'chapter-2', timelineUri: 'main', action: 'chapter-2'},
    ];

    // test + expect
    expect(resolve(routes)).toThrowError(
      "Invalid configuration at routes[1]: route 'chapter-2' lies at position 20 on timeline 'main', like route 'twenty' at routes[0]. Two routes on one timeline cannot share a position; remove one of them or move it."
    );
  });

  test('given routes at the same position on two different timelines, when resolved, then they resolve', () => {
    // given
    const timelines = [defaultTimeline(), createTimeline('extra')];
    const routes = [
      {name: 'a', timelineUri: 'main', position: 20},
      {name: 'b', timelineUri: 'extra', position: 20},
    ];

    // test
    const resolved = resolveRoutes(routes, timelines);

    // expect
    expect(resolved.map(route => route.position)).toEqual([20, 20]);
  });

  test('given a route named __proto__, when shapes are asserted, then the name pattern rejects it', () => {
    // given
    const routes = [{name: '__proto__', timelineUri: 'main', position: 0}];

    // test + expect
    expect(() => assertRouteShapes(routes)).toThrowError(
      /^Invalid configuration at routes\[0\]\.name: '__proto__' is not a valid route name\./
    );
  });

  test("given a route named 'constructor', when resolved, then it resolves and no prototype is touched", () => {
    // given
    const routes = [
      {name: 'constructor', timelineUri: 'main', position: 0},
      {name: 'toString', timelineUri: 'main', position: 5},
    ];

    // test
    assertRouteShapes(routes);
    const resolved = resolveRoutes(routes, [defaultTimeline()]);

    // expect
    expect(resolved.map(route => route.name)).toEqual([
      'constructor',
      'toString',
    ]);
    expect(Object.prototype.constructor).toBe(Object);
    expect(Object.hasOwn(Object.prototype, 'toString')).toBe(true);
    expect(({} as any).position).toBeUndefined();
  });
});

describe('resolveRoutes menu fields', () => {
  function resolve(routes: unknown[]) {
    return () => resolveRoutes(routes, [createTimeline('main')]);
  }

  test('given a route without menu, when resolved, then menu is true', () => {
    // given
    const routes = [{name: 'intro', timelineUri: 'main', position: 0}];

    // test
    const [resolved] = resolveRoutes(routes, [createTimeline('main')]);

    // expect
    expect(resolved.menu).toBe(true);
    expect(Object.keys(resolved)).toEqual([
      'name',
      'timelineUri',
      'position',
      'menu',
    ]);
  });

  test('given menu false, when resolved, then menu is false', () => {
    // given
    const routes = [
      {name: 'hidden', timelineUri: 'main', position: 0, menu: false},
    ];

    // test
    const [resolved] = resolveRoutes(routes, [createTimeline('main')]);

    // expect
    expect(resolved.menu).toBe(false);
  });

  test("given menu 'yes', when resolved, then it throws at routes[0].menu", () => {
    // given
    const routes = [
      {name: 'intro', timelineUri: 'main', position: 0, menu: 'yes'},
    ];

    // test + expect
    expect(resolve(routes)).toThrowError(
      'Invalid configuration at routes[0].menu: expected true or false, got a string.'
    );
  });

  test('given a label and a translationKey, when resolved, then both are kept', () => {
    // given
    const routes: TRouteConfiguration[] = [
      {
        name: 'intro',
        timelineUri: 'main',
        position: 0,
        label: 'Introduction',
        translationKey: 'menu.intro',
      },
    ];

    // test
    const [resolved] = resolveRoutes(routes, [createTimeline('main')]);

    // expect
    expect(resolved).toEqual({
      name: 'intro',
      timelineUri: 'main',
      position: 0,
      label: 'Introduction',
      translationKey: 'menu.intro',
      menu: true,
    });
    expect(Object.isFrozen(resolved)).toBe(true);
  });

  test.each([
    ['label', 42, 'got 42'],
    ['label', null, 'got null'],
    ['translationKey', {}, 'got an object'],
    ['translationKey', ['a'], 'got an array'],
  ])(
    'given a %s of %o, when resolved, then it throws at routes[1] saying %s',
    (field, value, got) => {
      // given
      const routes = [
        {name: 'intro', timelineUri: 'main', position: 0},
        {name: 'outro', timelineUri: 'main', position: 5, [field]: value},
      ];

      // test + expect
      expect(resolve(routes)).toThrowError(
        `Invalid configuration at routes[1].${field}: expected a string, ${got}.`
      );
    }
  );
});
