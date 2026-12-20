import {checkShape} from '@importer/registration-shape.ts';
import {
  createRecordingRendererClass,
  fireContextLost,
  fireContextRestored,
  installFakeContexts,
  setElementSize,
} from '@test/fixtures/canvas-factory.ts';
import {createMockEventbus} from '@test/fixtures/eventbus-factory.ts';
import {
  stubIntersectionObserver,
  stubMatchMedia,
  stubResizeObserver,
} from '@test/fixtures/observer-factory.ts';
import {describe, expect, test, vi} from 'vitest';
import type {IProjectedPoint} from '@/controllers/types.ts';

// The globals as the environment provides them, before any test stubs one.
// jsdom has none of the three constructors locally, but the cleanup check
// must not depend on that: it only checks that unstubGlobals restored them.
const originalGlobals = {
  ResizeObserver: globalThis.ResizeObserver,
  IntersectionObserver: globalThis.IntersectionObserver,
  matchMedia: globalThis.matchMedia,
  devicePixelRatio: globalThis.devicePixelRatio,
};

function createCanvas(): HTMLCanvasElement {
  return document.createElement('canvas');
}

describe('canvas-factory', () => {
  describe('installFakeContexts', () => {
    test('given installFakeContexts(), when a canvas calls getContext(webgl2) twice, then the same fake is returned and its WEBGL_lose_context.loseContext is a spy', () => {
      const fakes = installFakeContexts();
      const canvas = createCanvas();

      const first = canvas.getContext('webgl2');
      const second = canvas.getContext('webgl2');

      expect(first).not.toBeNull();
      expect(second).toBe(first);
      expect(fakes.contextFor(canvas)).toBe(first);
      expect(fakes.getContextSpy).toHaveBeenCalledTimes(2);
      const extension = first!.getExtension('WEBGL_lose_context');
      expect(vi.isMockFunction(extension!.loseContext)).toBe(true);
      expect(first!.getExtension('WEBGL_lose_context')).toBe(extension);
    });

    test('given failNext(webgl2), then the next getContext(webgl2) returns null and the one after returns the fake', () => {
      const fakes = installFakeContexts();
      const canvas = createCanvas();

      fakes.failNext('webgl2');

      expect(canvas.getContext('webgl2')).toBeNull();
      const fake = canvas.getContext('webgl2');
      expect(fake).not.toBeNull();
      expect(fakes.contextFor(canvas, 'webgl2')).toBe(fake);
    });

    test('given failNext(webgl2), when a 2d context is requested, then it is still created', () => {
      const fakes = installFakeContexts();
      fakes.failNext('webgl2');

      expect(createCanvas().getContext('2d')).not.toBeNull();
      expect(createCanvas().getContext('webgl2')).toBeNull();
    });

    test('given two canvases, then each gets its own fake per type', () => {
      const fakes = installFakeContexts();
      const a = createCanvas();
      const b = createCanvas();

      const gl = a.getContext('webgl');
      const ctx = a.getContext('2d');

      expect(b.getContext('webgl')).not.toBe(gl);
      expect(fakes.contextFor(a, 'webgl')).toBe(gl);
      expect(fakes.contextFor(a, '2d')).toBe(ctx);
      expect(fakes.contextFor(createCanvas())).toBeUndefined();
    });

    test('given a 2d fake, then it records clearRect, fillRect, drawImage and setTransform', () => {
      installFakeContexts();
      const ctx = createCanvas().getContext('2d')!;

      ctx.clearRect(0, 0, 10, 10);
      ctx.setTransform(1, 0, 0, 1, 0, 0);

      expect(ctx.clearRect).toHaveBeenCalledWith(0, 0, 10, 10);
      expect(ctx.setTransform).toHaveBeenCalledTimes(1);
      expect(vi.isMockFunction(ctx.fillRect)).toBe(true);
      expect(vi.isMockFunction(ctx.drawImage)).toBe(true);
    });

    test('given a webgl fake, when loseContext and restoreContext are called, then isContextLost follows', () => {
      installFakeContexts();
      const gl = createCanvas().getContext('webgl')!;
      const extension = gl.getExtension('WEBGL_lose_context')!;

      expect(gl.isContextLost()).toBe(false);
      extension.loseContext();
      expect(gl.isContextLost()).toBe(true);
      extension.restoreContext();
      expect(gl.isContextLost()).toBe(false);
      expect(gl.getExtension('OES_texture_float')).toBeNull();
    });

    test('given contextAttributes, then the fake records them', () => {
      const fakes = installFakeContexts();
      const canvas = createCanvas();

      canvas.getContext('webgl2', {antialias: false});

      expect(fakes.getContextSpy).toHaveBeenCalledWith('webgl2', {
        antialias: false,
      });
      expect(fakes.contextFor(canvas)?.canvas).toBe(canvas);
    });
  });

  describe('context events', () => {
    test('given a listener that calls preventDefault, when fireContextLost(canvas, webgl2) runs, then the returned event is defaultPrevented', () => {
      const canvas = createCanvas();
      canvas.addEventListener('webglcontextlost', event =>
        event.preventDefault()
      );

      const event = fireContextLost(canvas, 'webgl2');

      expect(event.type).toBe('webglcontextlost');
      expect(event.defaultPrevented).toBe(true);
    });

    test('given no listener, when fireContextRestored(canvas, webgl) runs, then a webglcontextrestored event is returned that was not prevented', () => {
      const canvas = createCanvas();
      const listener = vi.fn();
      canvas.addEventListener('webglcontextrestored', listener);

      const event = fireContextRestored(canvas, 'webgl');

      expect(event.type).toBe('webglcontextrestored');
      expect(event.cancelable).toBe(true);
      expect(event.defaultPrevented).toBe(false);
      expect(listener).toHaveBeenCalledWith(event);
    });

    test('given a 2d canvas, then the events are contextlost and contextrestored', () => {
      const canvas = createCanvas();

      expect(fireContextLost(canvas, '2d').type).toBe('contextlost');
      expect(fireContextRestored(canvas, '2d').type).toBe('contextrestored');
    });
  });

  describe('setElementSize', () => {
    test('given setElementSize(div, 400, 300), then div.clientWidth is 400 and div.clientHeight is 300', () => {
      const div = document.createElement('div');

      setElementSize(div, 400, 300);

      expect(div.clientWidth).toBe(400);
      expect(div.clientHeight).toBe(300);
    });

    test('given a sized element, when it is sized again and its getter is spied on, then the new size is read through the spy', () => {
      const div = document.createElement('div');
      setElementSize(div, 400, 300);
      setElementSize(div, 50, 20);

      const getter = vi.spyOn(div, 'clientWidth', 'get');

      expect(div.clientWidth).toBe(50);
      expect(getter).toHaveBeenCalledTimes(1);
    });
  });

  describe('createRecordingRendererClass', () => {
    test('given createRecordingRendererClass(), then checkShape(renderer, thatClass) returns undefined', () => {
      const Renderer = createRecordingRendererClass();

      expect(checkShape('renderer', Renderer)).toBeUndefined();
    });

    test('given every optional hook left out, then checkShape still passes and the prototype lacks them', () => {
      const Renderer = createRecordingRendererClass({
        omit: [
          'resize',
          'setParameter',
          'project',
          'contextLost',
          'contextRestored',
        ],
      });
      const renderer = new Renderer(createMockEventbus());

      expect(checkShape('renderer', Renderer)).toBeUndefined();
      expect(renderer.resize).toBeUndefined();
      expect(renderer.setParameter).toBeUndefined();
      expect(renderer.project).toBeUndefined();
      expect(renderer.contextLost).toBeUndefined();
      expect(renderer.contextRestored).toBeUndefined();
    });

    test('given createRecordingRendererClass({anchors: {ISS: [5, 6]}}), when an instance projects ISS and Mars, then ISS returns true with x 5 and y 6 and Mars returns false', () => {
      const Renderer = createRecordingRendererClass({anchors: {ISS: [5, 6]}});
      const renderer = new Renderer(createMockEventbus());
      const out: IProjectedPoint = {x: -1, y: -1, visible: false};

      expect(renderer.project!('ISS', out)).toBe(true);
      expect(out).toEqual({x: 5, y: 6, visible: true});
      expect(renderer.project!('Mars', out)).toBe(false);
    });

    test('given the default projector, when a point is projected, then it writes 0, 0, visible and returns true', () => {
      const Renderer = createRecordingRendererClass();
      const renderer = new Renderer(createMockEventbus());
      const out: IProjectedPoint = {x: 9, y: 9, visible: false};

      expect(renderer.project!([1, 2, 3], out)).toBe(true);
      expect(out).toEqual({x: 0, y: 0, visible: true});
    });

    test('given a custom projector, then project delegates to it', () => {
      const projector = vi.fn((_anchor: unknown, out: IProjectedPoint) => {
        out.x = 42;
        return true;
      });
      const Renderer = createRecordingRendererClass({projector});
      const renderer = new Renderer(createMockEventbus());
      const out: IProjectedPoint = {x: 0, y: 0, visible: true};

      renderer.project!('anything', out);

      expect(out.x).toBe(42);
      expect(projector).toHaveBeenCalledWith('anything', out);
    });

    test('given configured properties, then instances expose them, and unconfigured ones are absent', () => {
      const Configured = createRecordingRendererClass({
        contextType: '2d',
        contextAttributes: {alpha: false},
        continuous: true,
        parameterNames: ['zoom'],
      });
      const configured = new Configured(createMockEventbus());
      const plain = new (createRecordingRendererClass())(createMockEventbus());

      expect(configured.contextType).toBe('2d');
      expect(configured.contextAttributes).toEqual({alpha: false});
      expect(configured.continuous).toBe(true);
      expect(configured.parameterNames).toEqual(['zoom']);
      expect('contextType' in plain).toBe(false);
      expect('parameterNames' in plain).toBe(false);
    });

    test('given two instances, then both are listed, keep their eventbus and their calls go to one ordered log', () => {
      const Renderer = createRecordingRendererClass();
      const eventbus = createMockEventbus();
      const a = new Renderer(eventbus);
      const b = new Renderer(eventbus);
      const context = {} as never;

      void a.setup(context);
      b.render({} as never);
      a.setParameter!('zoom', 2);
      a.dispose();

      expect(Renderer.instances).toEqual([a, b]);
      expect(a.eventbus).toBe(eventbus);
      expect(Renderer.calls.map(call => call.method)).toEqual([
        'setup',
        'render',
        'setParameter',
        'dispose',
      ]);
      expect(Renderer.calls[2]).toEqual({
        method: 'setParameter',
        renderer: a,
        args: ['zoom', 2],
      });
      expect(a.spies.setup).toHaveBeenCalledWith(context);
      expect(b.spies.setup).not.toHaveBeenCalled();
    });

    test('given a spy implementation, then the prototype method uses it', () => {
      const Renderer = createRecordingRendererClass();
      const renderer = new Renderer(createMockEventbus());
      renderer.spies.render.mockImplementation(() => {
        throw new Error('boom');
      });

      expect(() => renderer.render({} as never)).toThrow('boom');
      expect(Renderer.calls).toHaveLength(1);
    });

    test('given deferredSetup, when setup is called, then it stays pending until resolve, and reject rejects the next one', async () => {
      const Renderer = createRecordingRendererClass({deferredSetup: true});
      const renderer = new Renderer(createMockEventbus());

      const first = renderer.setup({} as never) as Promise<void>;
      const settled = vi.fn();
      void first.then(settled);
      await Promise.resolve();
      expect(settled).not.toHaveBeenCalled();

      renderer.setupDeferred!.resolve();
      await first;
      expect(settled).toHaveBeenCalled();

      const second = renderer.setup({} as never) as Promise<void>;
      renderer.setupDeferred!.reject(new Error('shader'));
      await expect(second).rejects.toThrow('shader');
    });

    test('given no deferredSetup, then setup returns undefined and setupDeferred is undefined', () => {
      const Renderer = createRecordingRendererClass();
      const renderer = new Renderer(createMockEventbus());

      expect(renderer.setup({} as never)).toBeUndefined();
      expect(renderer.setupDeferred).toBeUndefined();
    });
  });
});

