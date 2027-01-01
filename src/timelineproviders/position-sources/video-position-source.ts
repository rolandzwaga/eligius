import {BasePositionSource} from '@timelineproviders/position-sources/base-position-source.ts';
import type {
  ICaptionSource,
  IContainerProvider,
  IFramePositionSource,
  ISeekable,
  TCaptionsState,
} from '@timelineproviders/types.ts';
import $ from 'jquery';

/**
 * Media source configuration for VideoPositionSource.
 */
export interface VideoSource {
  /**
   * URL of the media file.
   */
  src: string;

  /**
   * MIME type of the media (for example 'video/mp4', 'video/webm' or
   * 'audio/mpeg'). Written as the `type` attribute of the `<source>`
   * element; a source whose type the browser reports it cannot play is
   * left out without being requested.
   */
  type: string;
}

/**
 * A caption file for VideoPositionSource.
 */
export interface VideoTrack {
  /**
   * URL of a WebVTT file (`.vtt`). On the same origin as the page: the
   * browser refuses one from elsewhere.
   */
  src: string;

  /**
   * Language of the captions, such as 'en-US' or 'nl'.
   */
  srclang: string;

  /**
   * Name of the captions, such as 'Nederlands', for a player of the system
   * (full screen on an iPhone) that lists them.
   */
  label?: string;
}

/**
 * Configuration for VideoPositionSource.
 */
export interface VideoPositionSourceConfig {
  /**
   * CSS selector for the container the video element is appended to. When
   * it matches several elements, the first one is used.
   */
  selector: string;

  /**
   * Media sources, in order of preference. Each becomes a `<source>` child
   * of the video element; the browser plays the first one it supports and
   * falls back to the next when one fails. Browser-playable media files
   * only (video or audio, for example MP4, WebM or MP3); HLS (.m3u8) and
   * DASH (.mpd) play only where the browser supports them natively.
   * Required: `init()` rejects when this is not a non-empty array.
   */
  sources: VideoSource[];

  /**
   * Optional poster image URL, shown until the first frame is available.
   */
  poster?: string;

  /**
   * Caption files, one per language. Each becomes a `<track
   * kind="captions">` of the video element, and the browser shows the
   * captions inside the video. The file for the engine's language is used,
   * and only that one is requested: first the same code (`nl-NL`), then the
   * same language (`nl`, `nl-BE`), then the first file of the list.
   */
  tracks?: VideoTrack[];

  /**
   * True to show the captions from the start. A `CaptionsToggleController`
   * or the event `captions-toggle-request` switches them on and off.
   *
   * @default false
   */
  showCaptions?: boolean;

  /**
   * Milliseconds `init()` waits for a source to become playable
   * (`canplay`) before it rejects. Guards against media the browser accepts
   * but never finishes loading or reports as failed. `0` disables the limit.
   *
   * @default 30000
   */
  loadTimeout?: number;
}

/** CSS class of the video element the source creates. */
const VIDEO_ELEMENT_CLASS = 'eligius-video';

/** HTMLMediaElement constants, without reading a global of one realm. */
const HAVE_NOTHING = 0;
const NETWORK_NO_SOURCE = 3;

/** Default of {@link VideoPositionSourceConfig.loadTimeout}. */
const DEFAULT_LOAD_TIMEOUT_MS = 30_000;

const OPTIONS_REMOVED_MESSAGE =
  "VideoPositionSource: 'options' is no longer supported (the video.js player options were removed in 4.0.0). Put 'sources' and 'poster' directly in the position source settings and delete 'options'.";

type TRemoveListener = () => void;

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function createSourceElement(
  doc: Document,
  {src, type}: VideoSource
): HTMLSourceElement {
  const element = doc.createElement('source');
  element.src = src;
  // Without a type the browser sniffs the media; never write type="undefined"
  if (isNonEmptyString(type)) {
    element.type = type;
  }
  return element;
}

function createTrackElement(
  doc: Document,
  {src, srclang, label}: VideoTrack
): HTMLTrackElement {
  const element = doc.createElement('track');
  element.kind = 'captions';
  element.src = src;
  element.srclang = srclang;
  if (isNonEmptyString(label)) {
    element.label = label;
  }
  return element;
}

/** `nl` of `nl-NL` */
function primaryLanguage(language: string): string {
  return language.toLowerCase().split('-')[0];
}

