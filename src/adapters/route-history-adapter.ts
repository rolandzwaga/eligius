import type {IResolvedRoute} from '@configuration/types.ts';
import {findClosestNames, formatDidYouMean} from '@util/find-closest-names.ts';
import type {
  IEligiusEngine,
  INavigateOptions,
  IRouteHistoryOptions,
  TRouteChangeCause,
  TRouteHistoryMode,
} from '@/types.ts';
import type {IAdapter} from './types.ts';
import {claimWindow, releaseWindow} from './url-owner-registry.ts';

const DEFAULT_PREFIX = '#/';

/** Navigations that follow the URL never write it back. */
const FOLLOW_URL: INavigateOptions = Object.freeze({history: 'none'});

/**
 * Replace writes are coalesced to at most one per this many milliseconds:
 * browsers throw a `SecurityError` when the history API is called too often.
 */
const REPLACE_INTERVAL_MS = 250;

/**
 * A URL hash read by {@link parseRouteHash}:
 * - `'empty'`: no hash, a bare `'#'`, or the bare prefix;
 * - `'foreign'`: a hash without the prefix (a host page anchor);
 * - `'route'`: a prefixed hash; `name` is the text after the prefix up to
 *   the next `'/'`. It is not checked against the known routes.
 */
export type TParsedRouteHash =
  | {readonly kind: 'empty'}
  | {readonly kind: 'foreign'}
  | {readonly kind: 'route'; readonly name: string};

const EMPTY_HASH: TParsedRouteHash = Object.freeze({kind: 'empty'});
const FOREIGN_HASH: TParsedRouteHash = Object.freeze({kind: 'foreign'});

/**
 * The URL hash of a route. Route names only hold URL-unreserved characters,
 * so the name is not encoded.
 *
 * @param prefix - The hash prefix, for example `'#/'`
 * @param name - The route name
 * @returns `prefix + name`
 */
export function formatRouteHash(prefix: string, name: string): string {
  return prefix + name;
}

/**
 * Reads a URL hash (`location.hash`) as a route hash.
 *
 * @param prefix - The hash prefix, for example `'#/'`
 * @param hash - The hash, including its leading `'#'`, or `''`
 * @returns See {@link TParsedRouteHash}
 */
export function parseRouteHash(prefix: string, hash: string): TParsedRouteHash {
  if (hash === '' || hash === '#' || hash === prefix) {
    return EMPTY_HASH;
  }
  if (!hash.startsWith(prefix)) {
    return FOREIGN_HASH;
  }
  const rest = hash.slice(prefix.length);
  const slash = rest.indexOf('/');
  const name = slash < 0 ? rest : rest.slice(0, slash);
  return name === '' ? EMPTY_HASH : {kind: 'route', name};
}

/**
 * Keeps the URL hash of a window in step with the current route of an
 * engine (`#/<route name>` by default).
 *
 * Outgoing writes follow the history mode of each `routeChange` engine
 * event:
 * - `'push'` adds a history entry (`pushState`), for navigation the user
 *   starts;
 * - `'replace'` replaces the current entry (`replaceState`, keeping its
 *   `history.state`), for playback, seeks, switches and stops. Replace
 *   writes are coalesced: the first one runs at once, and further ones
 *   within 250 ms collapse into one trailing write of the latest hash;
 * - `'none'`, or a change to no route, writes nothing.
 *
 * A change whose route is no longer `engine.currentRoute` when the adapter
 * hears of it is ignored: a listener that ran first moved the engine on (an
 * event action on `timeline-route-change` that stops or seeks), and the
 * adapter already wrote the route of that newer change.
 *
 * Nothing is written when the hash already shows the route. A push first
 * writes a pending trailing replace to the entry it leaves (that is where
 * the user was, so Back returns there); any other change that is not a
 * replace drops it, because it would overwrite a newer URL. While a
 * navigation that follows the URL (below) has not settled, replace writes
 * are held: the old timeline that plays on while a new one prepares must
 * not overwrite the entry the browser moved to. Once it has settled, a held
 * replace puts the URL on the current route. A history call that the
 * browser refuses (it throws a `SecurityError` when the API is called too
 * often) is logged once per adapter and otherwise ignored.
 *
 * When the engine emits `initialized`, the adapter reads the hash (then, not
 * at connect, so a hash set between `createEngine()` and `init()` counts):
 * - while a navigation with history `'push'` started during init is
 *   pending (`engine.pushNavigationPending`, a click while init actions
 *   load), a route hash is not followed: that navigation wins, and the hash
 *   is replaced by the current route's (an unknown name is still warned).
 *   An automatic navigation (history `'replace'`, from an init action or an
 *   event action on the `'init'` route change) does not win: the deep link
 *   is followed after it;
 * - a known route name navigates there with history `'none'` (a deep link);
 * - an unknown name is warned once, replaced by the home route (the first
 *   route) and navigated there with history `'none'`;
 * - an empty hash (`''`, `'#'` or the bare prefix) is replaced by the hash of
 *   the current route, when there is one, so the first history entry names a
 *   route;
 * - a hash without the prefix (a host page anchor) is left alone.
 *
 * After `initialized`, the adapter follows the URL on `popstate` and
 * `hashchange` of the window (Back, Forward, an edited hash, a clicked
 * anchor), with history `'none'` so nothing is written back:
 * - a known route name navigates there, also when it is the current route
 *   (Back to an entry of the same route rewinds to its start);
 * - an empty hash navigates to the home route (the first route);
 * - an unknown name is warned once and the URL is replaced by the current
 *   route's hash;
 * - a hash without the prefix (a host page anchor) is left alone.
 *
 * Each event first drops a pending trailing replace, which belongs to the
 * entry that was left. A `hashchange` that only reports the hash of the
 * `popstate` just handled (browsers fire both for one traversal), or of the
 * adapter's own last write, is ignored, so one traversal navigates once
 * whether a browser fires one event or both.
 *
 * A navigation the adapter started that rejects is logged, and once no
 * navigation the adapter started is pending, the URL is replaced by the
 * current route's hash (never pushed).
 *
 * Only one adapter per window owns its URL. A second adapter on the same
 * window warns once and stays inert; the window is released when its owner
 * disconnects.
 *
 * The adapter only uses the window it is given, never the global one, so it
 * works for an engine inside an iframe. An engine without routes leaves it
 * inert, and it does not claim the window.
 *
 * @example
 * ```ts
 * const adapter = new RouteHistoryAdapter(engine, window, {prefix: '#!/'});
 * adapter.connect();
 * // ...
 * adapter.disconnect();
 * ```
 */
