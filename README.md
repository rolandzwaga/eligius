# Eligius

A Javascript engine that allows arbitrary functionality to be triggered according to a given timeline provider. A timeline provider can be a video, an audio file, a request animation frame loop, etc.

The engine can be the basis for video annotations, presentation software or interactive infographics, for example.

Eligius is NOT a game or animation engine, instead, it is a Story Telling Engine.

## Eligian

Eligius is also the runtime for the [Eligian](https://github.com/rolandzwaga/eligian) language.

## description

The main concepts in Eligius are timelines, actions and operations. A timeline can be played, paused, stopped and scrubbed through.

Actions can be called on specified points on such a timeline. An action consists of a list of start and end operations.

An operation is an atomic function. A context, for sharing data, is passed between each successive operation. Examples of operations are `selectElement`, `createElement` or `addClass`. [Here is a complete list of all available operations.](https://github.com/rolandzwaga/eligius/tree/main/src/operation)
By composing these atomic operations complex functionality can be achieved.

An example of an action is adding and removing an image from the DOM at specific times. This action would consist of these start operations: `selectElement` (to select the element that will act as the image's parent), `createElement` (to create the img element with the required src attribute) and `setElementContent` (to add the img element to the previously selected parent).
The end operations would be: `selectElement` (to select the parent again) and `clearElement` (to remove the img element).

A more comprehensive example could be, for example, a rich subtitling system for a videoplayer where the videoplayer acts as the timeline provider and Eligius is used to render the subtitles on top of it.

The final two puzzle pieces are the `EngineFactory` and `EligiusEngine`. The Factory will create instances of the engine and the engine orchestrates the timelines and executes the actions at the specified times.

## configuration

The Eligius engine is populated by a JSON configuration. Think of this JSON as its file format. This configuration contains all of the timelines, actions, operations and other data for the engine to run. A JSON schema for this configuration can be found [here](https://rolandzwaga.github.io/eligius/jsonschema/eligius-configuration.json).

This section describes the different parts of this configuration.

Every configuration, action, operation and timeline needs a unique `id`; the examples below leave them out for brevity. Invalid configurations fail when the engine is created, with an error that names the JSON path.

### systemName property

In the rest of this section the property name `systemName` will be shown often. The value of this property describes a named import.
Currently one resource importer is supported by default: [`EligiusResourceImporter`](https://rolandzwaga.github.io/eligius/classes/EligiusResourceImporter.html). It can also serve your own operations, functions, controllers, templates and JSON, see [Extending Eligius](#extending-eligius).

### engine

The engine setting defines the engine for which this configuration is written. Currently there is only one option here, but this might change in the future. The engine block could, for example, also contain a version number.
 
```json
{
    ...
    "engine": {
        "systemName": "EligiusEngine"
    }
    ...
}
```

### timeline provider settings

```json
{
    ...
    "timelineProviderSettings": {
        "animation": {
            "positionSource": {
                "systemName": "RafPositionSource",
                "tickInterval": 100
            }
        }
    }
    ...
}
```

These settings describe the providers that are available for the different kinds of timelines (`animation` or `mediaplayer`); every timeline type in use needs an entry. The `tickInterval` property controls the precision of timeline positions - a value of `100` (milliseconds, the default) enables 0.1 second precision, allowing fractional positions like `1.3` or `5.7`. Timeline providers are assembled from decomposed components:

**Position Sources** (required) - drive timeline position:
- `RafPositionSource` - RequestAnimationFrame-based, for animation timelines
- `ScrollPositionSource` - Scroll-based, for scroll-driven timelines
- `VideoPositionSource` - native HTML `<video>` element, for video and audio timelines (browser-playable media files such as MP4, WebM or MP3; no HLS/DASH player)
- `KeyboardStepSource` - Keyboard-driven stepping through markers or fixed steps

A media timeline names the container, the sources (in order of preference) and an optional poster:

```json
"mediaplayer": {
  "positionSource": {
    "systemName": "VideoPositionSource",
    "selector": "#video",
    "sources": [
      {"src": "/intro.webm", "type": "video/webm"},
      {"src": "/intro.mp4", "type": "video/mp4"}
    ],
    "poster": "/intro.jpg"
  }
}
```

The source appends a `<video class="eligius-video">` without controls to the container; size it with CSS. `init()` rejects when no source can be played, or when none becomes playable within `loadTimeout` milliseconds (default `30000`, `0` disables the limit). Since 4.0.0 there is no `options` key.

**Container Providers** (optional) - manage DOM elements where content is rendered:
- `DomContainerProvider` - Manages a DOM element by selector

**Playlists** (optional) - manage multi-item navigation:
- `SimplePlaylist` - Basic playlist with array of items

Example with all components:
```json
{
    "timelineProviderSettings": {
        "animation": {
            "positionSource": {
                "systemName": "RafPositionSource",
                "tickInterval": 100
            },
            "container": {
                "systemName": "DomContainerProvider",
                "selector": "#render-area"
            },
            "playlist": {
                "systemName": "SimplePlaylist",
                "items": [{ "uri": "/video1.mp4" }, { "uri": "/video2.mp4" }],
                "identifierKey": "uri"
            }
        }
    }
}
```

### container selector

This is a jQuery selector that points to the root element where the engine will render its output.

```json
{
    ...
    "containerSelector": "#some-element-id"
    ...
}
```

### available languages

Eligius aims to be fully multi lingual. This setting describes the different languages that are used within the current presentation.

```json
{
    ...
    "availableLanguages": [
        {
        "id": "lang-en",
        "languageCode": "en-US",
        "label": "English"
        },
        {
        "id": "lang-nl",
        "languageCode": "nl-NL",
        "label": "Nederlands"
        }
    ]
    ...
}
```

### language

This defines the default language, the value needs to equal one of the `languageCode` values in the `availableLanguages` properties.

```json
{
    ...
    "language": "en-US"
    ...
}
```

### layout template

This can contain a string representing a block of HTML that will be rendered into the element defined by container selector. This HTML should contain the main (or initial) layout for the presentation. 

```json
{
    ...
    "layoutTemplate": "<div class=\"some-class\"><section><header>My header</header></section><div class=\"main\"></div></div>"
    ...
}
```

### init actions

The actions defined in this array will be executed during initialisation and tear down of the engine. During initialisation the start operations are executed and during tear down the end operations.
Use these, for example, to load data, render global UI, etc.

```json
{
    ...
    "initActions": [
        ...
        {
            "name": "some name",
            "startOperations": [
                ...
                {
                    "systemName": "selectElement",
                    "operationData": {
                        "selector": "#main-title"
                    }
                }
                ...
            ],
            "endOperations": [...]
        }
        ...
    ]
    ...
}
```

### actions

This is a list of actions that are not directly associated with initialisation, tear down or time line positions. These can be executed from within another action with the `startAction` and `endAction` operations, and can have `endOperations` as well.

```json
{
    ...
    "actions": [
        ...
        {
            "name": "some name",
            "startOperations": [
                ...
                {
                    "systemName": "selectElement",
                    "operationData": {
                        "selector": "#main-title"
                    }
                }
                ...
            ],
        }
        ...
    ]
    ...
}
```

### timelines

This block defines a list of timelines with its associated actions. This part of the configuration contains the brunt of a presentation since this defines all of the actions that are triggered along each timeline position.

Timeline positions support fractional values (e.g., `1.3`, `5.7`) when using a `tickInterval` of `100` (0.1 second precision).

```json
{
    ...
    "timelines": [
        {
            "type": "animation",
            "uri": "animation-01",
            "duration": 45.5,
            "loop": true,
            "selector": ".timeline-div",
            "timelineActions": [
                ...
                {
                    "name": "ShowSomething",
                    "duration": {
                        "start": 1.3,
                        "end": 3.7
                    },
                    "startOperations": [...],
                    "endOperations": [...]
                }
                ...
            ]
        }
    ]
    ...
}
```

#### Per-timeline position sources

A timeline can override the settings of its type with `positionSource` (and `containerProvider`). Leave out `systemName` to change single settings, for example a different scroll container for one chapter:

```json
{ "uri": "chapter-2", "type": "animation", "positionSource": { "selector": "#chapter-2" }, ... }
```

Or name another class to give one timeline a different clock, for example a scroll-driven chapter next to RAF-driven animation timelines:

```json
{ "uri": "chapter-2", "type": "animation", "positionSource": { "systemName": "ScrollPositionSource", "selector": "#chapter-2" }, ... }
```

An override that names a different `systemName` replaces the type settings instead of merging with them, so options meant for one class never reach another. A timeline that names its own `systemName` needs no `timelineProviderSettings` entry for its type. Video timelines share one video element unless an override changes the video settings, for example `{"positionSource": {"sources": [{"src": "/chapter-2.mp4", "type": "video/mp4"}]}}`, which gives that timeline its own video element. With the fluent API use `factory.setTimelinePositionSource('chapter-2', {...})` and `setTimelineContainerProvider`.

### event actions

This a list of actions that are triggered by an eventbus broadcast of `eventName` (optionally limited to `eventTopic`). Since an event doesn't have a tear down phase, these actions can only have a list of start operations.

```json
{
    ...
    "eventActions": [
        ...
        {
            "name": "some name",
            "eventName": "show-help",
            "startOperations": [...]
        }
        ...
    ]
    ...
}
```

### locales

The textual content of the presentation, per language code. Translations can be nested and are looked up with dot-notation keys; `{{name}}` placeholders are filled from parameters. A language can also point to an external JSON file with `$ref`, which is loaded when the engine is created.

```json
{
    ...
    "locales": {
        "en-US": {
            "nav": {"home": "Home"},
            "greeting": "Hello, {{name}}!"
        },
        "nl-NL": {"$ref": "./locales/nl-NL.json"}
    }
    ...
}
```

Translations are rendered by the [`LabelController`](https://rolandzwaga.github.io/eligius/classes/LabelController.html), attached with the `addControllerToElement` operation and a `translationKey` such as `"nav.home"`. The controller follows language changes and updates the element it controls. Translation text is sanitized before it is inserted into the DOM. The `labels` array of earlier versions was removed in 2.2.0; see the [changelog](CHANGELOG.md) for the migration.

### Security

Configurations cannot run arbitrary code: operations, functions and controllers are looked up by name in the resource importer, and property chains cannot reach `window` or object prototypes. Translations and subtitles are sanitized, and `createElement`/`setElementAttributes` refuse event-handler attributes and `javascript:` URLs. `setElementContent` string templates are inserted as HTML, so build those from configuration only, never from user input.

## Running the engine

Running the engine is a matter of loading the configuration and feeding it to an engine instance.

```javascript
import { IEngineConfiguration, EngineFactory, EligiusResourceImporter } from 'eligius';
import * as engineConfig from './my-eligius-config.json';

const factory = new EngineFactory(new EligiusResourceImporter(), window);

// createEngine returns { engine, localeManager, eventbus, destroy }
const { engine, destroy } = factory.createEngine((engineConfig as unknown) as IEngineConfiguration);

await engine.init();

console.log('Eligius engine ready for business');

// When done, clean up everything
await destroy();
```

Each engine created by the factory gets its own eventbus, returned as `eventbus`. To let several engines talk over one bus, pass it to the factory: `new EngineFactory(importer, window, {eventbus})`.

### Input bindings

By default the space key toggles playback and a window resize broadcasts `timeline-resize`. Configure this per factory:

```ts
new EngineFactory(new EligiusResourceImporter(), window, {
  input: {playToggle: 'k', scope: 'engineRoot', resize: false},
});
```

`playToggle` takes a hotkeys-js key (`'space'`, `'ctrl+p, command+p'`) or `false`. `scope: 'engineRoot'` reacts only while the focus is inside the engine root, which suits embedded widgets. With the default `scope: 'document'` a press while nothing has focus also counts; when several engines share a page, that press toggles only the engine you last clicked or focused (otherwise the first one created). Buttons, links and form fields always keep the key. `playToggleHotkey` is deprecated in favour of `input.playToggle`.

### Subscribing to Engine Events

The engine exposes a type-safe event API:

```javascript
// Subscribe to engine events directly
const unsubscribe = engine.on('time', (position) => {
  console.log('Current position:', position); // e.g., 5.3, 5.4, 5.5...
});

engine.on('start', () => console.log('Playback started'));
engine.on('pause', () => console.log('Playback paused'));
engine.on('timelineComplete', () => console.log('Timeline finished'));
engine.on('error', error => console.error(error.message)); // EngineActionError: which action, phase and operation failed

// Unsubscribe when done
unsubscribe();
```

### Engine Properties

The engine exposes read-only properties:

```javascript
engine.position           // Current timeline position in seconds (supports fractional values like 5.3)
engine.duration           // Timeline duration (number | undefined)
engine.playState          // 'stopped' | 'playing' | 'paused'
engine.currentTimelineUri // Current timeline URI (string)
engine.container          // Timeline container element (JQuery)
engine.engineRoot         // Engine root element (JQuery)
```

### Engine Playback Control

```javascript
await engine.start();        // Start playback
engine.pause();              // Pause playback
engine.stop();               // Stop and reset to beginning
await engine.seek(10.5);     // Seek to position (seconds, supports fractional values)
await engine.switchTimeline('timeline-uri', 5.3);  // Switch timeline, optionally at position
```

## Frame clock and action progress

The `time` event (eventbus `timeline-time`) fires once per position source update: every 100 ms for `RafPositionSource`, at every `timeupdate` (roughly every 250 ms) for video. That is enough to start and end actions, but too coarse to draw with. Anything that renders against the timeline (canvas 2D, WebGL, SVG morphing, audio visualisation, scrubbing a Lottie animation) subscribes to the frame clock instead:

```ts
const off = engine.onFrame(frame => {
  if (frame.jump) {
    particles.reset(); // the position did not move continuously
  }
  scene.render(frame.position, frame.deltaTime);
  material.uniforms.reveal.value = frame.progress('Reveal') ?? 0;
});

// later
off();
```

While the timeline plays, the handler runs once per animation frame with the position *between* position source updates. Action dispatch keeps its own granularity and `timeline-time` is unchanged; only frame subscribers run per frame. Every engine has one clock, created on the first `onFrame()` call. It requests no animation frame while nobody subscribes, so an engine without subscribers costs nothing.

Controllers and operations reach the same clock through their engine's services: `services.onFrame(handler, options?)` and `services.requestFrame()`. Subscriptions still in place when the engine is destroyed are removed then.

### The frame object

The engine reuses one frame object for every frame, so it is only valid during the handler call. Copy the values you need to keep.

| Property | Meaning |
|---|---|
| `time` | The animation frame timestamp in milliseconds (`performance.now` timebase) |
| `position` | The timeline position in seconds, continuous between position source updates |
| `deltaTime` | Wall-clock seconds since the previous frame, capped at `maxFrameDelta`; 0 for every cause except `'frame'` |
| `positionDelta` | `position` minus the position of the previous delivered frame; 0 when `jump` is true |
| `duration` | The duration of the active timeline in seconds |
| `playing` | True while the active position source plays |
| `cause` | Why this frame was delivered (see below) |
| `jump` | True when the position did not move continuously: a seek, switch, stop, loop, gap, or a start from a position other than the previous frame's (a resume from the paused position is not a jump). Reset time-integrated state (particles, physics) |
| `timelineUri` | The URI of the active timeline |
| `progress(actionName)` | The progress 0..1 of the timeline action with that name at `position`, or `undefined` when the current timeline has none |

### Causes

| `cause` | Delivered |
|---|---|
| `'frame'` | Once per animation frame while the timeline plays |
| `'start'` | After the timeline activates: `start()`, a resume, or the activation after a switch. A rejected activation (blocked autoplay) delivers nothing |
| `'pause'` | At the exact paused position, `playing: false` |
| `'seek'` | At the target once a seek completes, also while paused |
| `'switch'` | For the new timeline after `timelineChange` |
| `'stop'` | At 0, `playing: false` |
| `'loop'` | Near 0 after a RAF or video timeline wrapped |
| `'complete'` | At the duration after a RAF or video timeline ended without looping, `playing: false` |
| `'gap'` | When the wall-clock gap since the previous frame exceeds `maxFrameDelta` (a hidden tab, a long task) |
| `'subscribe'` | Once for a new subscriber while nothing plays, at the resting position |
| `'invalidate'` | Once after `requestFrame()` |

Frames arrive on animation frames, never synchronously from a transport call. Transport causes requested before the next frame coalesce and the last one wins; `'subscribe'` and `'invalidate'` never replace a transport cause.

### Semantics per transition and source

`progress` means `getActionProgress(action.duration, frame.position, frame.duration)`.

| Transition / source | Frame clock reports | Action progress |
|---|---|---|
| **play** (`start()`, autoplay success) | After the timeline activates: one `'start'` frame, `playing: true`, `deltaTime: 0`, `jump` only when the timeline activated at a position other than the last delivered frame's (the frame itself is read a little later, so its `positionDelta` is the movement since activation). Then one `'frame'` per animation frame, with `deltaTime` capped at `maxFrameDelta`. A rejected activation delivers nothing. | Continuous. Progress can run ahead of the start operations, which dispatch does not await. |
| **pause** | RAF and video stop at the exact position (below the duration). The engine dispatches up to it and emits `'time'`, then `'pause'`. One `'pause'` frame at `engine.position`, `playing: false`, `jump: false`. Then idle. | Frozen at `engine.position`. |
| **resume** | The source reports the paused position again, so nothing is dispatched twice. A `'start'` frame with `jump: false`, `deltaTime: 0`. Playback continues from the paused position. | Continuous, no jump. |
| **seek** forward or backward (playing or paused) | Held from the `seek()` call until the seek settles, including asynchronous end operations and the video `'seeked'`. One `'seek'` frame at the target: `jump: true`, `deltaTime: 0`, `positionDelta: 0`. When playing, frames continue from the target. A superseded seek delivers no frame of its own; the seek, stop or switch that replaced it delivers its own. | Jumps to the value at the target. |
| **switchTimeline** | Held from the deactivation of the old timeline until `timelineChange`, so no frame shows the old timeline at 0. One `'switch'` frame with the new `timelineUri` at the target, `jump: true`. Then `'start'` once the new timeline activates (a switch starts playback). A `pause()` before the activation leaves only the `'switch'` frame. | Names resolve on the new timeline. |
| **stop** | One `'stop'` frame at 0, `playing: false`, `jump: true`. Then idle. | Progress at 0. |
| **natural end** (RAF or video, no loop) | The source deactivates and `engine.position` becomes 0. The next frame is `'complete'` at the duration, `playing: false`, `jump: false`. Then idle; frames requested while idle keep showing the duration until the next start, seek, stop or switch. | 1 for every action ending at or before the duration. |
| **loop wrap** (RAF or video) | Frames in the same animation frame before the wrap are capped at the duration. The next frame is `'loop'` near 0, `jump: true`. | Back to the values near 0, no flash of the end values. |
| **gap** (hidden tab, long task) | When the wall-clock gap exceeds `maxFrameDelta`: `'gap'`, `jump: true`, `deltaTime: 0`. | Correct by position. |
| **destroy** | The pending frame is cancelled and every subscriber dropped. No frame afterwards; `onFrame()` returns a remover that does nothing. | Nothing more is read. |
| **new subscriber or `requestFrame()` while idle** | One `'subscribe'` or `'invalidate'` frame at the resting position, held until a position exists. | Current values. |
| **source: RAF** | The session clock at the frame timestamp, never below the last update and never above the duration. It shares its start with the ticks, so it does not drift, whatever `tickInterval` is. | Smooth at display rate. |
| **source: video** | `video.currentTime` while playing, not seeking and finite. It stands still while the video buffers. | Smooth, follows the media. |
| **source: scroll** | `getPosition()`. Frames arrive every animation frame while active (`positionDelta` may be 0 or negative). The page edges create no causes. | Exact for the scroll position. |
| **source: keyboard** | `getPosition()`. Steps, Home and End are ordinary `'frame'` frames with a `positionDelta`. | Stepwise. |
| **source: custom** | `getPosition()`, unless the source implements `getFramePosition(frameTime)` (`IFramePositionSource`, checked with `isFramePositionSource`). | At the source's update rate. |

### Pausing

Pause is exact: `engine.pause()` stops at the paused time, not at the last 100 ms tick. When that moves the position, the engine first dispatches up to it, so actions whose start or end lies between the last tick and the paused position (zero-length actions too) are started or ended at pause time, and `'time'` is emitted before `'pause'`. While paused, `engine.position`, `timeline-time` listeners, the started actions and the `'pause'` frame all agree, and resuming from the same position starts or ends nothing a second time.

### Subscription options

```ts
engine.onFrame(updateParameters, {phase: 'update'});
engine.onFrame(drawScene); // phase 'render' is the default
engine.onFrame(moveLabels, {phase: 'overlay', onlyOnChange: true});
```

- `phase`: in every frame the `'update'` handlers run first, then `'render'`, then `'overlay'`. Write values in `update`, draw in `render`, and place things on top of the drawing (DOM labels) in `overlay`.
- `onlyOnChange`: skip `'frame'` frames whose position did not change (a video that buffers, a scroll page at rest). The handler still gets its first frame, every labelled frame (`'pause'`, `'seek'`, ...) and the frame after a `requestFrame()` (also the one a `setParameter` requests).

A handler that throws is removed and logged once, so one broken subscriber cannot flood the console 60 times a second or stop the others.

### `requestFrame()`

`engine.requestFrame()` (or `services.requestFrame()`) asks for one frame with cause `'invalidate'`, for example after setting `canvas.width` on a resize cleared what a paused timeline drew. It does nothing without subscribers or after `destroy()`.

While the timeline plays, the next frame comes anyway: it stays an ordinary `'frame'` with its real `deltaTime`, so a subscriber that integrates over time loses nothing, but `onlyOnChange` subscribers receive it also when the position did not move (a scroll or keyboard timeline at rest, a stalled video).

### Engine options

```ts
new EngineFactory(importer, window, {
  engineOptions: {
    maxFrameDelta: 0.25,           // seconds, default 0.1
    frameScheduler: myScheduler,  // IFrameScheduler, default: the factory window's requestAnimationFrame
  },
});
```

- `maxFrameDelta` caps `deltaTime`. A larger wall-clock gap while playing is delivered as a `'gap'` frame with `jump: true`. It must be a positive finite number of seconds; the engine constructor throws otherwise.
- `frameScheduler` replaces `requestAnimationFrame` and `cancelAnimationFrame`, for tests or custom loops. `EngineFactory` defaults to the scheduler of the window it was given, so an engine created for an iframe runs on that iframe's frames; their timestamps are converted to the time origin of the global `performance`, which the RAF clock measures against. An `EligiusEngine` constructed directly uses the global functions, looked up on the first `onFrame()` call only.

### The 16 ms budget

All subscribers of an engine run in the same animation frame callback, in phase order, and share the display frame with the position source and the browser's own work. At 60 Hz that is about 16 ms in total. Keep handlers short: no layout reads, no allocations you can avoid, write only transforms or canvas state, and move heavy work out of the frame (precompute, or use a worker). `onlyOnChange` saves the work of frames that would draw the same picture.

### Action progress

`frame.progress(actionName)` returns the progress 0..1 of a timeline action on the current timeline at the frame position. It depends only on the position, so it is correct while scrubbing, after a backward seek and after a switch. Timeline action names need not be unique: with several actions of that name, the one with the greatest start at or before the position counts, or the first one when none has started. A name that the current timeline lacks returns `undefined`; a name that no timeline has also logs one `console.warn` per name with a "did you mean" hint. Lookups in later frames do not allocate.

Outside a frame, `getActionProgress(range, position, timelineDuration)` computes the same value:

```ts
import {getActionProgress} from 'eligius';

getActionProgress({start: 2, end: 6}, 4, 30); // 0.5
getActionProgress({start: 2, end: 4}, 4, 30); // 1: the end of the range is reached
getActionProgress({start: 2, end: -1}, 16, 30); // 0.5: an open range ends at the timeline duration
```

### A frame-driven controller: scrubbing a Lottie animation

`BaseController` is exported, so host code can write controllers on the same base as the built-in ones. `addFrameListener(services, handler, options?)` subscribes with the handler bound to the controller and releases the subscription in `detach()`. This controller drives a Lottie animation from the progress of a timeline action instead of letting it play on its own clock, so it pauses, seeks and scrubs with the timeline:

```ts
import {
  BaseController,
  EligiusResourceImporter,
  EngineFactory,
  type IEngineServices,
  type IEventbus,
  type IFrameInfo,
  type TOperationData,
} from 'eligius';
import lottie, {type AnimationItem} from 'lottie-web';

interface ILottieScrubData extends TOperationData {
  selectedElement: JQuery;
  path: string;
  actionName: string;
}

export class LottieScrubController extends BaseController<ILottieScrubData> {
  name = 'LottieScrubController';
  private animation?: AnimationItem;

  init(operationData: ILottieScrubData): void {
    this.operationData = operationData;
  }

  attach(eventbus: IEventbus, services: IEngineServices): void {
    this.beginAttach(eventbus);
    const {selectedElement, path} = this.operationData!;
    this.animation = lottie.loadAnimation({
      container: selectedElement[0],
      renderer: 'svg',
      loop: false,
      autoplay: false,
      path,
    });
    // The JSON loads asynchronously. A resting timeline (paused, after a
    // seek, the first 'subscribe' frame) sends no further frame, so ask for
    // one once the frames exist.
    this.animation.addEventListener('DOMLoaded', () => services.requestFrame());
    this.addFrameListener(services, this.scrub, {onlyOnChange: true});
  }

  override detach(eventbus: IEventbus): void {
    super.detach(eventbus); // removes the frame subscription
    this.animation?.destroy();
    this.animation = undefined;
  }

  private scrub(frame: IFrameInfo): void {
    const progress = frame.progress(this.operationData!.actionName);
    if (progress === undefined || !this.animation) {
      return;
    }
    const lastFrame = Math.max(this.animation.totalFrames - 1, 0);
    this.animation.goToAndStop(progress * lastFrame, true);
  }
}

const importer = new EligiusResourceImporter({
  controllers: {LottieScrubController},
});
const {engine} = new EngineFactory(importer, window).createEngine(configuration);
```

The configuration attaches it like any controller, here in an init action, and a timeline action named `Intro` sets the range the animation plays over:

```json
{"id": "o1", "systemName": "selectElement", "operationData": {"selector": "#intro"}},
{"id": "o2", "systemName": "getControllerInstance", "operationData": {"systemName": "LottieScrubController"}},
{"id": "o3", "systemName": "addControllerToElement", "operationData": {"path": "assets/intro.json", "actionName": "Intro"}}
```

Host controllers have no generated metadata, so the JSON schema does not type their operation data. `BaseController` itself is not a built-in controller and cannot be named in a configuration.

## Declarative frame parameters

A frame handler is code. To keep a presentation declarative, configuration (and the Eligian DSL) can instead drive named *parameters* of host objects frame by frame: a camera distance in a WebGL scene, the radius of a canvas 2D sketch, a morph weight of an SVG, the frame of a Lottie animation. Two operations do this, `setParameter` and `animateParameter`, and they reach their objects through the engine's parameter registry.

### Parameter targets

A parameter target is any object with a `setParameter(name, value)` method (`IParameterTarget`). It may list the names it accepts in `parameterNames`; any other name is then an error with a "did you mean" hint. Values are numbers, number arrays, strings or booleans (`TParameterValue`). `setParameter` runs synchronously, for animated parameters inside a frame, so keep it cheap: store the value and use it when you draw. An array value from an animation is a buffer that is reused every frame; copy it if you keep it.

Every engine has its own registry, `services.getParameterRegistry()`. Target names are unique per engine: registering a taken name throws. A controller registers with `BaseController.addParameterTarget(services, name, target)`, which unregisters the target again in `detach()`:

```ts
import {
  BaseController,
  EligiusResourceImporter,
  type IEngineServices,
  type IEventbus,
  type IFrameInfo,
  type TOperationData,
  type TParameterValue,
} from 'eligius';

interface IGlobeData extends TOperationData {
  selectedElement: JQuery;
  target: string;
}

export class GlobeController extends BaseController<IGlobeData> {
  name = 'GlobeController';
  private cameraDistance = 12;

  init(operationData: IGlobeData): void {
    this.operationData = operationData;
  }

  attach(eventbus: IEventbus, services: IEngineServices): void {
    this.beginAttach(eventbus);
    this.addParameterTarget(services, this.operationData!.target, {
      parameterNames: ['cameraDistance'],
      setParameter: (_name: string, value: TParameterValue) => {
        this.cameraDistance = value as number;
      },
    });
    // 'update' handlers (the parameters) run before 'render' handlers
    this.addFrameListener(services, this.draw, {onlyOnChange: true});
  }

  private draw(frame: IFrameInfo): void {
    // render the scene with this.cameraDistance
  }
}

const importer = new EligiusResourceImporter({controllers: {GlobeController}});
```

Host code without a controller registers directly; `register` returns the function that unregisters:

```ts
const unregister = services.getParameterRegistry().register('hud', {
  setParameter: (name, value) => hud.set(name, value),
});
```

The built-in `LottieController` is a target too: give it a `target` name and it accepts `progress` (0..1, over the frames of the current segment) and `frame` (a frame number). Both stop the animation at that frame (`goToAndStop`), so once a value arrives the timeline drives the animation instead of autoplay. A value that arrives while lottie-web is still loading is applied once the animation exists.

### `setParameter`

Writes one value once, immediately, when the operation runs. Any operation list can use it.

```json
{"id": "p1", "systemName": "setParameter", "operationData": {"target": "globe", "parameter": "cameraDistance", "value": 12}}
```

An unknown target, or a parameter the target does not list, throws an error that starts with `setParameter:` and carries a "did you mean" hint.

The write requests a frame, so frame handlers draw the new value also while the timeline is paused or a scroll or keyboard timeline rests; an `onlyOnChange` handler gets that frame too. When an `animateParameter` binding drives the same parameter, the written value holds until the position next moves (or a new binding of that parameter starts), whether the engine is paused or plays at rest; from then on the binding writes again.

### `animateParameter`

Ramps a parameter from `from` to `to` over the range of the timeline action whose start operations contain it. It only works there: in an init action, an event action or any other action it throws an error that starts with `animateParameter:`.

```json
{
  "id": "ta1", "name": "OrbitIn", "duration": {"start": 0, "end": 8}, "endOperations": [],
  "startOperations": [
    {"id": "a1", "systemName": "animateParameter", "operationData": {
      "target": "globe", "parameter": "cameraDistance", "from": 12, "to": 4, "easing": "easeInOutCubic"}},
    {"id": "a2", "systemName": "animateParameter", "operationData": {
      "target": "intro", "parameter": "progress", "from": 0, "to": 1}}
  ]
}
```

- `from` and `to` are both numbers, or both number arrays of the same length (a colour, a position); arrays are interpolated element by element.
- `easing` is optional and defaults to `linear`. The easings are `linear` and the `In`, `Out` and `InOut` variants of `Quad`, `Cubic`, `Sine` and `Expo` (`easeInQuad` ... `easeInOutExpo`). Each returns exactly 0 at 0 and exactly 1 at 1, so a ramp starts exactly at `from` and ends exactly at `to`. The linter reports any other name (E120), and the JSON schema lists them.
- The value of a frame is `interpolate(from, to, easing(progress))`, where `progress` is the action's progress at the frame position (`getActionProgress`, see "Action progress"). It depends only on the position, so pauses, seeks, scrubbing and backward jumps show the right value without any code.
- Values are written in the `update` phase of every frame whose position changed, before render handlers draw. A frame without movement writes nothing, and a binding made while the engine is paused is applied in the next frame.

The same helpers are exported for host code: `easings` (a frozen table of the easing functions, keyed by `TEasingName`) and `interpolateValue(from, to, t, out?)`, which writes array results into `out` when given, so a per-frame caller can reuse one buffer.

### Release rules

An `animateParameter` binding belongs to one *run* of its action. `TimelineAction.runId` counts the action's starts and changes synchronously in `start()`, so an action that ends and starts again within one tick (a loop wrap, two quick seeks) is a new run before any frame sees it. In the next frame after a run ends, its binding is released:

- On the same timeline, it writes the value for that frame's position once, then it is dropped: `to` when the playhead passed the end of the range, `from` when a seek went back before its start. When another binding of the same parameter is still active, that binding writes instead, so a short ramp that ends inside a longer one hands the parameter back to the longer one.
- After `switchTimeline`, it writes nothing: the frame belongs to the other timeline. A binding belongs to the timeline of its action, so it is also released without writing when a frame of another timeline arrives while its action is still ending.
- A binding made late by a run that was already superseded (its start operations were still awaiting something when the action ended and started again) belongs to that old run, and is released in the next frame without overwriting the current run's value.
- When the action started again, the new run's start operations bind again, and the frame shows the new run's value. A loop wrap therefore shows the values near the start of the ramp, never a flash of `to`.

So bindings never pile up, whatever the loops, seeks and switches. When several active bindings drive the same parameter of the same target, the one made last writes. A binding whose target is not registered yet waits for it, with one `console.warn` per target name, and writes as soon as the target registers. A binding for a parameter the target does not list, or whose `setParameter` throws, is removed with one `console.error`. Destroying the engine drops every target and binding without writing anything more.

### Start latency

A binding starts when its action's start operations run, and those run when the engine dispatches the action: on the first position update at or after the start of its range. Display frames run between position updates, so up to one dispatch interval (100 ms for `RafPositionSource` by default, a `timeupdate` interval for video) of the ramp's beginning can pass before the binding exists. The binding then evaluates at the current position: the skipped part is not replayed from `from`. Ramps that must show their first frames exactly should start on a dispatch boundary, or begin with a `setParameter` in an earlier action.

## Configuration API

Obviously having to type all of that JSON by hand can be a tad overwhelming and time consuming. Check out the [ConfigurationFactory](https://rolandzwaga.github.io/eligius/classes/ConfigurationFactory.html) for a strongly typed, fluent and extensible API to construct a configuration programmatically.

It is encouraged to use this API to build specialized DSL's for specific presentations.

Build tools that generate configurations in plain Node, without a DOM, can import the factory from the `eligius/configuration-api` entry: `import {ConfigurationFactory} from 'eligius/configuration-api';`. The `...ByType` methods need the main `eligius` entry; use the name-based methods there.

Also, there is the [Eligian](https://github.com/rolandzwaga/eligian) project that aims to become an actual programming language for the Eligius runtime.

## Extending Eligius

Most presentations need a little application specific code: an analytics call, a store update, a chart. Register it with the `EligiusResourceImporter` constructor instead of writing a resource importer of your own:

| Registration | Used by |
|---|---|
| `operations` | an operation `systemName` in any action |
| `functions` | the `customFunction` operation (`{systemName: 'myFunction'}`) |
| `controllers` | the `getControllerInstance` and `addControllerToElement` operations |
| `templates` | `"template:<name>"` placeholders anywhere in the configuration |
| `json` | `"json:<name>"` placeholders (the configuration receives a copy) |

`getImport` can retrieve any registered resource. A registered name that clashes with a built-in name (for example a custom `selectElement`) throws, unless you pass `override: true`. Operations and functions must be functions, not classes; controllers must be classes that implement `IController`. Misspelled names fail with a "did you mean" hint that includes the registered names.

A complete example: a custom `trackEvent` operation and a custom `formatPrice` function, authored with the fluent API and run by the engine.

```typescript
import {
  ConfigurationFactory,
  EligiusResourceImporter,
  EngineFactory,
  type TOperation,
} from 'eligius';

// 1. A custom operation: receives the operation data, returns it for the next operation
interface ITrackEventOperationData {
  category: string;
  settings: {endpoint: string};
}

const trackEvent: TOperation<ITrackEventOperationData> = function (operationData) {
  navigator.sendBeacon(operationData.settings.endpoint, operationData.category);
  return operationData;
};

// 2. A custom function for customFunction: `this` is the operation scope
function formatPrice(operationData: {amount: number; price?: string}) {
  operationData.price = `EUR ${operationData.amount.toFixed(2)}`;
}

// 3. Author the configuration. The fluent API checks operation names, so declare the
//    custom operation name (only the name: this also works in 'eligius/configuration-api')
const factory = new ConfigurationFactory(undefined, {customOperations: ['trackEvent']});
factory
  .init('en-US')
  .setContainerSelector('#app')
  .setLayoutTemplate('template:layout')
  .addTimeline('main', 'animation', 30, false, '#stage')
  .editTimelineProviderSettings()
  .addProvider('animation', 'RafPositionSource')
  .setContainer('#stage');

factory
  .createTimelineAction('main', 'Intro')
  .addDuration(0, 5)
  .addStartOperation('trackEvent', {category: 'intro', settings: 'json:analytics'})
  .addStartOperation('customFunction', {systemName: 'formatPrice', amount: 9.5})
  .next()
  .end();

const configuration = factory.getConfiguration();

// 4. Register the implementations and run the engine
const importer = new EligiusResourceImporter({
  operations: {trackEvent},
  functions: {formatPrice},
  templates: {layout: '<div id="stage"></div>'},
  json: {analytics: {endpoint: '/analytics'}},
});

const {engine, destroy} = new EngineFactory(importer, window).createEngine(configuration);
await engine.init();
await engine.start();
```

Custom operations have no generated metadata, so the JSON schema and the fluent API do not type or validate their operation data; only their names are checked. Custom position sources, container providers and playlists cannot be registered this way: build the importer with `createImporter` (next section), or pass your own `IResourceImporter` to the `EngineFactory` and delegate the other names to an `EligiusResourceImporter`.

## Smaller bundles (`eligius/runtime` and `createImporter`)

`EligiusResourceImporter` references every operation, controller and timeline provider, so a bundler has to keep them all. A presentation that plays a finished configuration can instead name only what it uses with `createImporter`, and import the engine from `eligius/runtime`:

```typescript
import {
  addClass,
  createImporter,
  DomContainerProvider,
  EngineFactory,
  RafPositionSource,
  selectElement,
  SimplePlaylist,
} from 'eligius/runtime';

const importer = createImporter({
  operations: {selectElement, addClass, trackEvent},
  providers: {RafPositionSource, DomContainerProvider, SimplePlaylist},
  functions: {formatPrice},
  templates: {layout: '<div id="stage"></div>'},
});

const {engine} = new EngineFactory(importer, window).createEngine(configuration);
await engine.init();
await engine.start();
```

`createImporter` takes the same `operations`, `functions`, `controllers`, `templates` and `json` maps as the `EligiusResourceImporter` registrations, plus `providers` (position sources, container providers and playlists) and `engines` (defaults to `{EligiusEngine}`). There are no built-in names, so there is no `override`. A misspelled name in the configuration fails with a "did you mean" hint over the names you passed.

`eligius/runtime` exports everything `eligius` exports except the fluent configuration API (`ConfigurationFactory` and the editors) and `EligiusResourceImporter`. Both entries come out of one build, so an application that imports from both shares one engine, one global data store and one JSON cache. Authoring tools that need the fluent API without a DOM use `eligius/configuration-api`.

The package declares `"sideEffects": false`. For a 15-operation sample deck (jQuery external, minified, gzipped):

| Importer and entry | Vite 8 (rolldown) | webpack 5 | esbuild |
|---|---|---|---|
| `EligiusResourceImporter` from `eligius` | 59.2 KB | 58.9 KB | 60.0 KB |
| `createImporter` from `eligius` | 28.1 KB | 28.3 KB | 49.0 KB |
| `createImporter` from `eligius/runtime` | 28.1 KB | 28.3 KB | 29.0 KB |

esbuild keeps the operation registration of the main entry, so use `eligius/runtime` there. The remaining size is the engine core; see `specs/007-aot-compiler/measurements.md` for the breakdown.

## Metadata import (`eligius/metadata`)

Tooling that only needs to *inspect* Eligius's operation, controller and event **metadata** — code generators, DSL compilers, completion providers, documentation tools — can import it from the dedicated `eligius/metadata` entry point:

```javascript
import { metadata, ctrlmetadata, eventmetadata } from 'eligius/metadata';

const operationNames = Object.keys(metadata);      // 'addClass', 'selectElement', ...
const { description, properties } = metadata.addClass();
```

This entry is bundled separately and contains **only metadata** — it does not pull in the engine runtime (jQuery, lottie-web). As a result it can be imported from a plain Node process **without a DOM**, unlike the main `eligius` entry, which evaluates the browser runtime (jQuery) on import and therefore requires a `window`.

Rule of thumb: use `eligius/metadata` for build-time and server-side tooling; use the main `eligius` entry to actually run the engine.

## Linting configurations (`eligius/lint`)

`lintConfiguration` checks a configuration at build time, in plain Node, without running it:

```javascript
import {lintConfiguration} from 'eligius/lint';

const diagnostics = lintConfiguration(configuration, {
  customOperations: ['trackEvent'],
  templates: ['layout'],
});
for (const {severity, code, path, message} of diagnostics) {
  console.log(`${severity} ${code} at ${path}: ${message}`);
}
// error E001 at timelines[0].timelineActions[0].startOperations[0].systemName: Unknown operation 'selectElemen' at ... Did you mean 'selectElement'?
// error E101 at timelines[0].timelineActions[0].startOperations[3].systemName: endWhen at index 3 has no open when to close. ...
// warning W110 at timelines[0].timelineActions[0].startOperations[1]: addClass: 'selectedElement' must be provided by an earlier operation ...
```

It runs the real `ConfigurationResolver` with stand-ins for the operations, controllers and timeline providers, so every error `createEngine` would throw is reported with the same message and JSON path (`E001`). It then checks every operation list:

| Code | Reports |
|---|---|
| `E101` | `when`/`forEach` blocks that are not balanced or do not nest, `breakForEach` outside a loop |
| `E111` / `W111` | a required property that neither the operation data nor an earlier operation provides |
| `E120` | a value outside its allowed literals (for example a `calc` operator) |
| `E130` / `E131` | a `when` expression that does not parse, an unknown operand |
| `E140` / `E141` | a property chain with `__proto__`, `prototype` or `constructor`, a `__proto__` key in operation data |
| `E160` / `W160` | an unrecognized `setData` target, a write to a scope field the engine uses |
| `E310` | a `requestAction` name that no action has |
| `W110` | a dependency (such as `selectedElement`) that no earlier operation provides |
| `W150` | a property chain in a field the operation does not resolve, so it is passed on as text |
| `W151` | an `$operationdata` read of a property that nothing provides |

Errors are certain. Warnings are likely mistakes; the data-flow warnings are only reported for timeline actions and init actions, which start with empty operation data, and never after an operation whose effect on the data is not described (a custom operation, `customFunction`, `startAction`). The options name the custom operations, controllers, providers and functions the host registers, and optionally the templates and JSON values `template:` and `json:` placeholders may use.

The engine reports the `E101` shapes as well: `ConfigurationResolver` warns about them on the console (or through its `onWarning` option) while still resolving the configuration. They become errors in the next major version.

## Source documentation

[Check out this link for the full type docs](https://rolandzwaga.github.io/eligius/)

## installation

```sh
npm install eligius
```

or

```sh
yarn add eligius
```

Peer dependencies:

- `jquery` (required)
- `lottie-web` (optional, only for `LottieController`, loaded on first use)
- `@types/jquery` (optional, for TypeScript users of the main entry; also add `"DOM"` to your `lib`)

Upgrading from 3.x? Version 4.0.0 replaces the video.js player with the native video element and removes the `options` key of `VideoPositionSource`; read the [changelog](CHANGELOG.md) first. Upgrading from 2.x? Read the 3.0.0 breaking changes too.

## development

- run `npm install`
- Use `npm test -- --run` to run the unit tests (tests use Vitest)
- Use `npm run typecheck` and `npm run lint` before committing
- Use `npm run build` to create a production library bundle, then `npm run check:types` to verify the published type declarations
