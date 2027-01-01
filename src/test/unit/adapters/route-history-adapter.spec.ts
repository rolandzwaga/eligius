import {
  formatRouteHash,
  parseRouteHash,
  RouteHistoryAdapter,
} from '@adapters/route-history-adapter.ts';
import type {IResolvedRoute} from '@configuration/types.ts';
import {TypedEventEmitter} from '@util/typed-event-emitter.ts';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';
import type {
  EngineEvents,
  IEligiusEngine,
  IRouteHistoryOptions,
} from '@/types.ts';

const intro: IResolvedRoute = Object.freeze({
  name: 'intro',
  timelineUri: 'main',
  position: 0,
  menu: true,
});
const chapter2: IResolvedRoute = Object.freeze({
  name: 'chapter-2',
  timelineUri: 'main',
  position: 20,
  menu: true,
});
const appendix: IResolvedRoute = Object.freeze({
  name: 'appendix',
  timelineUri: 'extra',
  position: 0,
  menu: true,
});

type TFakeEngine = TypedEventEmitter<EngineEvents> & {
  routes: readonly IResolvedRoute[];
  currentRoute: IResolvedRoute | undefined;
  navigationPending: boolean;
  pushNavigationPending: boolean;
  navigate: ReturnType<typeof vi.fn>;
};

/**
 * A fake engine: a typed emitter with routes, a mutable currentRoute and a
 * navigate spy. Like the real engine, it makes the route of a `routeChange`
 * the current route before any other listener hears of it.
 */
function createFakeEngine(
  routes: readonly IResolvedRoute[] = [intro, chapter2, appendix]
): TFakeEngine {
  const engine: TFakeEngine = Object.assign(
    new TypedEventEmitter<EngineEvents>(),
    {
      routes,
      currentRoute: routes[0],
      navigationPending: false,
      pushNavigationPending: false,
      navigate: vi.fn().mockResolvedValue(undefined),
    }
  );
  engine.on('routeChange', route => {
    engine.currentRoute = route;
  });
  return engine;
}

type TFakeWindow = EventTarget & {
  location: {hash: string; readonly href: string};
  history: {
    state: unknown;
    length: number;
    pushState: ReturnType<typeof vi.fn>;
    replaceState: ReturnType<typeof vi.fn>;
  };
  setTimeout: typeof setTimeout;
  clearTimeout: typeof clearTimeout;
};

/**
 * A fake window whose history writes the hash like a browser, without
 * firing events. Its timers are the (faked) global ones.
 */
const PAGE = 'http://localhost/talks/one.html?lang=en';
const hashOf = (url: string) => new URL(url).hash;

function createFakeWindow(hash = ''): TFakeWindow {
  const target = new EventTarget();
  const location = {
    hash,
    get href() {
      return PAGE + this.hash;
    },
  };
  const history = {
    state: {page: 'existing'} as unknown,
    length: 1,
    pushState: vi.fn((state: unknown, _unused: string, url: string) => {
      history.state = state;
      history.length += 1;
      location.hash = hashOf(url);
    }),
    replaceState: vi.fn((state: unknown, _unused: string, url: string) => {
      history.state = state;
      location.hash = hashOf(url);
    }),
  };
  return Object.assign(target, {
    location,
    history,
    setTimeout: ((handler: () => void, ms?: number) =>
      setTimeout(handler, ms)) as typeof setTimeout,
    clearTimeout: ((id?: ReturnType<typeof setTimeout>) =>
      clearTimeout(id)) as typeof clearTimeout,
  });
}

function createAdapter(
  engine: TFakeEngine,
  win: TFakeWindow | Window,
  options?: IRouteHistoryOptions
): RouteHistoryAdapter {
  return new RouteHistoryAdapter(
    engine as unknown as IEligiusEngine,
    win as unknown as Window,
    options
  );
}

describe('route hash codec', () => {
  test('given a name, when formatted, then the prefix comes first', () => {
    expect(formatRouteHash('#/', 'chapter-2')).toBe('#/chapter-2');
    expect(formatRouteHash('#!/', 'chapter-2')).toBe('#!/chapter-2');
  });

  test("given '', '#' or the bare prefix, when parsed, then it is empty", () => {
    expect(parseRouteHash('#/', '')).toEqual({kind: 'empty'});
    expect(parseRouteHash('#/', '#')).toEqual({kind: 'empty'});
    expect(parseRouteHash('#/', '#/')).toEqual({kind: 'empty'});
    expect(parseRouteHash('#!/', '#!/')).toEqual({kind: 'empty'});
  });

  test('given a hash without the prefix, when parsed, then it is foreign', () => {
    expect(parseRouteHash('#/', '#section')).toEqual({kind: 'foreign'});
    expect(parseRouteHash('#!/', '#/chapter-2')).toEqual({kind: 'foreign'});
  });

  test('given a prefixed hash, when parsed, then the name is the text up to the next slash', () => {
    expect(parseRouteHash('#/', '#/chapter-2')).toEqual({
      kind: 'route',
      name: 'chapter-2',
    });
    expect(parseRouteHash('#/', '#/chapter-2/12.5')).toEqual({
      kind: 'route',
      name: 'chapter-2',
    });
    expect(parseRouteHash('#!/', '#!/a%20b')).toEqual({
      kind: 'route',
      name: 'a%20b',
    });
  });
});