export class RouteHistoryAdapter implements IAdapter {
  private readonly _prefix: string;
  private _removers: Array<() => void> = [];
  private _connected = false;
  private _disconnected = false;
  private _replaceTimer: number | undefined;
  private _pendingHash: string | undefined;
  private _warned = false;
  private _ownsWindow = false;
  private _initialized = false;
  /**
   * The hash the URL showed after the last popstate the adapter handled or
   * the last history call it made. A hashchange that only reports this hash
   * belongs to the same traversal (browsers fire popstate, then hashchange)
   * or to the adapter's own write, and is ignored.
   */
  private _seenHash: string | undefined;
  private readonly _warnedNames = new Set<string>();
  /** Navigations started from the URL that have not settled yet */
  private _followingUrl = 0;
  /**
   * Set when a replace was held, or a URL navigation failed, while
   * {@link _followingUrl} was above 0: the URL is put back on the current
   * route once the last one settles.
   */
  private _restoreAfterFollow = false;

  /**
   * @param _engine - The engine whose routes the URL follows
   * @param _windowRef - The window whose URL hash and history are written
   * @param options - Optional settings; see {@link IRouteHistoryOptions}
   * @throws {Error} When `options.prefix` does not start with `'#'`
   */
  constructor(
    private readonly _engine: IEligiusEngine,
    private readonly _windowRef: Window,
    options?: IRouteHistoryOptions
  ) {
    const prefix: unknown = options?.prefix ?? DEFAULT_PREFIX;
    if (typeof prefix !== 'string' || !prefix.startsWith('#')) {
      throw new Error(
        `[RouteHistoryAdapter] The hash prefix '${String(prefix)}' must start with '#', for example '#/' or '#!/'.`
      );
    }
    this._prefix = prefix;
  }

  /**
   * The hash prefix this adapter reads and writes: `options.prefix`, or
   * `'#/'` by default. `EngineFactory` gives it to the engine's services, so
   * `services.getRouteHref(name)` returns the hash this adapter follows.
   */
  get prefix(): string {
    return this._prefix;
  }

  /**
   * Start following the engine's route changes and the window's URL
   * (`popstate` and `hashchange`), and claim the window's URL. Calling it
   * again while connected, or after {@link disconnect}, does nothing. An
   * engine without routes leaves the adapter inert. When another adapter
   * already owns the window, it warns once and stays inert.
   */
  connect(): void {
    if (this._connected || this._disconnected) {
      return;
    }
    this._connected = true;
    if (this._engine.routes.length === 0) {
      return;
    }
    if (!claimWindow(this._windowRef, this)) {
      console.warn(
        '[RouteHistoryAdapter] another engine already owns the URL of this window; this engine will not sync it'
      );
      return;
    }
    this._ownsWindow = true;
    this._windowRef.addEventListener('popstate', this._onUrlChange);
    this._windowRef.addEventListener('hashchange', this._onUrlChange);
    this._removers.push(
      this._engine.on('routeChange', this._onRouteChange),
      this._engine.on('initialized', this._onInitialized),
      () => {
        this._windowRef.removeEventListener('popstate', this._onUrlChange);
        this._windowRef.removeEventListener('hashchange', this._onUrlChange);
      }
    );
  }

