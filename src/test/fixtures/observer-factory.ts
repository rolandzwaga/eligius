import {type Mock, vi} from 'vitest';

/**
 * Fakes for the observers and media queries jsdom does not implement
 * (`ResizeObserver`, `IntersectionObserver`, `matchMedia`). Each `stub...`
 * function installs its fake with `vi.stubGlobal`, so the `unstubGlobals`
 * setting removes it after the test. Call them inside the test or a
 * `beforeEach`.
 *
 * Code under test that reads constructors from
 * `element.ownerDocument.defaultView` sees the same fakes, because under the
 * `vmThreads` pool the document's window is the global object;
 * `src/test/unit/fixtures/canvas-observer-fixtures.spec.ts` locks that.
 */

/** The size {@link IResizeObserverStub.trigger} reports. */
export interface IObservedSize {
  width: number;
  height: number;
}

/** One fake `ResizeObserver`. */
export interface IFakeResizeObserver extends ResizeObserver {
  readonly callback: ResizeObserverCallback;
  /** The elements observed now. */
  readonly targets: Set<Element>;
  observe: Mock<(target: Element, options?: ResizeObserverOptions) => void>;
  unobserve: Mock<(target: Element) => void>;
  disconnect: Mock<() => void>;
}

/** What {@link stubResizeObserver} returns. */
export interface IResizeObserverStub {
  /** Every constructed observer, in construction order. */
  instances: IFakeResizeObserver[];
  /**
   * Calls the callback of every observer that observes `target` with one
   * entry whose `contentRect` (and box sizes) report `size`. It does not
   * change the element's `clientWidth`; use `setElementSize` from
   * `canvas-factory.ts` for that.
   *
   * @param target - The observed element
   * @param size - The reported content size
   * @returns the number of callbacks called
   */
  trigger(target: Element, size: IObservedSize): number;
}

/**
 * Installs a fake `ResizeObserver`. Nothing is reported on `observe`; call
 * `trigger` for every notification the test needs.
 *
 * @returns the instances and `trigger`
 */
export function stubResizeObserver(): IResizeObserverStub {
  const instances: IFakeResizeObserver[] = [];

  class FakeResizeObserver implements IFakeResizeObserver {
    readonly targets = new Set<Element>();
    readonly observe = vi.fn((target: Element) => {
      this.targets.add(target);
    });
    readonly unobserve = vi.fn((target: Element) => {
      this.targets.delete(target);
    });
    readonly disconnect = vi.fn(() => {
      this.targets.clear();
    });

    constructor(readonly callback: ResizeObserverCallback) {
      instances.push(this);
    }
  }

  vi.stubGlobal('ResizeObserver', FakeResizeObserver);

  return {
    instances,
    trigger(target, {width, height}) {
      let count = 0;
      for (const observer of [...instances]) {
        if (!observer.targets.has(target)) {
          continue;
        }
        const box = [{inlineSize: width, blockSize: height}];
        const entry = {
          target,
          contentRect: createRect(width, height),
          contentBoxSize: box,
          borderBoxSize: box,
          devicePixelContentBoxSize: box,
        } as unknown as ResizeObserverEntry;
        count++;
        observer.callback([entry], observer);
      }
      return count;
    },
  };
}

/** One fake `IntersectionObserver`. */
export interface IFakeIntersectionObserver extends IntersectionObserver {
  readonly callback: IntersectionObserverCallback;
  /** The options passed to the constructor. */
  readonly options: IntersectionObserverInit | undefined;
  /** The elements observed now. */
  readonly targets: Set<Element>;
  observe: Mock<(target: Element) => void>;
  unobserve: Mock<(target: Element) => void>;
  disconnect: Mock<() => void>;
  takeRecords: Mock<() => IntersectionObserverEntry[]>;
}

/** What {@link stubIntersectionObserver} returns. */
export interface IIntersectionObserverStub {
  /** Every constructed observer, in construction order. */
  instances: IFakeIntersectionObserver[];
  /**
   * Calls the callback of every observer that observes `target` with one
   * entry reporting `intersecting` (`intersectionRatio` 1 or 0).
   *
   * @param target - The observed element
   * @param intersecting - Whether the element is on screen
   * @returns the number of callbacks called
   */
  setIntersecting(target: Element, intersecting: boolean): number;
}

/**
 * Installs a fake `IntersectionObserver`. Nothing is reported on `observe`;
 * call `setIntersecting` for every notification the test needs.
 *
 * @returns the instances and `setIntersecting`
 */