describe('RouteHistoryAdapter outgoing writes', () => {
  let engine: TFakeEngine;
  let win: TFakeWindow;

  beforeEach(() => {
    vi.useFakeTimers();
    engine = createFakeEngine();
    win = createFakeWindow();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test("given a connected adapter, when the engine emits routeChange(chapter-2, intro, 'navigate', 'push'), then windowRef.history.pushState is called with '#/chapter-2'", () => {
    // given
    const adapter = createAdapter(engine, win);
    adapter.connect();

    // when
    engine.emit('routeChange', chapter2, intro, 'navigate', 'push');

    // then
    expect(win.history.pushState).toHaveBeenCalledTimes(1);
    expect(win.history.pushState).toHaveBeenCalledWith(
      null,
      '',
      `${PAGE}#/chapter-2`
    );
    expect(win.history.replaceState).not.toHaveBeenCalled();
    expect(win.location.hash).toBe('#/chapter-2');
  });

  test("given history 'replace', when routeChange fires, then replaceState is called with the existing history.state and no pushState", () => {
    // given
    const state = win.history.state;
    createAdapter(engine, win).connect();

    // when
    engine.emit('routeChange', chapter2, intro, 'playback', 'replace');

    // then
    expect(win.history.replaceState).toHaveBeenCalledTimes(1);
    expect(win.history.replaceState).toHaveBeenCalledWith(
      state,
      '',
      `${PAGE}#/chapter-2`
    );
    expect(win.history.pushState).not.toHaveBeenCalled();
  });

  test("given history 'none' or route undefined, when routeChange fires, then nothing is written", () => {
    // given
    createAdapter(engine, win).connect();

    // when
    engine.emit('routeChange', chapter2, intro, 'navigate', 'none');
    engine.emit('routeChange', undefined, chapter2, 'switch', 'replace');
    engine.emit('routeChange', undefined, chapter2, 'navigate', 'push');
    vi.runAllTimers();

    // then
    expect(win.history.pushState).not.toHaveBeenCalled();
    expect(win.history.replaceState).not.toHaveBeenCalled();
    expect(win.location.hash).toBe('');
  });

  test('given a page with a <base> element, when a route changes, then only the hash of the address changes', () => {
    const base = document.createElement('base');
    base.href = 'http://localhost/assets/';
    document.head.append(base);
    const before = window.location.pathname;
    try {
      const engine = createFakeEngine();
      const adapter = createAdapter(engine, window);
      adapter.connect();
      engine.emit('routeChange', chapter2, intro, 'navigate', 'push');
      adapter.disconnect();

      expect(window.location.pathname).toBe(before);
      expect(window.location.hash).toBe('#/chapter-2');
    } finally {
      base.remove();
      window.history.replaceState(null, '', before);
    }
  });

  test("given location.hash '#/chapter-2', when routeChange(chapter-2, ..., 'navigate', 'push') fires, then nothing is written", () => {
    // given
    win.location.hash = '#/chapter-2';
    createAdapter(engine, win).connect();

    // when
    engine.emit('routeChange', chapter2, intro, 'navigate', 'push');
    engine.emit('routeChange', chapter2, intro, 'seek', 'replace');
    vi.runAllTimers();

    // then
    expect(win.history.pushState).not.toHaveBeenCalled();
    expect(win.history.replaceState).not.toHaveBeenCalled();
  });

  test('given ten replace changes within 100 ms, when the timers run, then replaceState was called twice and the URL shows the last route', () => {
    // given
    const routes = Array.from({length: 10}, (_, index) => ({
      name: `r${index}`,
      timelineUri: 'main',
      position: index,
      menu: true,
    }));
    engine = createFakeEngine(routes);
    createAdapter(engine, win).connect();

    // when
    routes.forEach((route, index) => {
      engine.emit(
        'routeChange',
        route,
        routes[index - 1],
        'playback',
        'replace'
      );
      vi.advanceTimersByTime(10);
    });
    expect(win.history.replaceState).toHaveBeenCalledTimes(1);
    vi.runAllTimers();

    // then
    expect(win.history.replaceState).toHaveBeenCalledTimes(2);
    expect(win.history.replaceState).toHaveBeenLastCalledWith(
      expect.anything(),
      '',
      `${PAGE}#/r9`
    );
    expect(win.location.hash).toBe('#/r9');
    expect(win.history.pushState).not.toHaveBeenCalled();
  });

  test('given a replace after the coalescing window has passed, when routeChange fires, then it is written at once', () => {
    // given
    createAdapter(engine, win).connect();
    engine.emit('routeChange', chapter2, intro, 'playback', 'replace');
    vi.advanceTimersByTime(300);

    // when
    engine.emit('routeChange', intro, chapter2, 'playback', 'replace');

    // then
    expect(win.history.replaceState).toHaveBeenCalledTimes(2);
    expect(win.location.hash).toBe('#/intro');
  });

  test("given a listener ahead of the adapter that stops the engine on chapter-2, when routeChange(chapter-2, 'playback', 'replace') fires, then the URL shows intro, also after the coalescing window", () => {
    // given: an event action that stops the engine runs inside the emit, so
    // the stop's route change reaches the adapter before the outer one
    engine.on('routeChange', route => {
      if (route === chapter2) {
        engine.emit('routeChange', intro, chapter2, 'stop', 'replace');
      }
    });
    createAdapter(engine, win).connect();
    engine.emit('routeChange', appendix, intro, 'playback', 'replace');
    expect(win.location.hash).toBe('#/appendix');

    // when
    engine.emit('routeChange', chapter2, appendix, 'playback', 'replace');
    vi.runAllTimers();

    // then
    expect(engine.currentRoute).toBe(intro);
    expect(win.location.hash).toBe('#/intro');
    expect(win.history.pushState).not.toHaveBeenCalled();
  });

  test("given a listener ahead of the adapter that stops the engine on chapter-2, when routeChange(chapter-2, 'navigate', 'push') fires, then nothing is pushed and the URL shows intro", () => {
    // given
    engine.on('routeChange', route => {
      if (route === chapter2) {
        engine.emit('routeChange', intro, chapter2, 'stop', 'replace');
      }
    });
    createAdapter(engine, win).connect();
    engine.emit('routeChange', appendix, intro, 'playback', 'replace');
    vi.runAllTimers();

    // when
    engine.emit('routeChange', chapter2, appendix, 'navigate', 'push');
    vi.runAllTimers();

    // then
    expect(win.history.pushState).not.toHaveBeenCalled();
    expect(win.location.hash).toBe('#/intro');
  });

  test('given a pending trailing replace, when a push change fires, then the pending hash is written to the entry being left first and the push follows', () => {
    // given: playback crossed into chapter-2 (written at once), then back
    // into intro within the coalescing window (pending)
    createAdapter(engine, win).connect();
    engine.emit('routeChange', chapter2, intro, 'playback', 'replace');
    engine.emit('routeChange', intro, chapter2, 'playback', 'replace');
    expect(win.history.replaceState).toHaveBeenCalledTimes(1);
    const writes: string[] = [];
    win.history.replaceState.mockImplementation(
      (state: unknown, _unused: string, url: string) => {
        writes.push(`replace ${hashOf(url)}`);
        win.history.state = state;
        win.location.hash = hashOf(url);
      }
    );
    win.history.pushState.mockImplementation(
      (state: unknown, _unused: string, url: string) => {
        writes.push(`push ${hashOf(url)}`);
        win.history.state = state;
        win.location.hash = hashOf(url);
      }
    );

    // when
    engine.emit('routeChange', appendix, intro, 'navigate', 'push');
    vi.runAllTimers();

    // then: Back returns to intro, where the user was
    expect(writes).toEqual(['replace #/intro', 'push #/appendix']);
    expect(win.location.hash).toBe('#/appendix');
  });

  test('given a pending trailing replace of the hash the URL already shows, when a push change fires, then only the push is written', () => {
    // given
    createAdapter(engine, win).connect();
    engine.emit('routeChange', chapter2, intro, 'playback', 'replace');
    engine.emit('routeChange', intro, chapter2, 'playback', 'replace');
    engine.emit('routeChange', chapter2, intro, 'playback', 'replace');
    expect(win.history.replaceState).toHaveBeenCalledTimes(1);

    // when
    engine.emit('routeChange', appendix, chapter2, 'navigate', 'push');
    vi.runAllTimers();

    // then
    expect(win.history.replaceState).toHaveBeenCalledTimes(1);
    expect(win.history.pushState).toHaveBeenCalledTimes(1);
    expect(win.location.hash).toBe('#/appendix');
  });

  test("given a pending trailing replace, when a 'none' change fires, then the trailing replace never runs", () => {
    // given
    createAdapter(engine, win).connect();
    engine.emit('routeChange', chapter2, intro, 'playback', 'replace');
    engine.emit('routeChange', intro, chapter2, 'playback', 'replace');
    win.location.hash = '#/appendix';

    // when
    engine.emit('routeChange', appendix, intro, 'navigate', 'none');
    vi.runAllTimers();

    // then
    expect(win.history.replaceState).toHaveBeenCalledTimes(1);
    expect(win.location.hash).toBe('#/appendix');
  });

  test('given a pending trailing replace back to the hash the URL shows, when the timers run, then nothing more is written', () => {
    // given
    createAdapter(engine, win).connect();
    engine.emit('routeChange', chapter2, intro, 'playback', 'replace');

    // when
    engine.emit('routeChange', intro, chapter2, 'playback', 'replace');
    engine.emit('routeChange', chapter2, intro, 'playback', 'replace');
    vi.runAllTimers();

    // then
    expect(win.history.replaceState).toHaveBeenCalledTimes(1);
    expect(win.location.hash).toBe('#/chapter-2');
  });

  test('given replaceState throwing SecurityError, when two replace changes fire, then nothing throws and console.warn was called once', () => {
    // given
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    win.history.replaceState.mockImplementation(() => {
      throw new DOMException('Too many calls', 'SecurityError');
    });
    createAdapter(engine, win).connect();

    // when
    expect(() => {
      engine.emit('routeChange', chapter2, intro, 'playback', 'replace');
      vi.advanceTimersByTime(300);
      engine.emit('routeChange', intro, chapter2, 'playback', 'replace');
      engine.emit('routeChange', chapter2, intro, 'playback', 'replace');
      vi.runAllTimers();
    }).not.toThrow();

    // then
    expect(win.history.replaceState).toHaveBeenCalledTimes(3);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('[RouteHistoryAdapter]');
  });

  test('given pushState throwing SecurityError, when a push change fires, then nothing throws and console.warn was called once', () => {
    // given
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    win.history.pushState.mockImplementation(() => {
      throw new DOMException('Too many calls', 'SecurityError');
    });
    createAdapter(engine, win).connect();

    // when
    expect(() => {
      engine.emit('routeChange', chapter2, intro, 'navigate', 'push');
      engine.emit('routeChange', appendix, chapter2, 'navigate', 'push');
    }).not.toThrow();

    // then
    expect(win.history.pushState).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  test("given prefix '#!/', when routeChange(chapter-2, ..., 'push') fires, then pushState writes '#!/chapter-2'; given prefix 'x/', when constructed, then it throws", () => {
    // given
    createAdapter(engine, win, {prefix: '#!/'}).connect();

    // when
    engine.emit('routeChange', chapter2, intro, 'navigate', 'push');

    // then
    expect(win.history.pushState).toHaveBeenCalledWith(
      null,
      '',
      `${PAGE}#!/chapter-2`
    );
    expect(() => createAdapter(engine, win, {prefix: 'x/'})).toThrow(
      /prefix 'x\/' must start with '#'/
    );
    expect(() =>
      createAdapter(engine, win, {prefix: 42 as unknown as string})
    ).toThrow(/must start with '#'/);
  });

  test("given no options or prefix '#!/', when the adapter is constructed, then prefix is '#/' or '#!/'", () => {
    expect(createAdapter(engine, win).prefix).toBe('#/');
    expect(createAdapter(engine, win, {prefix: '#!/'}).prefix).toBe('#!/');
  });

  test('given a fake window, when routes change, then the global window.history.pushState and replaceState are never called', () => {
    // given
    const globalPush = vi.spyOn(window.history, 'pushState');
    const globalReplace = vi.spyOn(window.history, 'replaceState');
    createAdapter(engine, win).connect();

    // when
    engine.emit('routeChange', chapter2, intro, 'navigate', 'push');
    engine.emit('routeChange', intro, chapter2, 'playback', 'replace');
    engine.emit('routeChange', chapter2, intro, 'playback', 'replace');
    vi.runAllTimers();

    // then
    expect(win.history.pushState).toHaveBeenCalledTimes(1);
    expect(win.history.replaceState).toHaveBeenCalledTimes(2);
    expect(globalPush).not.toHaveBeenCalled();
    expect(globalReplace).not.toHaveBeenCalled();
  });

  test('given an engine without routes, when connected, then no engine listener is added', () => {
    // given
    engine = createFakeEngine([]);
    const on = vi.spyOn(engine, 'on');
    const adapter = createAdapter(engine, win);

    // when
    adapter.connect();
    engine.emit('routeChange', chapter2, intro, 'navigate', 'push');

    // then
    expect(on).not.toHaveBeenCalled();
    expect(win.history.pushState).not.toHaveBeenCalled();
  });

  test('given a connected adapter, when connect is called again, then one routeChange writes once', () => {
    // given
    const adapter = createAdapter(engine, win);
    adapter.connect();

    // when
    adapter.connect();
    engine.emit('routeChange', chapter2, intro, 'navigate', 'push');

    // then
    expect(win.history.pushState).toHaveBeenCalledTimes(1);
  });

  test('given a disconnected adapter with a pending trailing replace, when the timers run or routeChange fires, then nothing is written; when disconnect is called twice, then it does not throw', () => {
    // given
    const adapter = createAdapter(engine, win);
    adapter.connect();
    engine.emit('routeChange', chapter2, intro, 'playback', 'replace');
    engine.emit('routeChange', intro, chapter2, 'playback', 'replace');
    expect(vi.getTimerCount()).toBe(1);

    // when
    adapter.disconnect();
    vi.runAllTimers();
    engine.emit('routeChange', appendix, intro, 'navigate', 'push');
    engine.emit('routeChange', intro, appendix, 'playback', 'replace');

    // then
    expect(vi.getTimerCount()).toBe(0);
    expect(win.history.replaceState).toHaveBeenCalledTimes(1);
    expect(win.history.pushState).not.toHaveBeenCalled();
    expect(win.location.hash).toBe('#/chapter-2');
    expect(() => adapter.disconnect()).not.toThrow();
  });

  test('given a disconnected adapter, when connect is called again, then it stays inert', () => {
    // given
    const adapter = createAdapter(engine, win);
    adapter.connect();
    adapter.disconnect();

    // when
    adapter.connect();
    engine.emit('routeChange', chapter2, intro, 'navigate', 'push');

    // then
    expect(win.history.pushState).not.toHaveBeenCalled();
  });
});

describe('RouteHistoryAdapter on the jsdom window', () => {
  // Captured before any test could stub `history`
  const realHistory = window.history;

  beforeEach(() => {
    vi.useFakeTimers();
    realHistory.replaceState(null, '', '#');
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test('given the real jsdom window, when 50 replace routeChanges fire, then history.length is unchanged, and when 1 push routeChange fires, then it grows by 1', () => {
    // given
    const engine = createFakeEngine();
    const adapter = createAdapter(engine, window);
    adapter.connect();
    const lengthBefore = realHistory.length;

    // when
    for (let index = 0; index < 50; index++) {
      const [route, previous] =
        index % 2 === 0 ? [chapter2, intro] : [intro, chapter2];
      engine.emit('routeChange', route, previous, 'playback', 'replace');
      vi.advanceTimersByTime(20);
    }
    vi.runAllTimers();

    // then
    expect(realHistory.length).toBe(lengthBefore);
    expect(window.location.hash).toBe('#/intro');

    // when
    engine.emit('routeChange', appendix, intro, 'navigate', 'push');

    // then
    expect(realHistory.length).toBe(lengthBefore + 1);
    expect(window.location.hash).toBe('#/appendix');
    adapter.disconnect();
  });
});

/**
 * Counts the listeners added to and removed from a fake window, so a spec can
 * prove nothing is left behind.
 */
function trackListeners(win: TFakeWindow): {active: () => number} {
  const active = new Set<string>();
  const add = win.addEventListener.bind(win);
  const remove = win.removeEventListener.bind(win);
  const key = (type: string, listener: unknown) =>
    `${type}:${String(listener)}`;
  win.addEventListener = ((type: string, listener: any, options?: any) => {
    active.add(key(type, listener));
    add(type, listener, options);
  }) as typeof win.addEventListener;
  win.removeEventListener = ((type: string, listener: any, options?: any) => {
    active.delete(key(type, listener));
    remove(type, listener, options);
  }) as typeof win.removeEventListener;
  return {active: () => active.size};
}

describe('RouteHistoryAdapter deep link on initialized', () => {
  let engine: TFakeEngine;
  let win: TFakeWindow;
  let adapter: RouteHistoryAdapter;

  beforeEach(() => {
    vi.useFakeTimers();
    engine = createFakeEngine();
    win = createFakeWindow();
    adapter = createAdapter(engine, win);
  });

  afterEach(() => {
    adapter.disconnect();
    vi.useRealTimers();
  });

  test("given location.hash '#/chapter-2' set after connect and before 'initialized', when the engine emits 'initialized', then navigate('chapter-2', {history: 'none'}) is called once and not before 'initialized'", () => {
    // given
    adapter.connect();
    win.location.hash = '#/chapter-2';
    expect(engine.navigate).not.toHaveBeenCalled();

    // when
    engine.emit('initialized');

    // then
    expect(engine.navigate).toHaveBeenCalledTimes(1);
    expect(engine.navigate).toHaveBeenCalledWith('chapter-2', {
      history: 'none',
    });
    expect(win.history.pushState).not.toHaveBeenCalled();
    expect(win.history.replaceState).not.toHaveBeenCalled();
  });

  test("given '#/chapter-9', when 'initialized' fires, then console.warn names 'chapter-9' with a did-you-mean, replaceState writes '#/intro' and navigate('intro', {history: 'none'}) is called, without pushState", () => {
    // given
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    win.location.hash = '#/chapter-9';
    adapter.connect();

    // when
    engine.emit('initialized');

    // then
    expect(warn).toHaveBeenCalledTimes(1);
    const message = String(warn.mock.calls[0][0]);
    expect(message).toContain("'chapter-9'");
    expect(message).toContain("Did you mean 'chapter-2'?");
    expect(message).toContain("'intro', 'chapter-2', 'appendix'");
    expect(win.history.replaceState).toHaveBeenCalledTimes(1);
    expect(win.history.replaceState).toHaveBeenCalledWith(
      expect.anything(),
      '',
      `${PAGE}#/intro`
    );
    expect(engine.navigate).toHaveBeenCalledTimes(1);
    expect(engine.navigate).toHaveBeenCalledWith('intro', {history: 'none'});
    expect(win.history.pushState).not.toHaveBeenCalled();
  });

  test("given the same unknown name on two 'initialized' emissions, when both fire, then it is warned once", () => {
    // given
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    adapter.connect();

    // when
    win.location.hash = '#/chapter-9';
    engine.emit('initialized');
    win.location.hash = '#/chapter-9';
    engine.emit('initialized');

    // then
    expect(warn).toHaveBeenCalledTimes(1);
    expect(engine.navigate).toHaveBeenCalledTimes(2);
  });

  test("given '#/a%20b' (not a valid name), when 'initialized' fires, then it is treated as unknown and nothing throws", () => {
    // given
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    win.location.hash = '#/a%20b';
    adapter.connect();

    // when
    expect(() => engine.emit('initialized')).not.toThrow();

    // then
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain("'a%20b'");
    expect(win.location.hash).toBe('#/intro');
    expect(engine.navigate).toHaveBeenCalledWith('intro', {history: 'none'});
  });

  test("given an empty hash and currentRoute intro, when 'initialized' fires, then replaceState writes '#/intro'", () => {
    // given
    adapter.connect();

    // when
    engine.emit('initialized');

    // then
    expect(win.history.replaceState).toHaveBeenCalledTimes(1);
    expect(win.history.replaceState).toHaveBeenCalledWith(
      expect.anything(),
      '',
      `${PAGE}#/intro`
    );
    expect(engine.navigate).not.toHaveBeenCalled();
    expect(win.history.pushState).not.toHaveBeenCalled();
  });

  test("given the bare prefix '#/' and currentRoute intro, when 'initialized' fires, then replaceState writes '#/intro'", () => {
    // given
    win.location.hash = '#/';
    adapter.connect();

    // when
    engine.emit('initialized');

    // then
    expect(win.location.hash).toBe('#/intro');
    expect(engine.navigate).not.toHaveBeenCalled();
  });

  test("given an empty hash and currentRoute undefined, when 'initialized' fires, then nothing is written", () => {
    // given
    engine.currentRoute = undefined;
    adapter.connect();

    // when
    engine.emit('initialized');

    // then
    expect(win.history.replaceState).not.toHaveBeenCalled();
    expect(win.history.pushState).not.toHaveBeenCalled();
    expect(engine.navigate).not.toHaveBeenCalled();
  });

  test("given '#section', when 'initialized' fires, then nothing is navigated or written", () => {
    // given
    win.location.hash = '#section';
    adapter.connect();

    // when
    engine.emit('initialized');

    // then
    expect(engine.navigate).not.toHaveBeenCalled();
    expect(win.history.replaceState).not.toHaveBeenCalled();
    expect(win.history.pushState).not.toHaveBeenCalled();
    expect(win.location.hash).toBe('#section');
  });

  test('given the deep-link navigate rejecting and currentRoute intro, when it settles, then one warn is logged and replaceState writes #/intro', async () => {
    // given
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    engine.navigate.mockRejectedValue(new Error('beyond the duration'));
    win.location.hash = '#/chapter-2';
    adapter.connect();

    // when
    engine.emit('initialized');
    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(1));

    // then
    expect(String(warn.mock.calls[0][0])).toContain("'chapter-2'");
    expect(warn.mock.calls[0]).toContainEqual(
      expect.objectContaining({message: 'beyond the duration'})
    );
    expect(win.history.replaceState).toHaveBeenCalledTimes(1);
    expect(win.history.replaceState).toHaveBeenCalledWith(
      expect.anything(),
      '',
      `${PAGE}#/intro`
    );
    expect(win.history.pushState).not.toHaveBeenCalled();
  });

  test('given the deep-link navigate rejecting and currentRoute undefined, when it settles, then one warn is logged and nothing is written', async () => {
    // given
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    engine.navigate.mockRejectedValue(new Error('cannot seek'));
    engine.currentRoute = undefined;
    win.location.hash = '#/chapter-2';
    adapter.connect();

    // when
    engine.emit('initialized');
    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(1));

    // then
    expect(win.history.replaceState).not.toHaveBeenCalled();
    expect(win.history.pushState).not.toHaveBeenCalled();
  });

  test('given the deep-link navigate rejecting after disconnect, when it settles, then nothing is logged or written', async () => {
    // given
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let reject: (error: Error) => void = () => {};
    engine.navigate.mockReturnValue(
      new Promise<void>((_resolve, rejectPromise) => {
        reject = rejectPromise;
      })
    );
    win.location.hash = '#/chapter-2';
    adapter.connect();
    engine.emit('initialized');

    // when
    adapter.disconnect();
    reject(new Error('destroyed'));
    await vi.advanceTimersByTimeAsync(0);

    // then
    expect(warn).not.toHaveBeenCalled();
    expect(win.history.replaceState).not.toHaveBeenCalled();
  });

  test("given a disconnected adapter, when 'initialized' fires, then nothing is navigated or written", () => {
    // given
    win.location.hash = '#/chapter-2';
    adapter.connect();
    adapter.disconnect();

    // when
    engine.emit('initialized');

    // then
    expect(engine.navigate).not.toHaveBeenCalled();
    expect(win.history.replaceState).not.toHaveBeenCalled();
  });

  test('given a pending trailing replace, when the empty-hash tag is written on initialized, then the trailing replace never overwrites it', () => {
    // given
    adapter.connect();
    engine.emit('routeChange', chapter2, intro, 'playback', 'replace');
    engine.emit('routeChange', appendix, chapter2, 'playback', 'replace');
    win.location.hash = '';
    engine.currentRoute = intro;

    // when
    engine.emit('initialized');
    vi.runAllTimers();

    // then
    expect(win.location.hash).toBe('#/intro');
  });

  test("given '#/chapter-2' and a navigation the host started during init still pending, when 'initialized' fires, then the deep link is not followed and the URL shows the current route", () => {
    // given: a click during a slow init queued navigate('appendix')
    adapter.connect();
    win.location.hash = '#/chapter-2';
    engine.currentRoute = intro;
    engine.navigationPending = true;
    engine.pushNavigationPending = true;

    // when
    engine.emit('initialized');

    // then
    expect(engine.navigate).not.toHaveBeenCalled();
    expect(win.history.replaceState).toHaveBeenCalledTimes(1);
    expect(win.location.hash).toBe('#/intro');
    expect(win.history.pushState).not.toHaveBeenCalled();
  });

  test("given '#/chapter-2' and only an automatic navigation pending (history 'replace', an event action on the 'init' route change), when 'initialized' fires, then the deep link is followed", () => {
    // given: an automatic navigation does not win over the deep link
    adapter.connect();
    win.location.hash = '#/chapter-2';
    engine.currentRoute = intro;
    engine.navigationPending = true;
    engine.pushNavigationPending = false;

    // when
    engine.emit('initialized');

    // then
    expect(engine.navigate).toHaveBeenCalledTimes(1);
    expect(engine.navigate).toHaveBeenCalledWith('chapter-2', {
      history: 'none',
    });
    expect(win.history.pushState).not.toHaveBeenCalled();
  });

  test("given an unknown '#/chapter-9' and a navigation pending, when 'initialized' fires, then nothing navigates, it is warned and the URL shows the current route", () => {
    // given
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    adapter.connect();
    win.location.hash = '#/chapter-9';
    engine.currentRoute = intro;
    engine.navigationPending = true;
    engine.pushNavigationPending = true;

    // when
    engine.emit('initialized');

    // then
    expect(engine.navigate).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain("'chapter-9'");
    expect(win.location.hash).toBe('#/intro');
  });

  test('given a connected adapter, when it is disconnected, then no listener remains on the fake window', () => {
    // given
    const listeners = trackListeners(win);
    adapter.connect();
    engine.emit('initialized');

    // when
    adapter.disconnect();

    // then
    expect(listeners.active()).toBe(0);
  });
});

describe('RouteHistoryAdapter window ownership', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test('given two adapters on one window, when both connect, then the second warns once and never writes; when the second disconnects, then the first still owns the window; when the first disconnects, then a third can claim it', () => {
    // given
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const win = createFakeWindow('#/chapter-2');
    const firstEngine = createFakeEngine();
    const secondEngine = createFakeEngine();
    const first = createAdapter(firstEngine, win);
    const second = createAdapter(secondEngine, win);

    // when
    first.connect();
    second.connect();
    second.connect();
    secondEngine.emit('initialized');
    secondEngine.emit('routeChange', appendix, intro, 'navigate', 'push');
    secondEngine.emit('routeChange', intro, appendix, 'playback', 'replace');

    // then
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toBe(
      '[RouteHistoryAdapter] another engine already owns the URL of this window; this engine will not sync it'
    );
    expect(secondEngine.navigate).not.toHaveBeenCalled();
    expect(win.history.pushState).not.toHaveBeenCalled();
    expect(win.history.replaceState).not.toHaveBeenCalled();

    // when
    second.disconnect();
    firstEngine.emit('routeChange', appendix, chapter2, 'navigate', 'push');

    // then
    expect(win.history.pushState).toHaveBeenCalledTimes(1);
    expect(win.location.hash).toBe('#/appendix');

    // when
    first.disconnect();
    const thirdEngine = createFakeEngine();
    const third = createAdapter(thirdEngine, win);
    third.connect();
    thirdEngine.emit('routeChange', chapter2, appendix, 'navigate', 'push');

    // then
    expect(warn).toHaveBeenCalledTimes(1);
    expect(win.history.pushState).toHaveBeenCalledTimes(2);
    expect(win.location.hash).toBe('#/chapter-2');
    third.disconnect();
  });

  test('given two adapters on two fake windows, when both connect, then both own their window', () => {
    // given
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const firstWin = createFakeWindow();
    const secondWin = createFakeWindow();
    const firstEngine = createFakeEngine();
    const secondEngine = createFakeEngine();
    const first = createAdapter(firstEngine, firstWin);
    const second = createAdapter(secondEngine, secondWin);

    // when
    first.connect();
    second.connect();
    firstEngine.emit('routeChange', chapter2, intro, 'navigate', 'push');
    secondEngine.emit('routeChange', appendix, intro, 'navigate', 'push');

    // then
    expect(warn).not.toHaveBeenCalled();
    expect(firstWin.location.hash).toBe('#/chapter-2');
    expect(secondWin.location.hash).toBe('#/appendix');
    first.disconnect();
    second.disconnect();
  });

  test('given an engine without routes on a window, when it connects, then it does not claim the window', () => {
    // given
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const win = createFakeWindow();
    const empty = createAdapter(createFakeEngine([]), win);
    const engine = createFakeEngine();
    const owner = createAdapter(engine, win);

    // when
    empty.connect();
    owner.connect();
    engine.emit('routeChange', chapter2, intro, 'navigate', 'push');

    // then
    expect(warn).not.toHaveBeenCalled();
    expect(win.history.pushState).toHaveBeenCalledTimes(1);
    empty.disconnect();
    owner.disconnect();
  });
});

describe('RouteHistoryAdapter Back, Forward and edited hashes', () => {
  let engine: TFakeEngine;
  let win: TFakeWindow;
  let adapter: RouteHistoryAdapter;

  /** Points the fake URL at a hash, as a traversal or an edit would. */
  function moveTo(hash: string): void {
    win.location.hash = hash;
  }

  function popstate(): void {
    win.dispatchEvent(new Event('popstate'));
  }

  function hashchange(): void {
    win.dispatchEvent(new Event('hashchange'));
  }

  /** Connects the adapter and lets the engine report it is initialised. */
  function connectInitialized(): void {
    adapter.connect();
    engine.emit('initialized');
    engine.navigate.mockClear();
    win.history.pushState.mockClear();
    win.history.replaceState.mockClear();
  }

  beforeEach(() => {
    vi.useFakeTimers();
    engine = createFakeEngine();
    win = createFakeWindow('#/intro');
    adapter = createAdapter(engine, win);
  });

  afterEach(() => {
    adapter.disconnect();
    vi.useRealTimers();
  });

  test("given currentRoute chapter-2 and the hash set to '#/intro', when popstate then hashchange are dispatched, then navigate('intro', {history: 'none'}) is called exactly once and nothing is written", () => {
    // given
    connectInitialized();
    engine.currentRoute = chapter2;
    moveTo('#/intro');

    // when
    popstate();
    hashchange();

    // then
    expect(engine.navigate).toHaveBeenCalledTimes(1);
    expect(engine.navigate).toHaveBeenCalledWith('intro', {history: 'none'});
    expect(win.history.pushState).not.toHaveBeenCalled();
    expect(win.history.replaceState).not.toHaveBeenCalled();
  });

  test("given only a hashchange to '#/appendix', when dispatched, then navigate('appendix', {history: 'none'}) is called once", () => {
    // given
    connectInitialized();
    moveTo('#/appendix');

    // when
    hashchange();

    // then
    expect(engine.navigate).toHaveBeenCalledTimes(1);
    expect(engine.navigate).toHaveBeenCalledWith('appendix', {
      history: 'none',
    });
  });

  test('given a popstate that the browser does not follow with a hashchange, when a later hashchange alone moves to another route, then it is navigated as well', () => {
    // given
    connectInitialized();
    moveTo('#/chapter-2');
    popstate();

    // when
    moveTo('#/appendix');
    hashchange();

    // then
    expect(engine.navigate).toHaveBeenCalledTimes(2);
    expect(engine.navigate).toHaveBeenLastCalledWith('appendix', {
      history: 'none',
    });
  });

  test("given currentRoute intro and a popstate to '#/intro', when dispatched, then navigate('intro', {history: 'none'}) is called (rewind)", () => {
    // given
    connectInitialized();
    engine.currentRoute = intro;
    moveTo('#/intro');

    // when
    popstate();

    // then
    expect(engine.navigate).toHaveBeenCalledTimes(1);
    expect(engine.navigate).toHaveBeenCalledWith('intro', {history: 'none'});
  });

  test("given a popstate to an empty hash, when dispatched, then navigate(routes[0].name, {history: 'none'}) is called", () => {
    // given
    connectInitialized();
    engine.currentRoute = chapter2;
    moveTo('');

    // when
    popstate();
    hashchange();

    // then
    expect(engine.navigate).toHaveBeenCalledTimes(1);
    expect(engine.navigate).toHaveBeenCalledWith('intro', {history: 'none'});
    expect(win.history.pushState).not.toHaveBeenCalled();
  });

  test("given the hash set to '#/nope', when hashchange is dispatched, then one warn is logged and replaceState restores '#/<currentRoute>'", () => {
    // given
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    connectInitialized();
    engine.currentRoute = chapter2;
    moveTo('#/nope');

    // when
    hashchange();

    // then
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain("'nope'");
    expect(String(warn.mock.calls[0][0])).toContain(
      "'intro', 'chapter-2', 'appendix'"
    );
    expect(win.history.replaceState).toHaveBeenCalledTimes(1);
    expect(win.history.replaceState).toHaveBeenCalledWith(
      expect.anything(),
      '',
      `${PAGE}#/chapter-2`
    );
    expect(win.location.hash).toBe('#/chapter-2');
    expect(engine.navigate).not.toHaveBeenCalled();
    expect(win.history.pushState).not.toHaveBeenCalled();
  });

  test('given the same unknown name edited in twice, when both hashchanges fire, then it is warned once and the URL is restored twice', () => {
    // given
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    connectInitialized();

    // when
    moveTo('#/nope');
    hashchange();
    moveTo('#/nope');
    hashchange();

    // then
    expect(warn).toHaveBeenCalledTimes(1);
    expect(win.history.replaceState).toHaveBeenCalledTimes(2);
    expect(win.location.hash).toBe('#/intro');
  });

  test("given a popstate to '#/nope' restored to the current route, when the browser's following hashchange arrives, then nothing navigates", () => {
    // given
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    connectInitialized();
    engine.currentRoute = chapter2;
    moveTo('#/nope');

    // when
    popstate();
    hashchange();

    // then
    expect(win.location.hash).toBe('#/chapter-2');
    expect(engine.navigate).not.toHaveBeenCalled();
    expect(win.history.replaceState).toHaveBeenCalledTimes(1);
  });

  test("given a popstate to '#section', when dispatched, then nothing is navigated or written", () => {
    // given
    connectInitialized();
    moveTo('#section');

    // when
    popstate();
    hashchange();
    vi.runAllTimers();

    // then
    expect(engine.navigate).not.toHaveBeenCalled();
    expect(win.history.pushState).not.toHaveBeenCalled();
    expect(win.history.replaceState).not.toHaveBeenCalled();
    expect(win.location.hash).toBe('#section');
  });

  test('given a pending trailing replace, when popstate is dispatched, then the trailing replace never runs', async () => {
    // given: the deep-link navigation has settled (replaces are held
    // while it is pending)
    connectInitialized();
    await vi.advanceTimersByTimeAsync(0);
    engine.emit('routeChange', chapter2, intro, 'playback', 'replace');
    engine.emit('routeChange', appendix, chapter2, 'playback', 'replace');
    expect(win.history.replaceState).toHaveBeenCalledTimes(1);
    moveTo('#/intro');

    // when
    popstate();
    vi.runAllTimers();

    // then
    expect(win.history.replaceState).toHaveBeenCalledTimes(1);
    expect(win.location.hash).toBe('#/intro');
    expect(engine.navigate).toHaveBeenCalledWith('intro', {history: 'none'});
  });

  test("given a popstate before 'initialized', when dispatched, then navigate is not called", () => {
    // given
    adapter.connect();
    moveTo('#/chapter-2');

    // when
    popstate();
    hashchange();

    // then
    expect(engine.navigate).not.toHaveBeenCalled();
    expect(win.history.pushState).not.toHaveBeenCalled();
    expect(win.history.replaceState).not.toHaveBeenCalled();
  });

  test("given a popstate to '#/appendix' and navigate rejecting, when it settles, then one warn is logged and the hash is restored to currentRoute", async () => {
    // given
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    connectInitialized();
    engine.currentRoute = chapter2;
    engine.navigate.mockRejectedValue(new Error('beyond the duration'));
    moveTo('#/appendix');

    // when
    popstate();
    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(1));
    hashchange();

    // then
    expect(String(warn.mock.calls[0][0])).toContain("'appendix'");
    expect(win.history.replaceState).toHaveBeenCalledTimes(1);
    expect(win.history.replaceState).toHaveBeenCalledWith(
      expect.anything(),
      '',
      `${PAGE}#/chapter-2`
    );
    expect(win.location.hash).toBe('#/chapter-2');
    expect(win.history.pushState).not.toHaveBeenCalled();
    expect(engine.navigate).toHaveBeenCalledTimes(1);
  });

  test("given two popstates while the first navigate is pending, when routeChanges with history 'none' arrive, then pushState is never called", async () => {
    // given
    const pending: Array<() => void> = [];
    connectInitialized();
    engine.navigate.mockImplementation(
      () => new Promise<void>(resolve => pending.push(resolve))
    );
    engine.currentRoute = chapter2;

    // when
    moveTo('#/intro');
    popstate();
    moveTo('#/appendix');
    popstate();
    engine.emit('routeChange', intro, chapter2, 'navigate', 'none');
    engine.emit('routeChange', appendix, intro, 'navigate', 'none');
    pending.forEach(resolve => resolve());
    await vi.advanceTimersByTimeAsync(0);
    vi.runAllTimers();

    // then
    expect(engine.navigate).toHaveBeenCalledTimes(2);
    expect(engine.navigate).toHaveBeenNthCalledWith(1, 'intro', {
      history: 'none',
    });
    expect(engine.navigate).toHaveBeenNthCalledWith(2, 'appendix', {
      history: 'none',
    });
    expect(win.history.pushState).not.toHaveBeenCalled();
    expect(win.history.replaceState).not.toHaveBeenCalled();
    expect(win.location.hash).toBe('#/appendix');
  });

  test("given a popstate to '#/appendix' whose navigation is still preparing another timeline, when the old timeline's playback replaces the route meanwhile, then the traversed entry is not overwritten", async () => {
    // given
    let finish = () => {};
    connectInitialized();
    engine.currentRoute = intro;
    engine.navigate.mockImplementation(
      () =>
        new Promise<void>(resolve => {
          finish = resolve;
        })
    );
    moveTo('#/appendix');
    popstate();
    hashchange();

    // when: main keeps playing into chapter-2, then the switch completes
    engine.emit('routeChange', chapter2, intro, 'playback', 'replace');
    vi.runAllTimers();
    expect(win.location.hash).toBe('#/appendix');
    engine.currentRoute = appendix;
    engine.emit('routeChange', appendix, chapter2, 'navigate', 'none');
    finish();
    await vi.advanceTimersByTimeAsync(0);
    vi.runAllTimers();

    // then
    expect(win.history.replaceState).not.toHaveBeenCalled();
    expect(win.history.pushState).not.toHaveBeenCalled();
    expect(win.location.hash).toBe('#/appendix');
  });

  test('given a popstate whose navigation is superseded by a seek, when the seek replaces the route while the navigation is pending, then the URL shows the route the engine ended on once it settles', async () => {
    // given
    let finish = () => {};
    connectInitialized();
    engine.currentRoute = intro;
    engine.navigate.mockImplementation(
      () =>
        new Promise<void>(resolve => {
          finish = resolve;
        })
    );
    moveTo('#/appendix');
    popstate();

    // when: a seek into chapter-2 supersedes the navigation
    engine.currentRoute = chapter2;
    engine.emit('routeChange', chapter2, intro, 'seek', 'replace');
    expect(win.location.hash).toBe('#/appendix');
    finish();
    await vi.advanceTimersByTimeAsync(0);

    // then
    expect(win.history.replaceState).toHaveBeenCalledTimes(1);
    expect(win.location.hash).toBe('#/chapter-2');
    expect(win.history.pushState).not.toHaveBeenCalled();
  });

  test('given a disconnected adapter, when popstate is dispatched, then navigate is not called and the URL is unchanged', () => {
    // given
    const listeners = trackListeners(win);
    connectInitialized();
    expect(listeners.active()).toBe(2);
    adapter.disconnect();
    moveTo('#/nope');

    // when
    popstate();
    hashchange();

    // then
    expect(engine.navigate).not.toHaveBeenCalled();
    expect(win.history.pushState).not.toHaveBeenCalled();
    expect(win.history.replaceState).not.toHaveBeenCalled();
    expect(win.location.hash).toBe('#/nope');
    expect(listeners.active()).toBe(0);
  });

  test('given a second adapter that does not own the window, when popstate is dispatched, then its engine is not navigated', () => {
    // given
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    connectInitialized();
    const otherEngine = createFakeEngine();
    const other = createAdapter(otherEngine, win);
    other.connect();
    otherEngine.emit('initialized');
    moveTo('#/chapter-2');

    // when
    popstate();

    // then
    expect(otherEngine.navigate).not.toHaveBeenCalled();
    expect(engine.navigate).toHaveBeenCalledTimes(1);
    other.disconnect();
  });
});