  /**
   * Stop following the engine for good: removes the engine subscriptions and
   * the window listeners, drops a pending trailing replace and releases the
   * window when this adapter owns it. The URL is left as it is. Calling it
   * again does nothing.
   */
  disconnect(): void {
    this._disconnected = true;
    this._connected = false;
    this._removers.forEach(remove => remove());
    this._removers = [];
    if (this._ownsWindow) {
      this._ownsWindow = false;
      releaseWindow(this._windowRef, this);
    }
    this._pendingHash = undefined;
    this._seenHash = undefined;
    if (this._replaceTimer !== undefined) {
      this._windowRef.clearTimeout(this._replaceTimer);
      this._replaceTimer = undefined;
    }
  }

  private readonly _onRouteChange = (
    route: IResolvedRoute | undefined,
    _previous: IResolvedRoute | undefined,
    _cause: TRouteChangeCause,
    history: TRouteHistoryMode
  ): void => {
    if (this._disconnected || route !== this._engine.currentRoute) {
      // A listener that ran before this one moved the engine on (an event
      // action on timeline-route-change that stops or seeks): the nested
      // change was already handled and named the current route, so this
      // stale one must not overwrite it
      return;
    }
    if (route === undefined || history !== 'replace') {
      const pending = this._pendingHash;
      this._pendingHash = undefined;
      if (route !== undefined && history === 'push') {
        // A pending trailing replace holds where the user was on the entry
        // being left, so it is written there before the new entry is added
        if (pending !== undefined) {
          this._write('replace', pending);
        }
        this._write('push', formatRouteHash(this._prefix, route.name));
      }
      return;
    }
    if (this._followingUrl > 0) {
      // The current entry is the one the URL navigation goes to; the old
      // timeline playing on meanwhile must not overwrite it
      this._restoreAfterFollow = true;
      return;
    }
    const hash = formatRouteHash(this._prefix, route.name);
    if (this._replaceTimer !== undefined) {
      this._pendingHash = hash;
      return;
    }
    if (this._write('replace', hash)) {
      this._startReplaceInterval();
    }
  };

  /**
   * Reads the hash once the engine is initialised: the deep link.
   */
  private readonly _onInitialized = (): void => {
    if (this._disconnected) {
      return;
    }
    this._initialized = true;
    const parsed = parseRouteHash(this._prefix, this._windowRef.location.hash);
    switch (parsed.kind) {
      case 'route':
        if (this._engine.pushNavigationPending) {
          // A navigation from user input started during init (a click while
          // init actions load) wins over the initial hash; the entry shows
          // where the engine is until that navigation adds its own. An
          // automatic one (replace) does not: the deep link runs after it.
          if (!this._isKnownRoute(parsed.name)) {
            this._warnUnknown(
              parsed.name,
              'a navigation started during init goes ahead instead.'
            );
          }
          this._replaceWithCurrentRoute();
        } else if (this._isKnownRoute(parsed.name)) {
          this._navigate(parsed.name);
        } else {
          this._goHomeFromUnknown(parsed.name);
        }
        return;
      case 'empty':
        // Tags the first history entry, so reload and Back land on a route
        this._replaceWithCurrentRoute();
        return;
      case 'foreign':
        return;
    }
  };

  /**
   * Back, Forward, an edited hash or a clicked anchor: the engine follows the
   * URL. Before `initialized` the URL is left for the deep link.
   */
  private readonly _onUrlChange = (event: Event): void => {
    if (this._disconnected || !this._initialized) {
      return;
    }
    // A pending trailing replace belongs to the entry that was left
    this._pendingHash = undefined;
    const hash = this._windowRef.location.hash;
    if (event.type === 'hashchange') {
      const seen = this._seenHash;
      this._seenHash = undefined;
      if (hash !== seen) {
        this._followUrl(hash);
      }
      return;
    }
    this._followUrl(hash);
    this._seenHash = this._windowRef.location.hash;
  };

  private _followUrl(hash: string): void {
    const parsed = parseRouteHash(this._prefix, hash);
    switch (parsed.kind) {
      case 'route':
        if (this._isKnownRoute(parsed.name)) {
          // Also for the current route: Back to an entry of the same route
          // rewinds to its start
          this._navigate(parsed.name);
        } else {
          this._warnUnknown(
            parsed.name,
            'the URL shows the current route again.'
          );
          this._replaceWithCurrentRoute();
        }
        return;
      case 'empty':
        this._navigate(this._engine.routes[0].name);
        return;
      case 'foreign':
        return;
    }
  }