/**
 * The index of the captions for a language: the same code, else the same
 * language, else the first ones, because captions in another language are
 * better than none.
 */
function findTrackIndex(tracks: VideoTrack[], language: string): number {
  const code = language.toLowerCase();
  const same = tracks.findIndex(({srclang}) => srclang.toLowerCase() === code);
  if (same !== -1) {
    return same;
  }
  const related = tracks.findIndex(
    ({srclang}) => primaryLanguage(srclang) === primaryLanguage(language)
  );
  return Math.max(related, 0);
}

/**
 * What is wrong with the `tracks` setting, or undefined when nothing is.
 */
function findTracksProblem(tracks: unknown): string | undefined {
  if (tracks === undefined) {
    return undefined;
  }
  if (!Array.isArray(tracks)) {
    return "'tracks' must be an array of {src, srclang}";
  }
  const invalid = tracks.findIndex(
    track => !isNonEmptyString(track?.src) || !isNonEmptyString(track?.srclang)
  );
  return invalid === -1
    ? undefined
    : `tracks[${invalid}] needs a 'src' and a 'srclang', both non-empty strings`;
}

/**
 * jsdom has no `error` property at all, so read it defensively.
 */
function describeMediaError(error: MediaError | null | undefined): string {
  if (error?.message) {
    return `: ${error.message}`;
  }
  return error?.code !== undefined ? `: MediaError code ${error.code}` : '';
}

/**
 * Position source driven by a native HTML `<video>` element.
 *
 * `init()` creates `<video id="video-…" class="eligius-video" preload="auto"
 * playsinline>` with one `<source>` child per playable entry of `sources`,
 * and appends it to the first element matching `selector`. The element has
 * no controls and no styling: size it with CSS on `.eligius-video`. Host
 * code can reach it as `container.querySelector('video.eligius-video')`.
 *
 * Only browser-playable media files are supported (video or audio); there
 * is no HLS or DASH player. `init()` resolves on the first `canplay` and
 * rejects when no source can be played, on a media error, when no source
 * becomes playable within `loadTimeout` (30 s by default), when the
 * container or the sources are missing, when an entry has no `src`, or when
 * the removed `options` key is present. `getContainer()` returns the
 * selector's element. Browser autoplay policies may reject `activate()`
 * with a `NotAllowedError`.
 *
 * Implements `IPositionSource`, `ISeekable`, `IContainerProvider` and
 * `IFramePositionSource`: `getFramePosition()` reads the media time
 * directly, so code that draws every frame is not limited to the
 * `timeupdate` rate. `suspend()` keeps the media time the video paused at,
 * without emitting it, and `activate()` emits the position it holds before
 * starting playback, so resuming starts or ends no action again and the
 * first `timeupdate` is dispatched from the paused position. A natural end
 * first reports the duration, so the actions up to the end of the media are
 * dispatched before the `'end'` boundary.
 *
 * `onInterrupted` reports a pause that did not come from the source (the
 * browser, a media key, another script) and a media error after loading, such
 * as a lost connection.
 *
 * `tracks` are caption files the visitor can switch on and off
 * (`ICaptionSource`). A caption file that does not load is reported with
 * `console.warn`; the video plays without it.
 *
 * @example
 * ```typescript
 * const source = new VideoPositionSource({
 *   selector: '#video-container',
 *   sources: [
 *     { src: 'video.mp4', type: 'video/mp4' },
 *     { src: 'video.webm', type: 'video/webm' },
 *   ],
 * });
 *
 * await source.init();
 *
 * source.onPosition((position) => {
 *   console.log(`Video at ${position}s`);
 * });
 *
 * source.onContainerReady(() => {
 *   console.log('Video ready for display');
 * });
 *
 * await source.activate();
 * ```
 */