export function stubIntersectionObserver(): IIntersectionObserverStub {
  const instances: IFakeIntersectionObserver[] = [];

  class FakeIntersectionObserver implements IFakeIntersectionObserver {
    readonly root = null;
    readonly rootMargin = '0px';
    readonly scrollMargin = '0px';
    readonly thresholds = [0];
    readonly targets = new Set<Element>();
    readonly observe = vi.fn((target: Element) => {
      this.targets.add(target);
    });
    readonly unobserve = vi.fn((target: Element) => {
      this.targets.delete(target);
    });
    readonly disconnect = vi.fn(() => {
      this.targets.clear();
    });
    readonly takeRecords = vi.fn((): IntersectionObserverEntry[] => []);
    readonly options: IntersectionObserverInit | undefined;

    constructor(
      readonly callback: IntersectionObserverCallback,
      options?: IntersectionObserverInit
    ) {
      this.options = options;
      instances.push(this);
    }
  }

  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);

  return {
    instances,
    setIntersecting(target, intersecting) {
      let count = 0;
      for (const observer of [...instances]) {
        if (!observer.targets.has(target)) {
          continue;
        }
        const rect = intersecting ? createRect(1, 1) : createRect(0, 0);
        const entry = {
          target,
          isIntersecting: intersecting,
          intersectionRatio: intersecting ? 1 : 0,
          boundingClientRect: createRect(1, 1),
          intersectionRect: rect,
          rootBounds: null,
          time: 0,
        } as unknown as IntersectionObserverEntry;
        count++;
        observer.callback([entry], observer);
      }
      return count;
    },
  };
}

/** One fake `MediaQueryList`, shared by every `matchMedia` call with its query. */
export interface IFakeMediaQueryList extends MediaQueryList {
  /** The change listeners registered now, in registration order. */
  listeners(): EventListenerOrEventListenerObject[];
  addEventListener: Mock<
    (type: string, listener: EventListenerOrEventListenerObject) => void
  >;
  removeEventListener: Mock<
    (type: string, listener: EventListenerOrEventListenerObject) => void
  >;
}

/** Options for {@link stubMatchMedia}. */
export interface IMatchMediaOptions {
  /** The starting `devicePixelRatio`. Default 1. */
  pixelRatio?: number;
}

/** What {@link stubMatchMedia} returns. */
export interface IMatchMediaStub {
  /** Every query list created so far, in creation order. */
  queries(): IFakeMediaQueryList[];
  /**
   * Stubs `devicePixelRatio` and fires `'change'` on every existing
   * `(resolution: Ndppx)` query whose `matches` flips: the one for the old
   * ratio and, when it was already created, the one for the new ratio. Lists
   * created or listeners added while handling the change are not fired.
   *
   * @param ratio - The new device pixel ratio
   */
  setPixelRatio(ratio: number): void;
}

const RESOLUTION_QUERY = /^\(resolution:\s*([\d.]+)dppx\)$/;

/**
 * Installs a fake `matchMedia` and stubs `devicePixelRatio`. Only
 * `(resolution: Ndppx)` queries ever match (when N is the current ratio);
 * every other query reports `matches: false` and never changes.
 *
 * @param options - The starting pixel ratio
 * @returns the query lists and `setPixelRatio`
 */
export function stubMatchMedia(
  options: IMatchMediaOptions = {}
): IMatchMediaStub {
  let pixelRatio = options.pixelRatio ?? 1;
  const lists = new Map<string, IFakeMediaQueryList>();

  const matchesRatio = (media: string): boolean => {
    const match = RESOLUTION_QUERY.exec(media);
    return match !== null && Number(match[1]) === pixelRatio;
  };

  const createList = (media: string): IFakeMediaQueryList => {
    const registered: EventListenerOrEventListenerObject[] = [];
    const list = {
      media,
      get matches() {
        return matchesRatio(media);
      },
      onchange: null,
      listeners: () => [...registered],
      addEventListener: vi.fn(
        (type: string, listener: EventListenerOrEventListenerObject) => {
          if (type === 'change' && !registered.includes(listener)) {
            registered.push(listener);
          }
        }
      ),
      removeEventListener: vi.fn(
        (type: string, listener: EventListenerOrEventListenerObject) => {
          const index = registered.indexOf(listener);
          if (type === 'change' && index !== -1) {
            registered.splice(index, 1);
          }
        }
      ),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(() => true),
    } as unknown as IFakeMediaQueryList;
    return list;
  };

  const matchMedia = vi.fn((media: string): MediaQueryList => {
    let list = lists.get(media);
    if (!list) {
      list = createList(media);
      lists.set(media, list);
    }
    return list;
  });

  vi.stubGlobal('devicePixelRatio', pixelRatio);
  vi.stubGlobal('matchMedia', matchMedia);

  return {
    queries: () => [...lists.values()],
    setPixelRatio(ratio) {
      const before = [...lists.values()].map(list => ({
        list,
        matched: list.matches,
      }));
      pixelRatio = ratio;
      vi.stubGlobal('devicePixelRatio', ratio);
      for (const {list, matched} of before) {
        if (list.matches === matched) {
          continue;
        }
        const event = {
          type: 'change',
          media: list.media,
          matches: list.matches,
        } as MediaQueryListEvent;
        for (const listener of list.listeners()) {
          if (typeof listener === 'function') {
            listener.call(list, event);
          } else {
            listener.handleEvent(event);
          }
        }
      }
    },
  };
}

function createRect(width: number, height: number): DOMRectReadOnly {
  return {
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    width,
    height,
    right: width,
    bottom: height,
    toJSON() {
      return {x: 0, y: 0, width, height};
    },
  };
}