  private _isKnownRoute(name: string): boolean {
    return this._engine.routes.some(route => route.name === name);
  }

  /**
   * An unknown route name in the URL: warns once per name, shows the home
   * route (the first route) instead and navigates there.
   */
  private _goHomeFromUnknown(name: string): void {
    const home = this._engine.routes[0].name;
    this._warnUnknown(name, `going to the home route '${home}' instead.`);
    this._replaceNow(formatRouteHash(this._prefix, home));
    this._navigate(home);
  }

  /**
   * Warns once per unknown route name, with a did-you-mean and the known
   * route names.
   *
   * @param consequence - What the adapter does instead
   */
  private _warnUnknown(name: string, consequence: string): void {
    if (this._warnedNames.has(name)) {
      return;
    }
    this._warnedNames.add(name);
    const known = this._engine.routes.map(route => route.name);
    const suggestion = formatDidYouMean(findClosestNames(name, known));
    console.warn(
      `[RouteHistoryAdapter] The URL names an unknown route '${name}'; ${consequence} ${
        suggestion ? `${suggestion} ` : ''
      }Known routes: ${known.map(routeName => `'${routeName}'`).join(', ')}`
    );
  }

  /**
   * Starts a navigation that follows the URL, so it never writes it. Until
   * it settles, replace writes are held: the current entry already names
   * the navigation's route, and the old timeline that plays on while a new
   * source prepares must not overwrite it. A rejection is logged. Once the
   * last such navigation has settled, the URL is put back on the current
   * route when it failed or a replace was held, unless another navigation
   * is pending (it writes the URL itself).
   */
  private _navigate(name: string): void {
    this._followingUrl++;
    // A pending trailing replace belongs to the entry that was left
    this._pendingHash = undefined;
    void this._engine.navigate(name, FOLLOW_URL).then(
      () => this._onFollowSettled(false),
      (error: unknown) => {
        if (!this._disconnected) {
          console.warn(
            `[RouteHistoryAdapter] Navigating to route '${name}' from the URL failed; the URL shows the current route again.`,
            error
          );
        }
        this._onFollowSettled(true);
      }
    );
  }

  private _onFollowSettled(failed: boolean): void {
    this._followingUrl--;
    this._restoreAfterFollow ||= failed;
    if (this._disconnected || this._followingUrl > 0) {
      return;
    }
    const restore = this._restoreAfterFollow;
    this._restoreAfterFollow = false;
    if (restore && !this._engine.navigationPending) {
      this._replaceWithCurrentRoute();
    }
  }

  private _replaceWithCurrentRoute(): void {
    const current = this._engine.currentRoute;
    if (current !== undefined) {
      this._replaceNow(formatRouteHash(this._prefix, current.name));
    }
  }

  /**
   * Replaces the URL at once, outside the coalescing window. A pending
   * trailing replace is dropped: it holds an older hash.
   */
  private _replaceNow(hash: string): void {
    this._pendingHash = undefined;
    this._write('replace', hash);
  }

  private _startReplaceInterval(): void {
    this._replaceTimer = this._windowRef.setTimeout(
      this._onReplaceIntervalEnd,
      REPLACE_INTERVAL_MS
    );
  }

  private readonly _onReplaceIntervalEnd = (): void => {
    this._replaceTimer = undefined;
    const hash = this._pendingHash;
    this._pendingHash = undefined;
    if (
      hash !== undefined &&
      !this._disconnected &&
      this._write('replace', hash)
    ) {
      this._startReplaceInterval();
    }
  };

  /**
   * Writes the hash unless the URL already shows it.
   *
   * @returns Whether a history call was made (also when it threw)
   */
  private _write(mode: 'push' | 'replace', hash: string): boolean {
    const {location, history} = this._windowRef;
    if (location.hash === hash) {
      return false;
    }
    try {
      // The full address: the history calls resolve a hash against the
      // <base> element of the page, if it has one
      const url = new URL(location.href);
      url.hash = hash;
      if (mode === 'push') {
        history.pushState(null, '', url.href);
      } else {
        history.replaceState(history.state, '', url.href);
      }
    } catch (error) {
      if (!this._warned) {
        this._warned = true;
        console.warn(
          '[RouteHistoryAdapter] The browser refused a history update, so the URL may not show the current route. Further refusals are not logged.',
          error
        );
      }
    }
    this._seenHash = location.hash;
    return true;
  }
}