export class VideoPositionSource
  extends BasePositionSource
  implements ISeekable, IContainerProvider, IFramePositionSource, ICaptionSource
{
  // ─────────────────────────────────────────────────────────────────────────
  // State
  // ─────────────────────────────────────────────────────────────────────────

  private readonly _config: VideoPositionSourceConfig;
  private readonly _videoElementId: string;
  private _video: HTMLVideoElement | null = null;
  /** Only the appended (playable) source elements, in document order */
  private _sourceElements: HTMLSourceElement[] = [];
  /** One per entry of `tracks`, in the same order */
  private _trackElements: HTMLTrackElement[] = [];
  private _captionsShown: boolean;
  private _captionsLanguage = '';
  private _initPromise: Promise<void> | null = null;
  private _pendingInit: {
    resolve: () => void;
    reject: (error: unknown) => void;
  } | null = null;
  /** timeupdate, ended, playing and seek listeners */
  private readonly _listeners = new Set<TRemoveListener>();
  /** canplay and the capture-phase error listener of a pending init */
  private readonly _initListeners = new Set<TRemoveListener>();
  private readonly _containerReadyCallbacks: Array<() => void> = [];
  private _containerReady = false;
  private readonly _pendingSeeks = new Set<(position: number) => void>();
  private _interruptedCallbacks: Array<(error?: Error) => void> = [];

  // ─────────────────────────────────────────────────────────────────────────
  // Constructor
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Create a new video position source.
   *
   * @param config - Configuration options
   */
  constructor(config: VideoPositionSourceConfig) {
    // Duration starts at 0 and comes from the media once it is loaded
    super(0);
    this._config = config;
    this._captionsShown = config.showCaptions === true;
    this._videoElementId = `video-${crypto.randomUUID?.() ?? Math.random().toString(36).slice(2)}`;
  }

  // ─────────────────────────────────────────────────────────────────────────
  // BasePositionSource Implementation
  // ─────────────────────────────────────────────────────────────────────────

  protected doInit(): Promise<void> {
    // A pending or completed init is shared; a failed one is forgotten so
    // the engine's retry on next use starts clean
    this._initPromise ??= this._load().catch((error: unknown) => {
      this._initPromise = null;
      throw error;
    });
    return this._initPromise;
  }

  protected doDestroy(): void {
    // Reject a pending init (this also removes the init listeners)
    this._settleInit(
      new Error('VideoPositionSource: destroyed before init completed')
    );
    // A later init() must reach _load() and be refused
    this._initPromise = null;
    // Settle seeks, remove listeners, release the media
    this._teardown();
    // Drop the consumers' container-ready callbacks
    this._containerReadyCallbacks.length = 0;
    this._interruptedCallbacks = [];
  }

  protected async startTicking(): Promise<void> {
    // Re-emit the current (latched) position at once, as RafPositionSource
    // does, so the engine's reconcile after an activation sees the unchanged
    // position and the first 'timeupdate' is dispatched as an interval.
    this.setPosition(this.getPosition());
    if (this.state !== 'active') {
      // A position callback paused, stopped or destroyed the source
      return;
    }
    // Position comes from 'timeupdate' from here on; only playback needs
    // starting. play() rejects when the browser blocks autoplay
    // (NotAllowedError); activate() then reverts the state and rethrows.
    // Awaiting undefined (an environment whose play() returns no promise) is
    // fine.
    await this._video?.play();
  }

  protected stopTicking(): void {
    const video = this._video;
    video?.pause();
    // suspend() sets the state before calling this; deactivate() and
    // destroy() call it while still active, and must not latch. The source
    // is no longer active, so setPosition does not emit.
    if (
      video &&
      this.state === 'suspended' &&
      Number.isFinite(video.currentTime)
    ) {
      this.setPosition(video.currentTime);
    }
  }

  // ─────────────────────────────────────────────────────────────────────────
  // IFramePositionSource Implementation
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Get the media time at an animation frame.
   *
   * While the source is active, the media is not seeking and its current
   * time is finite, this is `video.currentTime`, which advances between
   * `timeupdate` events. Otherwise it is `getPosition()`.
   *
   * @param _frameTime - Animation frame timestamp in milliseconds; unused,
   * because the media clock is read directly
   * @returns Position in seconds
   */
  getFramePosition(_frameTime: number): number {
    const video = this._video;
    if (
      this.state !== 'active' ||
      !video ||
      video.seeking ||
      !Number.isFinite(video.currentTime)
    ) {
      return this.getPosition();
    }
    return video.currentTime;
  }

  // ─────────────────────────────────────────────────────────────────────────
  // ISeekable Implementation
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Seek to a specific position in the media.
   *
   * Resolves on 'seeked' with the position the media landed on. A seek
   * that cannot complete also settles, with the media's current time: on a
   * media 'error' (also at a `<source>`), when the media is reset
   * ('emptied', for example by a new load), or when the source is
   * destroyed. Callers awaiting the seek (such as the engine, which ignores
   * position updates while seeking) are therefore never left waiting.
   *
   * Seeks that the media would never complete settle at once:
   * - before `init()` or after `destroy()`: with `getPosition()`;
   * - after a fatal media error, or when nothing is seekable: with the
   *   media's current time;
   * - before the media metadata is loaded: with the requested position,
   *   which the element keeps as the position playback starts from.
   *
   * @param position - Target position in seconds
   * @returns Actual position after seek
   */
  async seek(position: number): Promise<number> {
    const video = this._video;
    if (!video || this.isDestroyed) {
      return this.getPosition();
    }
    if (video.error) {
      // A fatal media error was already reported; no 'seeked', 'error' or
      // 'emptied' will follow
      return video.currentTime;
    }
    if (video.readyState === HAVE_NOTHING) {
      // No metadata: the element keeps the value as its default playback
      // start position, the getter returns it, and the real seek runs when
      // the metadata arrives
      video.currentTime = position;
      this.setPosition(position);
      return position;
    }
    if (video.seekable.length === 0) {
      // The HTML seek algorithm returns without firing 'seeked' when there
      // are no seekable ranges
      return video.currentTime;
    }

    return new Promise<number>(resolve => {
      let settled = false;
      const removers: TRemoveListener[] = [];
      const settle = (actualPosition: number) => {
        if (settled) {
          return;
        }
        settled = true;
        this._pendingSeeks.delete(settle);
        for (const remove of removers) {
          remove();
        }
        resolve(actualPosition);
      };

      const onSeeked = () => {
        const actualPosition = video.currentTime;
        this.setPosition(actualPosition);
        settle(actualPosition);
      };

      // The seek will never complete: settle with wherever the media is
      const onAborted = () => settle(video.currentTime);

      // Settled by destroy() if it comes first
      this._pendingSeeks.add(settle);
      removers.push(
        this._listen(video, 'seeked', onSeeked),
        // Capture, like init: also sees errors at <source> children. A
        // caption file that fails does not stop the media.
        this._listen(
          video,
          'error',
          event => {
            if (!this._isTrack(event.target)) {
              onAborted();
            }
          },
          true
        ),
        this._listen(video, 'emptied', onAborted)
      );

      // After the listeners, in case 'seeked' fires synchronously
      video.currentTime = position;
    });
  }

  // ─────────────────────────────────────────────────────────────────────────
  // ICaptionSource Implementation
  // ─────────────────────────────────────────────────────────────────────────

  /** `unavailable` without `tracks` */
  get captionsState(): TCaptionsState {
    if (!this._config.tracks?.length) {
      return 'unavailable';
    }
    return this._captionsShown ? 'showing' : 'hidden';
  }

  setCaptionsShown(shown: boolean): void {
    this._captionsShown = shown;
    this._showTrack();
  }

  setCaptionsLanguage(language: string): void {
    this._captionsLanguage = language;
    this._showTrack();
  }

  // ─────────────────────────────────────────────────────────────────────────
  // IContainerProvider Implementation
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Get the container element.
   *
   * @returns jQuery-wrapped container element
   */
  getContainer(): JQuery<HTMLElement> | undefined {
    return $(this._config.selector);
  }

  /**
   * Register a callback for when the container is ready.
   *
   * The container is ready once playback has started for the first time. If
   * it is already ready, the callback is invoked immediately.
   *
   * @param callback - Function called when container is ready
   */
  onContainerReady(callback: () => void): void {
    if (this._containerReady) {
      callback();
      return;
    }
    this._containerReadyCallbacks.push(callback);
  }

  // ─────────────────────────────────────────────────────────────────────────
  // IPositionSource Implementation
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Register a callback for a pause that did not come from this source, or a
   * media error after `init()`.
   *
   * @param callback - Receives the error, or nothing for a pause
   * @returns A function that unregisters the callback
   */
  onInterrupted(callback: (error?: Error) => void): () => void {
    this._interruptedCallbacks.push(callback);
    return () => {
      this._interruptedCallbacks = this._interruptedCallbacks.filter(
        registered => registered !== callback
      );
    };
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Overrides
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Get the media duration.
   *
   * @returns Duration in seconds from the media: 0 until its metadata is
   * loaded, `Infinity` for unbounded media
   */
  override getDuration(): number {
    const duration = this._video?.duration;
    // NaN until metadata is loaded; Infinity for unbounded media is kept
    return duration === undefined || Number.isNaN(duration) ? 0 : duration;
  }

  /**
   * Deactivate the source and reset position.
   *
   * Overrides base to also reset the media's currentTime, also when a seek
   * moved the media while the source was inactive.
   */
  override deactivate(): void {
    const wasInactive = this.state === 'inactive';
    // Bumps the activation token, pauses once when active, sets inactive
    // and position 0
    super.deactivate();
    // Writing currentTime makes the media seek, also to where it is
    if (this._video && !(wasInactive && this._video.currentTime === 0)) {
      this._video.currentTime = 0;
    }
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Private Methods
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Validate the configuration, create the video element with its sources
   * and start loading. Resolves on 'canplay', rejects when no source can be
   * played or on a media error.
   */
  private _load(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      if (this.isDestroyed) {
        reject(
          new Error(
            'VideoPositionSource: cannot init a destroyed position source'
          )
        );
        return;
      }
      // Before the sources check, so old configurations get the real reason
      if (Object.hasOwn(this._config, 'options')) {
        reject(new Error(OPTIONS_REMOVED_MESSAGE));
        return;
      }
      // Inside the executor: an invalid selector makes jQuery throw, which
      // becomes a rejection
      const container = $(this._config.selector).get(0);
      if (!container) {
        reject(
          new Error(
            `VideoPositionSource: container not found for selector '${this._config.selector}'`
          )
        );
        return;
      }
      // Without a source the media element never fires 'canplay' or
      // 'error', so init would never settle
      const {sources} = this._config;
      if (!Array.isArray(sources) || sources.length === 0) {
        reject(
          new Error(
            "VideoPositionSource: 'sources' is required (an array of {src, type})"
          )
        );
        return;
      }
      const loadTimeout = this._config.loadTimeout ?? DEFAULT_LOAD_TIMEOUT_MS;
      if (
        typeof loadTimeout !== 'number' ||
        !Number.isFinite(loadTimeout) ||
        loadTimeout < 0
      ) {
        reject(
          new Error(
            "VideoPositionSource: 'loadTimeout' must be a finite number of milliseconds, 0 or more (0 disables the limit)"
          )
        );
        return;
      }
      const invalid = sources.findIndex(
        source => !isNonEmptyString(source?.src)
      );
      if (invalid !== -1) {
        reject(
          new Error(
            `VideoPositionSource: sources[${invalid}].src must be a non-empty string`
          )
        );
        return;
      }
      const tracks = this._config.tracks ?? [];
      const tracksProblem = findTracksProblem(tracks);
      if (tracksProblem) {
        reject(new Error(`VideoPositionSource: ${tracksProblem}`));
        return;
      }

      const doc = container.ownerDocument;
      const video = this._createVideoElement(doc);
      // The browser skips a type it cannot play without requesting it;
      // leaving those out makes the last <source> the real last candidate
      const playable = sources.filter(
        ({type}) => !isNonEmptyString(type) || video.canPlayType(type) !== ''
      );
      if (playable.length === 0) {
        reject(
          new Error(
            `VideoPositionSource: failed to load video (${this._sourceList()}): none of the sources has a type this browser can play`
          )
        );
        return;
      }

      this._pendingInit = {resolve, reject};
      this._video = video;
      this._sourceElements = playable.map(source =>
        createSourceElement(doc, source)
      );
      // Listeners before any <source> is attached
      this._attachListeners(video);
      if (loadTimeout > 0) {
        this._startLoadTimer(video, loadTimeout);
      }
      for (const element of this._sourceElements) {
        video.appendChild(element);
      }
      this._trackElements = tracks.map(track => createTrackElement(doc, track));
      for (const element of this._trackElements) {
        this._listen(element, 'error', () =>
          console.warn(
            `VideoPositionSource: failed to load the captions '${element.src}'`
          )
        );
        video.appendChild(element);
      }
      this._showTrack();
      // Chrome turns every track on when a video loads with one of them on.
      // Writing a mode that is already set fires no event, so this ends.
      // jsdom has text tracks that take no listeners.
      if (tracks.length > 1 && 'addEventListener' in (video.textTracks ?? {})) {
        this._listen(video.textTracks, 'change', () => this._showTrack());
      }
      // In the DOM before loading starts. appendChild on the first match,
      // not jQuery append, so nothing is cloned into other matches.
      container.appendChild(video);
      video.load();
    });
  }

  private _sourceList(): string {
    return this._config.sources.map(source => source.src).join(', ');
  }

  /**
   * Create the video element (DOM APIs, so `src` and `poster` need no
   * escaping).
   */
  private _createVideoElement(doc: Document): HTMLVideoElement {
    const video = doc.createElement('video');
    video.id = this._videoElementId;
    video.className = VIDEO_ELEMENT_CLASS;
    video.preload = 'auto';
    video.controls = false;
    video.autoplay = false;
    // iOS plays inline instead of switching to fullscreen
    video.playsInline = true;
    // Never set video.loop: the source loops itself so the 'end' and
    // 'start' boundaries fire. video.muted is not set: playback starts
    // unmuted, as in 3.x.
    if (this._config.poster !== undefined) {
      video.poster = this._config.poster;
    }
    return video;
  }

  /**
   * Shows the captions of the current language, or none. The mode of every
   * track is written, so the browser does not choose one itself. A disabled
   * track is not requested.
   */
  private _showTrack(): void {
    if (!this._trackElements.length) {
      return;
    }
    const shown = this._captionsShown
      ? this._trackElements[
          findTrackIndex(this._config.tracks ?? [], this._captionsLanguage)
        ]
      : undefined;
    for (const element of this._trackElements) {
      // jsdom has no `track`
      const {track} = element as {track?: TextTrack};
      if (track) {
        track.mode = element === shown ? 'showing' : 'disabled';
      }
    }
  }

  private _isTrack(target: EventTarget | null): boolean {
    return this._trackElements.some(element => element === target);
  }

  /**
   * Add an event listener and record its remover in `group`. The only
   * place that calls addEventListener.
   */
  private _listen(
    target: EventTarget,
    type: string,
    handler: (event: Event) => void,
    capture = false,
    group: Set<TRemoveListener> = this._listeners
  ): TRemoveListener {
    target.addEventListener(type, handler, capture);
    const remove = () => {
      // Same capture flag, or the removal is a no-op
      target.removeEventListener(type, handler, capture);
      group.delete(remove);
    };
    group.add(remove);
    return remove;
  }

  /**
   * Attach the media listeners. Each handler first checks that its element
   * is still the current one, so nothing from an old element can drive a
   * new attempt.
   */
  private _attachListeners(video: HTMLVideoElement): void {
    const current = () => this._video === video;
    this._listen(video, 'timeupdate', () => {
      if (current()) {
        this._handleTimeUpdate();
      }
    });
    this._listen(video, 'ended', () => {
      if (current()) {
        this._handleEnded();
      }
    });
    this._listen(video, 'pause', () => {
      // The event comes later than the pause: by then the source is not
      // active any more when it paused the media itself, and the media plays
      // when it was started again. At the natural end 'ended' follows.
      if (
        current() &&
        this.state === 'active' &&
        video.paused &&
        !video.ended
      ) {
        this._notifyInterrupted();
      }
    });
    // At the video itself, so not a <source> or a caption file
    this._listen(video, 'error', () => {
      if (current() && !this._pendingInit) {
        this._notifyInterrupted(
          new Error(
            `VideoPositionSource: the media stopped (${this._sourceList()})${describeMediaError(video.error)}`
          )
        );
      }
    });
    const removePlaying = this._listen(video, 'playing', () => {
      removePlaying();
      if (current()) {
        this._notifyContainerReady();
      }
    });
    this._listen(
      video,
      'canplay',
      () => {
        if (current()) {
          this._settleInit();
        }
      },
      false,
      this._initListeners
    );
    // 'error' does not bubble. A failed <source> fires it at the <source>,
    // not at the video, and leaves video.error null. A capture listener on
    // the video sees both.
    this._listen(
      video,
      'error',
      event => {
        if (current() && !this._isTrack(event.target)) {
          this._handleInitError(event, video);
        }
      },
      true,
      this._initListeners
    );
  }

  /**
   * Reject the pending init when no source has become playable within
   * `ms`. The timer is an init listener, so settling or tearing down init
   * clears it.
   */
  private _startLoadTimer(video: HTMLVideoElement, ms: number): void {
    const timer = setTimeout(() => {
      if (this._video === video) {
        this._failInit(
          new Error(
            `VideoPositionSource: failed to load video (${this._sourceList()}): no source became playable within ${ms} ms`
          )
        );
      }
    }, ms);
    const clear = () => {
      clearTimeout(timer);
      this._initListeners.delete(clear);
    };
    this._initListeners.add(clear);
  }

  private _handleInitError(event: Event, video: HTMLVideoElement): void {
    let detail: string;
    if (event.target === video) {
      detail = describeMediaError(video.error);
    } else if (
      event.target === this._sourceElements.at(-1) ||
      // Some browsers fire no error at the remaining non-viable sources;
      // NETWORK_NO_SOURCE means no candidate is left (no sources are added
      // later)
      video.networkState === NETWORK_NO_SOURCE
    ) {
      detail = ': none of the sources could be played';
    } else {
      // An earlier <source> failed and the browser tries the next one
      return;
    }
    this._failInit(
      new Error(
        `VideoPositionSource: failed to load video (${this._sourceList()})${detail}`
      )
    );
  }

  /**
   * Settle the pending init promise once: resolve without an error, reject
   * with one. Removes the init listeners either way.
   */
  private _settleInit(error?: unknown): void {
    const pending = this._pendingInit;
    if (!pending) {
      return;
    }
    this._pendingInit = null;
    for (const remove of [...this._initListeners]) {
      remove();
    }
    if (error === undefined) {
      pending.resolve();
    } else {
      pending.reject(error);
    }
  }

  /**
   * Reject the pending init and remove the element, so no element or
   * listener survives a failed init.
   */
  private _failInit(error: Error): void {
    this._settleInit(error);
    this._teardown();
  }

  /**
   * Settle pending seeks, remove every listener and release the media
   * element.
   */
  private _teardown(): void {
    const video = this._video;
    // Settle pending seeks with the media time, before the listeners go
    const position = video?.currentTime ?? this.getPosition();
    for (const settleSeek of [...this._pendingSeeks]) {
      settleSeek(position);
    }
    // Remove every remaining listener, so nothing below can call back
    for (const remove of [...this._listeners, ...this._initListeners]) {
      remove();
    }
    this._video = null;
    this._sourceElements = [];
    this._trackElements = [];
    if (!video) {
      return;
    }
    // Release the media. The <source> children must go before load(),
    // otherwise load() selects them again.
    video.pause();
    for (const source of [...video.querySelectorAll('source')]) {
      source.remove();
    }
    video.removeAttribute('src');
    // Aborts the download and frees the decoder
    video.load();
    video.remove();
  }

  /**
   * Handle the media's timeupdate event.
   */
  private _handleTimeUpdate(): void {
    if (this.state !== 'active' || !this._video) {
      return;
    }
    this.setPosition(this._video.currentTime);
  }

  /**
   * Handle the media's ended event.
   */
  private _handleEnded(): void {
    if (this.state !== 'active') {
      return;
    }

    // Report the end of the media while still active, as RafPositionSource
    // does: the last timeupdate can be up to ~250 ms earlier, and the
    // actions between it and the end, and those ending at the duration,
    // must be dispatched before the end boundary
    const duration = this.getDuration();
    if (Number.isFinite(duration) && duration > this.getPosition()) {
      this.setPosition(duration);
    }

    const endTime = this._video?.currentTime ?? 0;
    this.emitBoundary('end');

    if (this._video && this._video.currentTime < endTime) {
      // A callback stopped the source or seeked it: it goes on from there.
      // The browser paused the media when it ended.
      if (this.state === 'active') {
        this._video.play()?.catch(() => {});
      }
      return;
    }

    if (!this.loop) {
      // No-op when a boundary listener already stopped or destroyed it
      this.deactivate();
      return;
    }
    if (this.state !== 'active') {
      // An 'end' listener paused, stopped or destroyed the source
      return;
    }

    if (this._video) {
      this._video.currentTime = 0;
    }
    this.setPosition(0);
    this.emitBoundary('start');
    if (this.state !== 'active') {
      // A 'start' listener paused it
      return;
    }

    // Nobody awaits this replay, so handle its rejection here
    this._video?.play()?.catch(() => {});
  }

  private _notifyInterrupted(error?: Error): void {
    for (const callback of [...this._interruptedCallbacks]) {
      callback(error);
    }
  }

  /**
   * Notify all container ready callbacks.
   */
  private _notifyContainerReady(): void {
    this._containerReady = true;
    const callbacks = [...this._containerReadyCallbacks];
    this._containerReadyCallbacks.length = 0;
    for (const callback of callbacks) {
      callback();
    }
  }
}