describe('observer-factory', () => {
  test('given the vmThreads pool, then document.defaultView is the global object, so vi.stubGlobal reaches code that reads ownerDocument.defaultView', () => {
    expect(document.defaultView).toBe(globalThis);
  });

  describe('stubResizeObserver', () => {
    test('given stubResizeObserver(), then document.defaultView.ResizeObserver is the stub and trigger(target, {width: 10, height: 5}) calls the callback with that contentRect', () => {
      const resize = stubResizeObserver();
      const target = document.createElement('div');
      const callback = vi.fn();

      const win = document.defaultView!;
      expect(win.ResizeObserver).toBe(globalThis.ResizeObserver);
      const observer = new win.ResizeObserver(callback);
      observer.observe(target);

      expect(resize.instances).toEqual([observer]);
      expect(resize.instances[0].observe).toHaveBeenCalledWith(target);

      resize.trigger(target, {width: 10, height: 5});

      expect(callback).toHaveBeenCalledTimes(1);
      const [entries, receivedObserver] = callback.mock.calls[0];
      expect(receivedObserver).toBe(observer);
      expect(entries).toHaveLength(1);
      expect(entries[0].target).toBe(target);
      expect(entries[0].contentRect).toMatchObject({width: 10, height: 5});
    });

    test('given an unobserved or disconnected target, when trigger runs, then the callback is not called', () => {
      const resize = stubResizeObserver();
      const a = document.createElement('div');
      const b = document.createElement('div');
      const callback = vi.fn();
      const observer = new ResizeObserver(callback);
      observer.observe(a);
      observer.observe(b);

      observer.unobserve(a);
      expect(resize.trigger(a, {width: 1, height: 1})).toBe(0);

      observer.disconnect();
      expect(resize.trigger(b, {width: 1, height: 1})).toBe(0);
      expect(callback).not.toHaveBeenCalled();
      expect(resize.instances[0].disconnect).toHaveBeenCalledTimes(1);
    });
  });

  describe('stubIntersectionObserver', () => {
    test('given stubIntersectionObserver(), when setIntersecting(target, false) runs, then the callback receives isIntersecting false', () => {
      const intersection = stubIntersectionObserver();
      const target = document.createElement('div');
      const callback = vi.fn();

      const win = document.defaultView!;
      const observer = new win.IntersectionObserver(callback);
      observer.observe(target);

      intersection.setIntersecting(target, false);

      expect(intersection.instances).toEqual([observer]);
      expect(callback).toHaveBeenCalledTimes(1);
      const [entries, receivedObserver] = callback.mock.calls[0];
      expect(receivedObserver).toBe(observer);
      expect(entries[0]).toMatchObject({target, isIntersecting: false});
    });

    test('given a disconnected observer, when setIntersecting runs, then the callback is not called', () => {
      const intersection = stubIntersectionObserver();
      const target = document.createElement('div');
      const callback = vi.fn();
      const observer = new IntersectionObserver(callback);
      observer.observe(target);
      observer.disconnect();

      expect(intersection.setIntersecting(target, true)).toBe(0);
      expect(callback).not.toHaveBeenCalled();
    });
  });

  describe('stubMatchMedia', () => {
    test('given stubMatchMedia() at ratio 1, when setPixelRatio(2) runs, then devicePixelRatio is 2 and the (resolution: 1dppx) query fired change', () => {
      const media = stubMatchMedia();
      const win = document.defaultView!;
      expect(win.devicePixelRatio).toBe(1);
      const query = win.matchMedia(`(resolution: ${win.devicePixelRatio}dppx)`);
      const listener = vi.fn();
      query.addEventListener('change', listener);

      media.setPixelRatio(2);

      expect(win.devicePixelRatio).toBe(2);
      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener.mock.calls[0][0]).toMatchObject({
        type: 'change',
        media: '(resolution: 1dppx)',
        matches: false,
      });
      expect(query.matches).toBe(false);
    });

    test('given one query string asked twice, then the same MediaQueryList is returned and queries() lists it once', () => {
      const media = stubMatchMedia();

      const a = matchMedia('(resolution: 1dppx)');
      const b = matchMedia('(resolution: 1dppx)');

      expect(a).toBe(b);
      expect(a.matches).toBe(true);
      expect(matchMedia('(resolution: 3dppx)').matches).toBe(false);
      expect(media.queries().map(query => query.media)).toEqual([
        '(resolution: 1dppx)',
        '(resolution: 3dppx)',
      ]);
    });

    test('given a removed listener, then it is not called and listeners() is empty', () => {
      const media = stubMatchMedia({pixelRatio: 2});
      const query = matchMedia('(resolution: 2dppx)');
      const listener = vi.fn();
      query.addEventListener('change', listener);
      query.removeEventListener('change', listener);

      media.setPixelRatio(1);

      expect(listener).not.toHaveBeenCalled();
      expect(media.queries()[0].listeners()).toEqual([]);
      expect(media.queries()[0].addEventListener).toHaveBeenCalledTimes(1);
      expect(media.queries()[0].removeEventListener).toHaveBeenCalledTimes(1);
    });

    test('given a listener that registers on the new ratio while handling change, then the new query is not fired in the same change', () => {
      const media = stubMatchMedia();
      const added = vi.fn();
      matchMedia('(resolution: 1dppx)').addEventListener('change', () => {
        matchMedia('(resolution: 2dppx)').addEventListener('change', added);
      });

      media.setPixelRatio(2);

      expect(added).not.toHaveBeenCalled();
      expect(matchMedia('(resolution: 2dppx)').matches).toBe(true);
    });
  });
});

describe('observer-factory cleanup', () => {
  test('given stubs installed by earlier tests in this file, then unstubGlobals restored the globals the environment provided', () => {
    expect(globalThis.ResizeObserver).toBe(originalGlobals.ResizeObserver);
    expect(globalThis.IntersectionObserver).toBe(
      originalGlobals.IntersectionObserver
    );
    expect(globalThis.matchMedia).toBe(originalGlobals.matchMedia);
    expect(globalThis.devicePixelRatio).toBe(originalGlobals.devicePixelRatio);
  });
});
