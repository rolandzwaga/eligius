# Eligius

A Javascript engine that allows arbitrary functionality to be triggered according to a given timeline provider. A timeline provider can be a video, an audio file, a request animation frame loop, etc.

The engine can be the basis for video annotations, presentation software or interactive infographics, for example.

Eligius is NOT a game or animation engine, instead, it is a Story Telling Engine.

## Eligian

Eligius is also the runtime for the [Eligian](https://github.com/rolandzwaga/eligian) language.

[How the Eligius engine works, drawn as a music box](https://eligian.dev/engine/) is a five minute presentation, written in Eligian, that shows timelines, ticks, actions, operations, events, routes and frames in 3D.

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

#### Captions

`tracks` gives a video captions the visitor can switch on and off, from WebVTT files (`.vtt`), one per language:

```json
{
  "systemName": "VideoPositionSource",
  "selector": "#video",
  "sources": [{"src": "/intro.mp4", "type": "video/mp4"}],
  "tracks": [
    {"src": "/intro.en.vtt", "srclang": "en-US", "label": "English"},
    {"src": "/intro.nl.vtt", "srclang": "nl-NL", "label": "Nederlands"}
  ]
}
```

- The engine's language chooses the file, also when it changes: the same code first, then the same language (`nl` for `nl-NL`), then the first file. Only that file is requested.
- Captions are hidden until someone switches them on. `"showCaptions": true` shows them from the start.
- The video has no controls of its own, so give the visitor a button with a [`CaptionsToggleController`](#player-controls). Host code can broadcast `captions-toggle-request` and ask `eventbus.request('captions-state-request')`: `'showing'`, `'hidden'` or `'unavailable'`. The choice holds for every timeline.
- The browser draws the captions inside the video. Style them with `video::cue`, and keep the bottom of the video free of other elements.
- The files must be on the same origin as the page. One that does not load is reported as a warning, and the video plays without it.

A position source of your own takes part when it implements `ICaptionSource`.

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

This defines the default language, the value needs to equal one of the `languageCode` values in the `availableLanguages` properties. The host can let the engine start in the visitor's own language; see [The visitor's language](#the-visitors-language-languagepreference).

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

### routes

Named places in a presentation, which a URL such as `page.html#/chapter-2` can point to. A route lies at the start of a named timeline action (recommended: it follows the action when the content is edited) or at a fixed position:

```json
{
    ...
    "routes": [
        {"name": "intro", "timelineUri": "main", "position": 0},
        {"name": "chapter-2", "timelineUri": "main", "action": "ChapterTwo"}
    ]
    ...
}
```

See [Routes and deep links](#routes-and-deep-links) for the rules, the engine API and the URL integration.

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

### messages

The messages this presentation exchanges with others in the same browser, by default. See [Messages between presentations](#messages-between-presentations).

```json
{
    ...
    "messages": {
        "channel": "quiz-night",
        "declarations": [
            {"name": "vote", "argumentTypes": ["string"]},
            {"name": "question", "argumentTypes": ["number"], "kept": true}
        ]
    }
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

Configurations cannot run arbitrary code: operations, functions and controllers are looked up by name in the resource importer, and property chains cannot reach `window` or object prototypes. Translations and subtitles are sanitized, and `createElement`/`setElementAttributes` refuse event-handler attributes and `javascript:` URLs. `setElementContent` string templates are inserted as HTML, so build those from configuration only, never from user input. Show a text that comes from outside, such as a form field or a [message](#messages-between-presentations), with `setElementText`: it never reads HTML.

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

`playToggle` takes a hotkeys-js key (`'space'`, `'ctrl+p, command+p'`) or `false`. `scope: 'engineRoot'` reacts only while the focus is inside the engine root, which suits embedded widgets. With the default `scope: 'document'` a press while nothing has focus also counts; when several engines share a page, that press toggles only the engine you last clicked or focused (otherwise the first one created). Buttons, links and form fields always keep the key, except that a slider (`<input type="range">`) only keeps the keys that move it, so space toggles there too. `playToggleHotkey` is deprecated in favour of `input.playToggle`.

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

#### Jump events

Two events bracket every jump of the position, so host code can compare the screen before and after it:

| Event | Arguments | When |
|---|---|---|
| `jumpStart` | `jump` | a `seek()`, a `navigate()` or a timeline switch is about to happen; the DOM is still as it was |
| `jumpEnd` | `jump`, `completed` | that jump is over: it reached its target (`true`) or gave up (`false`) |

`jump` is a frozen `IJump`: `id`, `kind` (`'seek'`, `'navigate'` or `'switch'`), `fromTimelineUri`, `fromPosition`, `toTimelineUri`, `toPosition` and, for a navigation, `routeName`.

**The guarantee:** every `jumpStart` is followed by exactly one `jumpEnd` with the same object, unless the engine is destroyed first. A jump that supersedes another one may start before the superseded one ends.

- A seek, and a navigation to a route on the current timeline (also to the current route), emit `jumpStart` directly before `seekStart` and `jumpEnd` after `time`.
- A timeline switch (`switchTimeline()`, `request-timeline-uri`, a keyboard timeline switch) and a navigation to a route on another timeline emit `jumpStart` before the current timeline is left, and `jumpEnd` once the start operations at the target have begun.
- With `completed` `true` the end operations of the actions the jump left have finished. Start operations are not awaited, and neither are end operations that an earlier, superseded jump left running.

**Not a jump:** playback, a loop wrap, `pause()`, `stop()`, a position source that moves by itself (scrolling, keyboard steps), a seek or navigation that does nothing (an invalid position or one beyond the duration, a call superseded before its turn), a switch to the current timeline, and a switch that fails before it leaves the current timeline.

The two events are not forwarded to the eventbus.

### Engine Properties

The engine exposes read-only properties:

```javascript
engine.position           // Current timeline position in seconds (supports fractional values like 5.3)
engine.duration           // Timeline duration (number | undefined)
engine.playState          // 'stopped' | 'playing' | 'paused'
engine.currentTimelineUri // Current timeline URI (string)
engine.container          // Timeline container element (JQuery)
engine.engineRoot         // Engine root element (JQuery)
engine.routes             // All resolved routes, in declaration order
engine.currentRoute       // The route at or before the position on the current timeline (or undefined)
```

### Engine Playback Control

```javascript
await engine.start();        // Start playback
engine.pause();              // Pause playback
engine.stop();               // Stop and reset to beginning
await engine.seek(10.5);     // Seek to position (seconds, supports fractional values)
await engine.switchTimeline('timeline-uri', 5.3);  // Switch timeline, optionally at position
await engine.navigate('chapter-2');  // Go to a route, keeping the play state
```

## Player controls

Four built-in controllers make a player out of your own elements. Attach them like any controller (`selectElement`, `getControllerInstance`, `addControllerToElement`), usually in an init action, so one set of controls serves every timeline. They read the engine's state when they attach, so they are also right when a timeline action adds them during playback, and removing them gives the elements back as they were.

```html
<button type="button" id="play"></button>
<input type="range" id="bar" aria-label="Position">
<span id="time"></span>
<button type="button" id="captions">CC</button>
```

| Controller | On | Settings, all optional |
|---|---|---|
| `PlayToggleController` | one or more buttons | `playTranslationKey`, `pauseTranslationKey`, `replayTranslationKey` |
| `ScrubberController` | an `<input type="range">` | `translationKey`, `step` (1), `pageStep` (10) |
| `PositionTextController` | any element | `format` (`{{position}}`), `translationKey` |
| `CaptionsToggleController` | one or more buttons | `translationKey` |

**`PlayToggleController`** toggles playback on a click. It sets `data-state` to `playing`, `paused` or `ended` for your CSS, and `aria-label` to the translation for that state. At the end a click plays from the start. A program that binds the space key too (`KeyboardController`) toggles once per press, also when the button has the focus. A key handler of your own must call `preventDefault()` for that.

**`ScrubberController`** shows the position and seeks. A playing timeline pauses while the handle is held and goes on afterwards; released at the very end, it ends. The arrow keys go `step` seconds, Page Up and Page Down `pageStep` seconds, Home and End to the start and the end, and these keys do not reach other key bindings. All other keys do: after a drag, space still plays and pauses. `KeyboardController` and the play toggle treat every `<input type="range">` in the engine root this way, and a `KeyboardStepSource` does not step while one has the focus. The CSS variable `--progress` (0 to 1) colours the part that has played:

```css
#bar { background: linear-gradient(gold, gold) 0 / calc(var(--progress) * 100%) 100% no-repeat; }
```

`aria-valuetext` is `1:05 / 2:30`, or the translation named by `translationKey`.

**`PositionTextController`** writes the position as text. Its `format`, and the translations of both controllers, may use `{{position}}` and `{{duration}}` (`1:05`), `{{seconds}}` and `{{total}}` (`65`), `{{tenths}}` and `{{totalTenths}}` (`65.3`), all rounded down:

```json
{"en-US": {"player": {"at": "{{seconds}} of {{total}} seconds"}}}
```

**`CaptionsToggleController`** switches the [captions of the video](#captions) on and off. It sets `aria-pressed`, and `data-state` to `showing`, `hidden` or `unavailable` for your CSS. On a timeline without captions the button has `aria-disabled="true"`. `translationKey` names the button ("Captions"), not its state: a screen reader adds "pressed" itself.

A host control can ask for the play state with `eventbus.request('timeline-play-state-request')`: `'playing'`, `'paused'`, `'stopped'` or `'ended'`. During the `timeline-complete` event the answer is still `'playing'`, because the engine stops right after it; ask again in a microtask.

## Choosing a language

**`LanguageController`** makes the buttons in the selected element choose the language. The `value` of each is a code from `locales`. A click broadcasts `language-change`, so all labels follow, and the button of the current language gets `aria-current="true"`. It has no settings.

```html
<nav id="languages">
  <button type="button" value="en-US" lang="en">English</button>
  <button type="button" value="nl-NL" lang="nl">Nederlands</button>
</nav>
```

### The visitor's language (`languagePreference`)

```ts
const factory = new EngineFactory(new EligiusResourceImporter(), window, {
  languagePreference: true, // or {parameter: 'language', storageKey: false}
});
```

| Option | Default | Meaning |
|---|---|---|
| `parameter` | `'lang'` | The query parameter, or `false` to leave the address alone |
| `storageKey` | `'language'` | The key in local storage, or `false` to store nothing |

- **First language:** that of the address (`?lang=nl`), else the stored one, else the configured `language`. `nl-NL` and `nl` both work, and a language that is not in `locales` is skipped. It is set before the init actions, so the first labels are right. No `language-change` is broadcast for it.
- **A choice** is written to both, as `nl`, or as `en-GB` when the configuration has several kinds of English. The address is replaced, so Back does not step through languages. Its other parameters and the `#/route` stay, and the configured language needs no parameter.
- **Two engines on a page:** the first one created with this option owns the language. The second warns, starts in its configured language and remembers nothing.

The `lang` attribute, title and canonical link of the page are up to the host:

```ts
const {eventbus, localeManager} = factory.createEngine(config);
const showLanguage = () => {
  document.documentElement.lang = localeManager.locale;
};
showLanguage();
eventbus.on('language-change', showLanguage);
```

## Reduced motion

A visitor can ask their system for less motion, because large movements make them dizzy or ill. With `motion: 'system'` an engine follows that setting, also when it changes while the page is open:

```ts
new EngineFactory(new EligiusResourceImporter(), window, {motion: 'system'});
```

| `motion` | Meaning |
|---|---|
| `'full'` (default) | all motion, whatever the visitor asked for |
| `'system'` | what the visitor asked for (`prefers-reduced-motion`) |
| `'reduced'` | reduced motion for everyone, for a preview or a setting on your page |

With reduced motion:

- **`tween` and `runChoreography`**: a step that moves, grows or turns something shows its end as soon as it starts. A step is one tween, one keyframe or one element of a `stagger`. Delays and lengths stay as they are, so everything appears and leaves at the same position as before, and a seek shows the same as playback. A step that only changes `opacity`, `autoAlpha`, `visibility` or a colour plays as usual. A step that does both, such as `{autoAlpha: 0, y: 40}`, jumps as a whole.
- **`animate`** shows its end state at once and resolves.
- **`keepMotion: true`** on a `tween` or a `runChoreography` plays the motion for everyone. Use it only where the motion is the content, such as the orbit of a planet.
- **`services.prefersReducedMotion()`** is `true`. Follow it in your own controllers, renderers and operations, and ask at the moment something is about to move. A choreography finds `reducedMotion` in the context of `build`; one that builds a calmer version of its own needs `keepMotion: true` on the operation, or the engine takes the motion out as well.

The option does not reach these:

- **Your stylesheet**: use `@media (prefers-reduced-motion: reduce)`. `animateWithClass` is a CSS animation, so it follows that too.
- **`animateParameter`**: its value often is the content. The renderer decides.
- **`scrollToElement` and `scrollToPosition` with `behavior: 'smooth'`, `LottieController`, videos and the [Flip recipe](#animated-jumps-with-flip)**: they move as before.

## Expressions

`when` takes a condition, and `evaluate` puts the values of expressions in the operation data. Both read the same small language, and nothing in it runs as code:

```json
[
  {"systemName": "evaluate", "operationData": {"expressions": {
    "points": "$globaldata.points + 1",
    "label": "'Score: ' ~ $globaldata.points + 1"
  }}},
  {"systemName": "setData", "operationData": {"properties": {"$globaldata.points": "$operationdata.points"}}}
]
```

| From high to low | |
|---|---|
| values | `1.5`, `'text'`, `"text as in JSON, so also with \" or ' in it"`, `true`, `false`, `null`, and property chains: `$operationdata.a`, `$globaldata.a`, `$scope.a` |
| `**` | power |
| `!` `-` | negation |
| `*` `/` `%`, then `+` `-` | arithmetic with numbers, as `calc` does it: `'2'` counts as 2, and what is no number gives `NaN` |
| `~` | joins two texts; a missing value is an empty text |
| `==` `!=` `<` `<=` `>` `>=` | comparison, strict and not chained |
| `&&`, then `\|\|` | and, or; the right side is not read when the left side decides. In `when` they give `true` or `false`, in `evaluate` one of their sides, so `$globaldata.name \|\| 'nobody'` has a default |

**Arithmetic operators and `~` need a space on both sides**, since a name can have those characters in it: `$scope.a - 1` subtracts, and `$scope.a-1` is the property `a-1`.

## Moving the focus

`setFocus` moves the keyboard focus to the selected element, for example to the title of a chapter, so that a screen reader reads it. A heading needs `tabindex="-1"` for that.

| What starts the operation | Focus |
|---|---|
| playback, a navigation to a route, a timeline change, a click or a key binding | moves |
| a seek (a scrubber, `engine.seek()`, `timeline-seek-request`) that enters or leaves the action | stays: a visitor who drags a scrubber keeps it |

The browser scrolls the element into view, unless `preventScroll` is `true`. When the element cannot take the focus (no `tabindex`, hidden, disabled), a warning is logged. An operation of your own finds the same difference in `this.bySeek`.

## Messages between presentations

Two presentations can talk to each other: a speaker's window and the big screen, or a quiz and its score board. Both name the same channel and declare the messages they know ([configuration](#messages)):

| | |
|---|---|
| `channel` | everything with this name on the same origin hears each other, so give two talks two names |
| `name` | the name of a message, unique among the declarations |
| `argumentTypes` | the type of each argument: `string`, `number` or `boolean`. Leave it out for none |
| `kept` | `true` for a message that says how things are, such as the current question. Default `false`: something happened, such as a vote |

One side sends with the `sendMessage` operation:

```json
{"systemName": "sendMessage", "operationData": {"messageName": "vote", "messageArgs": ["A"]}}
```

The other side has an event action on the event `message`, with the name of the message as its topic:

```json
{
    "name": "ShowVote",
    "eventName": "message",
    "eventTopic": "vote",
    "startOperations": [
        {"systemName": "setOperationData", "operationData": {"properties": {"text": "$operationdata.eventArgs[0]"}}},
        {"systemName": "selectElement", "operationData": {"selector": "#vote"}},
        {"systemName": "setElementText"}
    ]
}
```

- **The sender does not get its own message.** Nothing waits for an answer either, and there is no sign whether anyone was there.
- **A presentation that opens later** gets the last `kept` message of each name, as long as the presentation that sent it is open. It gets nothing else of what it missed.
- **A seek sends only `kept` messages.** It runs actions that may have run before, and nobody votes again because of that. Playback, a navigation, a timeline change and user input send everything.
- **Messages that arrive before `init()` is done** wait until it is.
- **What does not fit is dropped** with a warning in the console: an unknown name, another number of arguments, another type, a text of more than 10,000 characters. The other side can be an older version, or another page altogether. What you send yourself is an error when it does not fit.
- **At most 200 messages a second** leave a presentation. Two presentations that answer each other's messages would otherwise keep each other busy for ever.
- **Who sent it** comes after the arguments: `eventArgs[1]` of a `vote` is a text that is the same for every message of one engine, and different for another. It only tells senders apart, and a page can make one up. A server can put a `from` there that it knows to be true, for example to count one vote per phone.
- Your own controllers and operations send with `services.sendMessage(name, args)`.

Messages travel through a [`BroadcastChannel`](https://developer.mozilla.org/en-US/docs/Web/API/BroadcastChannel): between the windows, tabs and frames of one browser, on the same origin (the same protocol, host and port). They are not secret: any page on that origin can read and send them.

To reach other devices, give the factory a transport of your own. It has to pass on what it gets to everyone else on the channel, in order, and nothing more; `messages: false` opens no channel, for a preview or a recording:

```ts
const transport = (channel: string): IMessageTransport => {
  const url = `/messages/${encodeURIComponent(channel)}`; // your server
  const source = new EventSource(url);
  return {
    send: data => void fetch(url, {method: 'POST', body: JSON.stringify(data)}),
    onReceive: handler => {
      source.onmessage = event => handler(JSON.parse(event.data));
    },
    close: () => source.close(),
  };
};

new EngineFactory(new EligiusResourceImporter(), window, {messages: {transport}});
```

A server between devices should not pass on whatever it gets. `readMessageEnvelope(data, declarations)` from `eligius/messages`, which runs in plain Node, compares it with the declarations by the rules of the engine. It gives the envelope without anything extra, or `{refused}` with the reason.

## Routes and deep links

A linear presentation, where what is on screen follows from the timeline position, can name its places. Each route is a named position on a timeline. The engine reports the route the presentation is in, `engine.navigate(name)` goes to one, and with the `routeHistory` factory option the URL hash follows the route (`page.html#/chapter-2`): a link to that URL opens the presentation at the route (a deep link), and the browser's Back and Forward buttons move between the routes the user went to.

Branching presentations, where user choices or variables decide what is on screen, are out of scope: a deep link restores a position, not choices.

### Declaring routes

```json
{
    "timelines": [
        {"uri": "main", "type": "animation", "duration": 60, "timelineActions": [
            {"name": "Intro", "duration": {"start": 0, "end": 20}, ...},
            {"name": "ChapterTwo", "duration": {"start": 20, "end": 60}, ...}
        ], ...},
        {"uri": "extra", "type": "animation", "duration": 30, ...}
    ],
    "routes": [
        {"name": "intro", "timelineUri": "main", "position": 0},
        {"name": "chapter-2", "timelineUri": "main", "action": "ChapterTwo"},
        {"name": "appendix", "timelineUri": "extra", "position": 0}
    ]
}
```

Every route has a `name`, the `timelineUri` of the timeline it lies on, and exactly one of:

- `action`: the name of a timeline action on that timeline. The route lies at the action's `duration.start`. This is the recommended form, because the route moves with the action when the timing changes.
- `position`: a position in seconds.

Three optional fields describe the route for a menu: `label` (menu text), `translationKey` (a dot-notation key into the `locales` for the menu text) and `menu` (`false` keeps the route out of a menu built from the routes, while its URL and `navigate()` still work; default `true`). A resolved route always has `menu`, and `label` and `translationKey` only when they are configured.

The resolver checks the routes when the engine is created, and `eligius/lint` reports the same errors as `E001`. Every error names the JSON path, for example `Invalid configuration at routes[1].action: ...`. The rules:

| Rule | Why |
|---|---|
| A name starts with a letter or digit, followed by letters, digits, `.`, `_`, `~` or `-` (`/^[A-Za-z0-9][A-Za-z0-9._~-]*$/`) | It stands in the URL unencoded. `/` is kept free for a later position offset (`#/chapter-2/12.5`). |
| Names are unique | A URL names one place. |
| `timelineUri` names a timeline | With a "did you mean" hint. |
| Exactly one of `action` and `position` | |
| `action` names exactly one timeline action on that timeline, and that action is not zero-length | An ambiguous name has no single start. A seek never starts a zero-length action, so its route would show nothing. An open end (`-1`) is fine. |
| `position` is a finite number >= 0 and at most the timeline duration | `mediaplayer` timelines are not checked here: their duration is only known once the media loads, so `navigate` checks it at run time. |
| Two routes never share one position on one timeline | `currentRoute` would be ambiguous. |
| `label` and `translationKey` are strings and `menu` is `true` or `false`, when present | |
| `routes` and the route names are written out, not `json:` or `config:` placeholders | They are checked before placeholders are resolved. |

The first route is the **home route**: an unknown name or an empty hash in the URL leads there.

### Engine API

```ts
engine.routes;        // readonly IResolvedRoute[]: {name, timelineUri, position}, in declaration order, available before init()
engine.currentRoute;  // the route of the current timeline with the greatest position <= engine.position, or undefined

engine.on('routeChange', (route, previous, cause, history) => {
  // route and previous: IResolvedRoute | undefined
});

await engine.navigate('chapter-2');                    // history 'push' (default)
await engine.navigate('chapter-2', {history: 'none'}); // a navigation that follows the URL
await engine.navigate('chapter-2', {play: true});      // play from the route, also when stopped or paused
```

`currentRoute` is `undefined` before the first route of the current timeline and on a timeline without routes. A natural end of the timeline keeps it. `routeChange` fires only when `currentRoute` changes, with the reason and what a URL integration should do with it:

| `cause` | When | `history` |
|---|---|---|
| `'init'` | `init()` completed, before `initialized` | `'none'` |
| `'navigate'` | `engine.navigate()` (also the `navigateToRoute` operation and the URL integration) | the `history` option, default `'push'` |
| `'playback'` | the position moved while playing, after the `time` event (also a loop wrap and the exact paused position of `pause()`) | `'replace'` |
| `'seek'` | `seek()`, `timeline-seek-request`, a progress bar scrub; once the source reached the target, before `seekComplete` | `'replace'` |
| `'switch'` | `switchTimeline()`, `request-timeline-uri`, a keyboard timeline switch; after `timelineChange` | `'replace'` |
| `'stop'` | `stop()`, after `stop` | `'replace'` |

| `history` | Meaning |
|---|---|
| `'push'` | The user went somewhere: add a history entry. |
| `'replace'` | The presentation moved on its own (or by a scrub): replace the current entry, so Back does not step through every chapter that played. |
| `'none'` | Leave the history alone: the change follows the URL (deep link, Back, Forward) or is the initial route. |

The engine's eventbus carries the same change as `timeline-route-change`, with the route names and the cause only (no route objects, no history mode), for controllers and event actions:

```ts
eventbus.on('timeline-route-change', (routeName, previousRouteName, cause) => {
  // routeName and previousRouteName: string | undefined
});
```

`navigate(name, options?)` is one transport command, queued like `seek()` and `switchTimeline()`:

- A route on the current timeline is a seek to its position. The events are `seekStart`, `routeChange`, `seekComplete`, `time`. The route is committed before the actions are reconciled, so ticks during a slow end operation never announce it first.
- A route on another timeline switches to it: the target source is checked first (a failed check leaves the current timeline running), then the current timeline is deactivated and its actions end, the target is seeked to the route, `timelineChange` and `routeChange` follow, and the covering actions start.
- Without `play: true` a navigation never starts the engine; the play state at the moment of the call decides. A stopped engine stays stopped. A paused engine stays paused on the same timeline, but a navigate to a route on another timeline leaves it `'stopped'`, because the new timeline's source is not activated. A playing engine plays on from the route. A blocked activation (`NotAllowedError` of a video) rejects after the route was reached and announced; start again from a user gesture.
- With `play: true` the engine plays from the route whatever the play state was (stopped, paused or ended), on the same or another timeline, and emits `start` (eventbus `timeline-play`) when it was not playing. A `pause()` or `stop()` called after `navigate()` still wins, and a navigation that is superseded does not play. The URL integration never passes it, so a deep link, Back and Forward never autoplay.
- Navigating to the current route rewinds to its start, without a `routeChange` and without restarting an action that is active there.
- A later `navigate()` or `seek()` supersedes an earlier one that has not run yet (it then resolves without effect). A timeline switch that has started completes first.
- It rejects before `init()`, for an unknown name (with a "did you mean" hint and the known names), for a route beyond the duration of its source, and for a route at a position other than 0 on a source that cannot seek. These checks change nothing.
- It resolves without effect after `destroy()`.
- **Never await it from an operation or init action**: the navigation waits for the running transport command, which waits for that operation. Use the `navigateToRoute` operation instead.

### URL hash and browser history (`routeHistory`)

```ts
const factory = new EngineFactory(new EligiusResourceImporter(), window, {
  routeHistory: true, // or {prefix: '#!/'} on a page that has its own #/ router
});
const {engine, destroy} = factory.createEngine(config);

await engine.init();  // a #/chapter-2 in the URL is applied here: after the init actions, paused
await engine.start(); // plays from the route
```

`routeHistory` (default off) gives each engine a `RouteHistoryAdapter` (exported, for engines built without the factory) on the factory's window, so an engine in an iframe uses the iframe's URL. The hash is the prefix (default `'#/'`, must start with `#`) plus the route name. The adapter connects when the engine is created and disconnects when it is destroyed, through the returned `destroy()` or `engine.destroy()`; it then leaves the URL as it is.

| Situation | What happens |
|---|---|
| `init()` with `#/chapter-2` | After the init actions the engine navigates there with history `'none'`, as the next transport command. Another timeline is switched to without starting it. |
| `init()` with `#/chapter-2` while a navigation with history `'push'` started during init is pending (`engine.pushNavigationPending`, a click while init actions load) | The hash is not followed: that navigation goes ahead and adds its own entry. The URL is replaced by the current route's hash first (an unknown name is still warned). |
| `init()` with `#/chapter-2` while only automatic navigations are pending (history `'replace'`: a `navigateToRoute` in an init action, or in an event action on the engine's own `'init'` route change) | The deep link is followed as usual; it runs after them and wins. |
| `init()` with `#/chapter-9` (unknown) | One warning with a "did you mean" hint; the URL is replaced by the home route, and the engine navigates there. |
| `init()` with no hash, `#` or `#/` | The URL is replaced by the current route's hash, so the first history entry names a route. |
| `init()` with `#notes` (no prefix) | Left alone: it is a page anchor. The first route change overwrites it (a replace). |
| `routeChange` with `push` | `history.pushState` with the route hash, unless the hash already shows it. A pending trailing replace is written to the entry being left first, so Back returns to where the user was. |
| `routeChange` with `replace` | `history.replaceState`, keeping `history.state`. At most one write per 250 ms: further replaces within that time collapse into one trailing write of the latest hash. Held while a navigation that follows the URL has not settled (the old timeline plays on while a video timeline loads, and must not overwrite the entry the browser moved to); once it settles, a held replace puts the URL on the current route. |
| `routeChange` with `none`, or to no route | Nothing is written. |
| Back or Forward to `#/intro`, an edited hash, a clicked `<a href="#/intro">` | The engine navigates to `intro` with history `'none'`, also when it is the current route (Back to a route entry rewinds to its start). Browsers fire `popstate`, `hashchange` or both for one traversal; it navigates once. |
| Back to an empty entry | The engine navigates to the home route. |
| Back to `#/unknown` | One warning; the URL is replaced by the current route's hash. |
| Back to `#notes` (no prefix) | Ignored. |
| A navigation the adapter started rejects | Logged; once no navigation the adapter started is pending, the URL is replaced by the current route's hash (never pushed). |
| A history call the browser refuses (`SecurityError` when called too often) | Logged once, then ignored. |
| A second engine with `routeHistory` on the same window | One warning; it never reads or writes the URL. Only the first engine owns it. |
| An engine without routes | The adapter does nothing and does not claim the window. |

`popstate` and `hashchange` events before `initialized` are ignored; the hash is read when the engine emits `initialized`, so a hash set between `createEngine()` and `init()` counts.

### The `navigateToRoute` operation

Configuration buttons navigate with the `navigateToRoute` operation (`routeName`, required; `play`, optional: play from the route whatever the play state is). It starts the navigation and returns at once, so an init action running it cannot deadlock the transport queue. Its history mode follows who started the run (the operation scope's `automatic`):

| The run was started by | `automatic` | History |
|---|---|---|
| the engine dispatching a timeline action (playback, a seek, a deep link, Back) | `true` | `'replace'` |
| the engine starting or ending an init action | `true` | `'replace'` |
| an event action on an event the engine broadcasts during playback: `timeline-complete`, `timeline-route-change`, `timeline-time`, `timeline-firstframe`, `timeline-restart`, `timeline-current-timeline-change` (with or without a topic) | `true` | `'replace'` |
| an event action on any other event | `false` | `'push'` |
| a `DOMEventListenerController`, `KeyboardController` or `NavigationController`, or host code calling `action.start()` | `false` | `'push'` |

An action run through `requestAction` and `startAction` or `endAction` inherits its caller's row. The check is by event name: host code that broadcasts one of the playback event names itself counts as playback too, and only those names count: an event action on a custom event pushes, also when a timeline action broadcasts that event with `broadcastEvent` during playback (`eligius/lint` reports it as `W331`). **Two event actions on `timeline-route-change` that navigate to each other's routes loop forever, and so does a single `navigateToRoute` in an event action on `timeline-time`:** the navigation's own seek broadcasts `timeline-time` again, so playback stays pinned to the route and every later navigation is overridden.

Chain chapters with an event action on `timeline-complete` that navigates to the next chapter: each chapter replaces the history entry, so Back does not step through every chapter that played. **Put `navigateToRoute` before any asynchronous operation in that action** (`animateWithClass`, `wait`, `loadJson`): a RAF or video source stops itself right after it reports its end, and `navigateToRoute` takes the play state when it runs, so a navigation that runs after a fade-out reaches the next chapter but leaves it `'stopped'` (unless it has `play: true`). Fade the next chapter in from its own timeline actions instead. An unknown route name throws `navigateToRoute: cannot navigate to route '<name>'. ...` with a "did you mean" hint. A navigation that rejects later is logged and broadcast as `engine-command-error` with `['navigate', error]`.

```json
{
    "initActions": [
        {"name": "WireSkipButton", "startOperations": [
            {"systemName": "selectElement", "operationData": {"selector": "#skip"}},
            {"systemName": "getControllerInstance", "operationData": {"systemName": "DOMEventListenerController"}},
            {"systemName": "addControllerToElement", "operationData": {"eventName": "click", "actions": ["GoToAppendix"]}}
        ], "endOperations": []}
    ],
    "actions": [
        {"name": "GoToAppendix", "startOperations": [
            {"systemName": "navigateToRoute", "operationData": {"routeName": "appendix"}}
        ], "endOperations": []}
    ]
}
```

Plain layout anchors work too: `<a href="#/appendix">Appendix</a>` makes the browser push the entry, and the adapter navigates.

Controllers and operations reach the routes of their own engine through `services.getRoutes()`, `services.getCurrentRoute()` (the current route at the moment of the call; on `timeline-route-change`, call it again rather than trusting the route name in the event, which is stale when a listener that ran first stopped or moved the engine, and can come from another engine on a shared eventbus), `services.getRouteHref(name)` (the route's URL hash for a link: the `routeHistory` prefix plus the name, `#/<name>` without `routeHistory`) and `services.navigateToRoute(name, options?)`, which throws synchronously for an unknown name and never returns the promise.

### Authoring rules

- **A jump rebuilds the covering actions only.** A deep link, `navigate`, Back and Forward are seeks: the engine ends the actions that are active and not at the target, and starts every action that covers the target (an open-ended action counts). It does not replay what happened before the target: state set by actions that already ended there, globals, variables, earlier broadcasts to event actions, the end values of `animateParameter` ramps and language switches. Keep what a route needs on screen in actions that cover the route position, or in open-ended actions.
- **`await engine.init()` before `engine.start()`.** The deep link is the first transport command after the init task. A `start()` called without awaiting `init()` is queued before it, so the actions at 0 show briefly before the jump. `engine.init().then(() => engine.start())` is fine.
- **`navigateToRoute` in a timeline action runs again on every seek into its range**, including deep links and Back, so it navigates again. In its end operations it runs whenever a seek or deep link leaves the range, overriding where the user went. In an init action it competes with the deep link. Use it in actions run by user input (a `DOMEventListenerController` or `KeyboardController`), or in an event action on `timeline-complete` to chain chapters (it replaces history there). `eligius/lint` reports a navigation in a timeline or init action as `W331`, also in an event action on `timeline-time`, `timeline-route-change`, `timeline-current-timeline-change` or `timeline-firstframe` (they run on every seek or deep link), in an action that one of these lists requests by a literal `requestAction` name, and in an event action on an event they broadcast with a literal `broadcastEvent` name; a literal `routeName` that no route has is `E330`. Event actions on `timeline-complete` and `timeline-restart` are not reported.
- **`routeChange('init')` comes before the deep link's `routeChange('navigate')`.** A menu that highlights the current route shows the home route for a moment.
- **Iframes share the top-level session history.** An engine in an iframe writes the iframe's URL, but its entries join the browser's history, so the outer page's Back button steps through the iframe's routes.
- **A foreign hash is overwritten at the first route change.** Use `prefix` (for example `'#!/'`) when the page has its own `#/` router.
- **An anchor to the hash the URL already shows fires nothing** in browsers, so it does not rewind. A "restart chapter" button uses `navigateToRoute`.
- **Scroll restoration.** On a reload the browser may restore the scroll offset of the page. With a scroll-driven timeline, set `history.scrollRestoration = 'manual'` if it fights the deep link.

### Route menu

`NavigationController` makes a menu of the routes in the element it is attached to (`selectElement`, `getControllerInstance` with `systemName: 'NavigationController'`, `addControllerToElement`). All its settings are optional operation data of `addControllerToElement`:

| Setting | Default | Meaning |
|---|---|---|
| `play` | `false` | Activating an item plays from its route, whatever the play state is. A hub whose own timeline has ended needs this: without it the chapter is reached but stays stopped. |
| `itemTemplate` | none | The HTML of one menu item, see below. A `template:` placeholder works. |
| `currentClass` | `current-menu-item` | The class of the current route's item. |

The menu has three forms.

**1. The default list.** A `ul > li > a` list in route order, with one anchor per route whose `menu` is not `false`.

**2. Your own markup.** When the selected element contains elements with a `data-route="<route name>"` attribute, the controller renders nothing and uses those:

```html
<ul id="cards">
  <li class="card" data-route="chapter-1"><span>01</span> <b data-route-label></b></li>
  <li class="card" data-route="chapter-2"><span>02</span> <b>My own text</b></li>
</ul>
```

- Only an element with `data-route-label` (inside the item, or the item itself) gets the route's text, which replaces its content. Without one your content is left alone.
- Any element works. An `<a>` gets the route's href. A `<button>` gets nothing and uses the click the browser fires for Enter and Space. Any other element gets `role="link"` and `tabindex="0"`, each only when you did not set that attribute, and Enter and Space activate it.
- Several elements may name the same route; all of them are highlighted. A route with `menu: false` may be named too.
- A link, button or field of your own inside an item keeps its clicks and keys.
- An unknown route name fails the attach with a "did you mean" hint, before anything is changed.
- The elements are read once, on attach. Detach never removes them: it restores their attributes, class and slot content.

**3. `itemTemplate`.** One copy of this HTML per route whose `menu` is not `false`, in route order, appended directly to the selected element (so make that the `<ul>`). It is ignored when the element has `data-route` markup.

```json
{
    "systemName": "addControllerToElement",
    "operationData": {
        "play": true,
        "itemTemplate": "<li class='card'><span data-route-index></span><a data-route-link data-route-label></a></li>",
        "currentClass": "active"
    }
}
```

| Attribute in the template | Meaning |
|---|---|
| `data-route-link` | The element to activate (the first one). Default: the item's root element. It is treated like an element with `data-route` above. |
| `data-route-label` | Gets the route's text. |
| `data-route-index` | Gets the position in the menu, from 1. |

The template must have exactly one root element, otherwise the attach fails. It is trusted HTML, like the `template` of `setElementContent`: only use markup from the configuration or the resource importer. Its scripts do not run, but inline event handlers do. Labels, names and hrefs are only ever set as text and attribute values.

The rest is the same for all three forms. Each anchor has the href `services.getRouteHref(name)`: the `routeHistory` prefix plus the route name (`#/<route name>` by default, `#!/<route name>` with `prefix: '#!/'`), so opening it in a new tab or copying the link gives a deep link. Its text is the route's `label` (or else its name); a route with a `translationKey` gets its text from an internal `LabelController` instead, so it is translated, rendered again after a language change and sanitised. Every item of the current route has `aria-current="page"` and the class `currentClass` on the element to activate (style it with `[aria-current="page"]` or `.current-menu-item`); in a template whose `data-route-link` is not the root, the root gets the class too. No other item has either. The highlight shows the engine's current route when the controller attaches and again after every `timeline-route-change` (the event is only a trigger, so a stale event or one from another engine on a shared eventbus does not move it); it is removed while the current route is undefined or not in the menu. A primary-button click without Ctrl, Cmd, Shift or Alt, Enter or Space prevents the default and calls `services.navigateToRoute(name)` (with `{play: true}` when `play` is set), so it navigates with history `push`, and with `routeHistory` adds a history entry. A click on an anchor with a modifier key or another button is left to the browser (open in a new tab or window). A navigation that throws is reported through the eventbus (`reportError`, source `NavigationController`). The routes are read once, when the controller attaches, and what it rendered is removed on detach. With a `translationKey` route the resource importer must provide `LabelController` (`EligiusResourceImporter` does; with `createImporter`, register it under `controllers`).

### Position sources

| Source | Behaviour |
|---|---|
| `RafPositionSource` | Ticks every 100 ms; a route crossed by playback is announced on the tick that starts its action. `navigate` is exact. |
| `VideoPositionSource` | The duration is only checked at run time: a route past the media duration makes `navigate` reject without changing anything. A `navigate` while the video is inactive sets `currentTime` and resolves after `seeked`. A playing engine that navigates to a video timeline reaches and announces the route before `play()`; when the browser blocks autoplay, `navigate` rejects with `NotAllowedError` and the engine stays stopped at the route. Deep links never autoplay. While playing, `timeupdate` fires about 4 times a second, so a route crossed by playback is announced up to about 250 ms late. |
| `ScrollPositionSource` | `navigate` scrolls the element at once (top = position * (scrollHeight - clientHeight) / duration), also while stopped. Without layout nothing scrolls, but the position stays on the route, also after `start()`, until the user scrolls. Every user scroll across a route is `'playback'`, so it replaces the history entry. An offset within one pixel of a route counts as exactly that route, so CSS `scroll-snap` points at the routes work although browsers round the offset. |
| `KeyboardStepSource` | `navigate` moves the position without a key press, also while stopped. `start()` reports the current position, so the actions there run before the first key press. Every key press is a step from there: actions that start and end inside one step run. Key steps across a route are `'playback'` (replace). |

`specs/009-routing/browser-checklist.md` lists the checks to run by hand in Chrome, Firefox and Safari, against the page `specs/009-routing/browser-check/index.html`.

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
| **seek** forward or backward (playing or paused), and **navigate** to a route on the current timeline | Held from `seekStart` until the seek settles, including asynchronous end operations and the video `'seeked'`. Not held while the command waits for transport commands called earlier: frames continue until `seekStart`. One `'seek'` frame at the target: `jump: true`, `deltaTime: 0`, `positionDelta: 0`. When playing, frames continue from the target. A navigation with `play` does not keep the `'seek'` frame waiting for a slow activation (a video `play()`): it is delivered at the route, and `'start'` follows once the timeline plays. A superseded seek delivers no frame of its own; the seek, stop or switch that replaced it delivers its own. When it was superseded after its source had moved, frames stay held until that command has committed a position, stopped the timeline or settled. | Jumps to the value at the target. |
| **switchTimeline** | Not held while the new timeline's source initialises on first use: the old timeline keeps its frames. Held from the deactivation of the old timeline until `timelineChange`, so no frame shows the old timeline at 0. One `'switch'` frame with the new `timelineUri` at the target, `jump: true`. Then `'start'` once the new timeline activates (a switch starts playback). A `pause()` before the activation leaves only the `'switch'` frame. | Names resolve on the new timeline. |
| **navigate** to a route on another timeline | Like `switchTimeline`: the old timeline keeps playing and keeps its frames while the route's source initialises (a video that loads), and after a natural end they keep showing the duration. Held only from the deactivation of the old timeline until `timelineChange`. One `'switch'` frame at the route, `jump: true`, also while the new source is still activating (a video `play()` that has not resolved). Then `'start'` when the navigation plays; without it the engine rests at the route. | Old timeline until the switch, then names resolve on the new timeline. |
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

`engine.requestFrame()` (or `services.requestFrame()`) asks for one frame with cause `'invalidate'` while nothing plays, for example after setting `canvas.width` on a resize cleared what a paused timeline drew. It does nothing without subscribers or after `destroy()`.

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

To animate plain CSS you need no code: the built-in `CssParameterController` (`target`) makes the selected element a target, and writes every parameter as a CSS variable. `{"target": "race", "parameter": "hare", "from": 0, "to": 232}` sets `--hare` on it in every frame, for a stylesheet with `translate: calc(var(--hare) * 1px)`. Any parameter name is accepted, an array is written with spaces between its numbers, and removing the controller gives the element back the inline values it had.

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

For a scene drawn on a canvas you do not need a controller of your own: the built-in `CanvasController` registers its renderer as a target and redraws after every write (see "Canvas rendering").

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

The write requests a frame, so frame handlers draw the new value also while the timeline is paused or a scroll or keyboard timeline rests; an `onlyOnChange` handler gets that frame too. When an `animateParameter` binding drives the same parameter, the written value holds until the position next moves (or a new binding of that parameter starts), whether the engine is paused or plays at rest; from then on the binding writes again. When the action of the binding has already ended, the written value stays: an action that starts where a ramp ends can set a fixed value with `setParameter`.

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
- When a `setParameter` wrote the parameter after the run ended, the binding writes nothing: the set value is newer. That is the `setParameter` of an action that starts where the ramp ends, of an earlier action that a seek goes back to, or in the ramp's own end operations. A `setParameter` during the ramp does not count: once the position moves past the end, the ramp's final value is written.
- After `switchTimeline`, it writes nothing: the frame belongs to the other timeline. A binding belongs to the timeline of its action, so it is also released without writing when a frame of another timeline arrives while its action is still ending.
- A binding made late by a run that was already superseded (its start operations were still awaiting something when the action ended and started again) belongs to that old run, and is released in the next frame without overwriting the current run's value.
- When the action started again, the new run's start operations bind again, and the frame shows the new run's value. A loop wrap therefore shows the values near the start of the ramp, never a flash of `to`.

So bindings never pile up, whatever the loops, seeks and switches. When several active bindings drive the same parameter of the same target, the one made last writes. A binding whose target is not registered yet waits for it, with one `console.warn` per target name, and writes as soon as the target registers. A released binding does not wait: when its target was unregistered before the release frame (a controller removed in end operations), it is dropped without writing or warning. A binding for a parameter the target does not list, or whose `setParameter` throws, is removed with one `console.error`. Destroying the engine drops every target and binding without writing anything more.

### Start latency

A binding starts when its action's start operations run, and those run when the engine dispatches the action: on the first position update at or after the start of its range. Display frames run between position updates, so up to one dispatch interval (100 ms for `RafPositionSource` by default, a `timeupdate` interval for video) of the ramp's beginning can pass before the binding exists. The binding then evaluates at the current position: the skipped part is not replayed from `from`. Ramps that must show their first frames exactly should start on a dispatch boundary, or begin with a `setParameter` in an earlier action.

## GSAP animations

The `tween` operation animates elements with [GSAP](https://gsap.com) and lets the **timeline position** drive the animation. Pausing, seeking in either direction, looping, scrolling and video playback therefore always show the right picture. What JSON cannot say, such as a sequence of steps, is written in host code and registered as a [choreography](#choreographies-gsap-timelines-in-host-code). (`animate` and `animateWithClass` run on the wall clock instead, see [When to use `animate` instead](#when-to-use-animate-instead).)

### Installing GSAP

```bash
npm install gsap
```

GSAP is an optional peer dependency (`^3.15.1`). Eligius never bundles it and imports it with `import('gsap')` on first use, so a presentation without tweens and choreographies does not need it. (The [Flip recipe](#animated-jumps-with-flip) is handed GSAP's Flip plugin by your code, so it needs `gsap` too.) With a bundler there is nothing else to do. A page that loads the ES modules without a bundler needs an import map entry:

```html
<script type="importmap">
  {"imports": {"gsap": "/node_modules/gsap/index.js"}}
</script>
```

A build without GSAP installed works with Vite 8, webpack 5 (which gives the warning "Can't resolve 'gsap'") and esbuild. A project that pins GSAP below 3.15.1 has to raise that pin before npm installs this version of Eligius, also when it uses none of the GSAP operations.

**What a start costs.** Building an animation is work at the moment its action starts. Measured in headless Chrome and Firefox on a desktop computer: a `tween` on 100 elements took about 10 ms and a choreography with two staggered steps on 50 elements 8 to 12 ms on average; 300 elements took 30 to 54 ms and 45 to 129 ms, which is several display frames. GSAP itself is a large part of that. Animate a container, or spread the elements over actions that start at different times, when a start must stay smooth.

**Licence.** This is a reading of the licence text, not legal advice.

- GSAP is not part of Eligius and is not open source. The application installs it under Webflow's ["Standard no charge" licence](https://gsap.com/standard-license), which allows commercial use including all plugins.
- That licence prohibits use, without written consent, in tools that let users build visual animations without code. A visual editor built on Eligius metadata that authors GSAP animations needs its own licence check.

### Loading it before the first picture

The first `tween` starts the import and appears once that is done. Run `loadGsap` in an init action so that GSAP is there before anything is shown, also on a deep link:

```json
"initActions": [
  {
    "id": "init-gsap",
    "name": "LoadGsap",
    "startOperations": [{"id": "i1", "systemName": "loadGsap", "operationData": {}}],
    "endOperations": []
  }
]
```

`loadGsap` never fails `engine.init()`. When GSAP cannot be loaded, the error is reported and the presentation plays without its tweens. A failed load is not remembered: every later run of a `tween` tries again and reports again, also on every loop of a looping timeline.

### The `tween` operation

`tween` works in the **start operations of a timeline action**, on the elements selected before it. `from`, `to` or both hold GSAP vars as plain data:

| Given | GSAP call | Animates |
|---|---|---|
| `from` | `from` | from these values to the style the element has; the timing settings go in `from` |
| `to` | `to` | from the style the element has to these values |
| both | `fromTo` | between the two; the timing settings go in `to` |

**The clock of a tween is the number of seconds since the start of its action**, clamped to the length of the action. `delay`, `duration`, `repeat`, `yoyo` and `stagger` count in those seconds. Without a `duration` the tween's duration is the length of the action. A `delay`, `repeat` or `stagger` comes on top of that, so such a tween is cut off at the end of the action: give it a shorter `duration`. An action without an end needs a `duration`. A list of `keyframes` of which at least one has its own `duration` is not stretched to the action: it lasts as long as its keyframes together, and one without a `duration` lasts 0.5 seconds.

**A tween exists only while its action is active.** Before the action and after it the element has its authored style. When the action ends, the tween is reverted before the end operations run; nothing keeps its end state, because a seek past the action never runs it. So an entrance needs an element that the action creates, or one that the stylesheet hides. A `from` on an element that is visible before the action makes it blink.

An entrance on an element the action creates:

```json
{
  "id": "ta-title",
  "name": "ShowTitle",
  "duration": {"start": 2, "end": 10},
  "startOperations": [
    {"id": "s1", "systemName": "selectElement", "operationData": {"selector": "#stage"}},
    {"id": "s2", "systemName": "setElementContent", "operationData": {"template": "<h1 id='title'>Hello</h1>", "insertionType": "append"}},
    {"id": "s3", "systemName": "selectElement", "operationData": {"selector": "#title"}},
    {"id": "s4", "systemName": "tween", "operationData": {
      "from": {"autoAlpha": 0, "y": 40, "duration": 0.6, "ease": "power2.out"}}}
  ],
  "endOperations": [
    {"id": "e1", "systemName": "selectElement", "operationData": {"selector": "#title"}},
    {"id": "e2", "systemName": "removeElement", "operationData": {}}
  ]
}
```

An entrance and an exit on an element of the layout that the stylesheet hides (`#badge {opacity: 0; visibility: hidden}`). Without a `duration` the keyframes fill the action:

```json
{
  "id": "ta-badge",
  "name": "Badge",
  "duration": {"start": 12, "end": 20},
  "startOperations": [
    {"id": "b1", "systemName": "selectElement", "operationData": {"selector": "#badge"}},
    {"id": "b2", "systemName": "tween", "operationData": {
      "to": {"ease": "none", "keyframes": {
        "0%": {"autoAlpha": 0, "scale": 0.8},
        "10%": {"autoAlpha": 1, "scale": 1},
        "90%": {"autoAlpha": 1, "scale": 1},
        "100%": {"autoAlpha": 0, "scale": 0.8}}}}}
  ],
  "endOperations": []
}
```

### What is on screen when

| Situation | On screen |
|---|---|
| Before the action | The authored style. |
| The action starts, also through a seek or a deep link into it | The state for the current position, in the same task. A start during playback is up to one position update late (100 ms for `RafPositionSource`); the skipped part is not replayed. |
| Playing, pause, resume, seek within the action | The state at the position, forwards and backwards. |
| A seek or a jump past the whole action | No trace. |
| The action ends | The authored style. The end operations see the element like that. |
| Loop wrap | An action that ends and starts again shows its state at the new position. |
| Natural end of the timeline | An action that ends at or before the duration is reverted; a later or open-ended one keeps showing its last state. |
| Stop, switch to another timeline | The authored style, then the new timeline. |
| A navigation waits for a slow source or a video `play()` | The tweens keep following the timeline that is on screen. |
| A seek or switch is moving the position ([frames are held](#semantics-per-transition-and-source)) | Running tweens keep their last picture; a tween that starts meanwhile is right from the start. |
| GSAP is still loading | The authored style; the tween appears when GSAP is there and the action is still active. |
| GSAP is missing | The authored style; the error is reported (source `'tween'` or `'loadGsap'`). |

### Tween vars

The vars are an allowlist, so a configuration cannot call code or write HTML:

| Keys | Result |
|---|---|
| Timing: `duration`, `delay`, `ease`, `repeat`, `repeatDelay`, `yoyo`, `easeReverse`, `yoyoEase`, `stagger`, `keyframes`, `easeEach` | allowed |
| GSAP's names: `x`, `y`, `z`, `xPercent`, `yPercent`, `scale`, `scaleX`, `scaleY`, `rotation`, `rotationX`, `rotationY`, `rotationZ`, `rotate`, `rotateX`, `rotateY`, `rotateZ`, `skew`, `skewX`, `skewY`, `translateX`, `translateY`, `translateZ`, `transformOrigin`, `svgOrigin`, `smoothOrigin`, `transformPerspective`, `force3D`, `autoAlpha`, `alpha` | allowed |
| CSS properties (camel case) and CSS variables (`--*`) | allowed |
| `attr`, an object of attribute names | allowed, except `on*`, `style`, `src`, `srcdoc`, `href`, `xlink:href`, `srcset`, `poster`, `data`, `action` and `formaction` |
| `__proto__`, `constructor`, `prototype`, `on*`, `cssText`, values that are not JSON | throws |
| `paused`, `lazy`, `overwrite`, `immediateRender`, `runBackwards`, `startAt`, `inherit`, `id`, `data`, `callbackScope`, `repeatRefresh`, `reversed`, `scrollTrigger`, `modifiers`, `endArray` | throws |
| `random(...)` strings, `stagger.from: 'random'`, negative times | throws |
| A timing key other than `ease` inside a percentage keyframe, or other than `ease` and `easeEach` next to one | throws |
| `keyframes` that are not a list or an object, `attr` that is not an object, a property in object `keyframes` whose value is not a list | throws |
| Any other member of the element (`remove`, `click`, `innerHTML`, `value`, ...) | throws |
| Anything else | skipped, with one warning and a suggestion |
| An unknown ease | throws once GSAP is loaded, else it is reported |

Plugin keys (`motionPath`, `drawSVG`, `morphSVG`, `text`, ...) are not available. Relative values such as `"+=100"` are fine, because every run starts from the reverted element. Property chains are resolved, also inside nested vars.

### One writer per property

Only one tween at a time writes a property of an element. All transform settings (`x`, `scale`, `rotation`, `transform`, ...) count as one property, `autoAlpha` is both `opacity` and `visibility`, and a shorthand is all of its longhands, so `margin` and `marginLeft` are the same property. A logical property such as `marginInlineStart` counts as all sides. When two active actions tween the same property of an element, the action with the **earlier start** (then the action name) is shown, the other waits until that one ends, and the conflict is reported to the eventbus, once for every run. Of two `tween` operations in one action on the same property, only the first is ever shown: use one tween with `keyframes`.

Eligius does not detect other writers. Do not run `setStyle`, `animate` or a CSS transition on a property while a tween writes it.

### Choreographies: GSAP timelines in host code

A *choreography* is a class with a `build` method that returns a GSAP tween or timeline. Register it by name, and run it from the configuration with `runChoreography`:

```typescript
import {
  EligiusResourceImporter,
  EngineFactory,
  type IChoreography,
  type IChoreographyContext,
} from 'eligius';
import type {gsap} from 'gsap';

// An alias, because the parameter `gsap` of build hides the import (TypeScript error TS7022)
type TGsap = typeof gsap;

class ChartIntro implements IChoreography<TGsap> {
  build({gsap, element, options}: IChoreographyContext<TGsap>) {
    return gsap
      .timeline()
      .from('.bar', {scaleY: 0, transformOrigin: 'bottom', stagger: 0.1, duration: 0.8})
      .to(element, {backgroundColor: String(options.color), duration: 0.4});
  }
}

const importer = new EligiusResourceImporter({choreographies: {ChartIntro}});
const {engine} = new EngineFactory(importer, window).createEngine(configuration);
```

```json
"startOperations": [
  {"id": "c1", "systemName": "selectElement", "operationData": {"selector": "#chart"}},
  {"id": "c2", "systemName": "runChoreography", "operationData": {
    "choreography": "ChartIntro", "options": {"color": "#224466"}}}
]
```

`runChoreography` works like `tween`: only in the start operations of a timeline action, the time of the animation is the number of seconds since the action started, and everything is given back when the action ends. The table under [What is on screen when](#what-is-on-screen-when) applies, and `loadGsap` has the same use. An animation shorter than the action rests at its end, a longer one is cut off.

`build` receives:

| Property | Value |
|---|---|
| `gsap` | the GSAP instance that Eligius imported |
| `element` | the first selected element; selector text in `build` only matches elements inside it |
| `elements` | all selected elements |
| `options` | a frozen copy of `options`, with property chains resolved; keys that could change a prototype are refused |
| `duration` | the length of the action in seconds, `undefined` when the action has no end |
| `reducedMotion` | whether the visitor asked for [reduced motion](#reduced-motion) when the animation is built |

**The rules for `build`.** It is your code, so Eligius cannot check most of these for you:

- **No side effects.** A new instance is constructed, without arguments, for every animation that is built, so `build` can run many times. Do not add elements, listeners or timers in it.
- **Only the selected elements and what is inside them.** Inline styles and attributes are recorded for the selected elements and all their descendants. Other elements, and elements that `build` creates, only get GSAP's own revert, which is not exact. The recording is done each time the action starts and takes longer the more elements there are inside, so select the smallest element that contains everything you animate, not one with thousands of descendants.
- **Return everything you create.** Each tween and timeline must be part of the returned animation. Any other one would run on GSAP's own clock, also while the engine is paused, so it is an error. `gsap.set` without a delay is fine: it is done at once.
- **Callbacks never fire.** `onComplete`, `onUpdate`, `.call()` and the others are not run. `clearProps`, `repeatRefresh` and `.addPause()` have no effect either, because the position can move back. Callbacks of animations made inside `gsap.matchMedia()` are not taken out, so avoid them there.
- **No two tweens overlapping in time on the same property of the same element.** Sequential and staggered steps are exact, also with `repeat` and `yoyo`. Overlapping ones depend on the way the position got there. That is GSAP's own behaviour. In this timeline the second tween starts while the first still runs:

  ```typescript
  gsap
    .timeline({defaults: {ease: 'none'}})
    .to(element, {opacity: 1, duration: 2}, 0)
    .to(element, {opacity: 0.5, duration: 0.5}, 0.5);
  ```

  Starting at opacity 0, the element has opacity 0.75 at 1.5 seconds after playing there, and 0.5 after a seek straight to 1.5 seconds.

**Values measured in `build`** (`offsetWidth`, `width: 'auto'`, a computed colour) are read when the animation is built: when the action starts, and again after a `language-change`. In the frame after that event, when the labels have their new text, every choreography and `tween` that is shown is reverted and built again for the current position. After a resize they stay as they were until the action starts again. The same goes for an element whose size a [Flip](#animated-jumps-with-flip) is animating at that moment: it is measured at an intermediate size. Prefer values that follow the layout by themselves, such as `scaleX` or percentages.

**Plugins** are registered on the instance that `build` receives, so there is only one copy of GSAP:

```typescript
import {MotionPathPlugin} from 'gsap/MotionPathPlugin';

build({gsap, element}: IChoreographyContext<TGsap>) {
  gsap.registerPlugin(MotionPathPlugin);
  return gsap.timeline().to('.dot', {motionPath: '.track', duration: 2});
}
```

**One writer.** A choreography counts as writing every property of all selected elements and of everything inside them. When it meets a `tween` or another choreography of an active action there, the [rule for one writer](#one-writer-per-property) applies: the action with the earlier start is shown, and the conflict is reported.

**Errors.** A name that is not registered, a class without `build` and bad `options` throw at once. What `build` throws, or an error in what it returns, is thrown by the operation when GSAP is loaded. When the choreography is built later (GSAP was still loading, or it waited for a conflicting animation) it goes to the eventbus's `reportError` with source `'runChoreography'`. In both cases the elements are given back first.

`eligius/lint` checks the names when it gets `customChoreographies` (see [Linting configurations](#linting-configurations-eligiuslint)).

### When to use `animate` instead

`animate` and `animateWithClass` play on the wall clock once started: they do not stop on pause and do not follow a seek. Use them for effects that belong to a moment in real time, such as the reaction to a click. Use `tween` for motion that must follow the timeline.

### Limits

- A `to` tween with a `delay` already writes its start values inline during the delay. The picture is the same, but `translate`, `rotate` and `scale` from a stylesheet are overridden while the action is active.
- A `from` or `to` tween reads the style of the element when it is built. When that style depends on an element that another tween is animating (a child that inherits a tweened `color`, a size in `em` under a tweened `fontSize`), the picture depends on when the tween was built, so playing and seeking can differ. Give both `from` and `to`, in units that do not depend on the other element.
- Code in end operations cannot animate out of the tweened state, which is reverted by then. Put the exit in the tween (keyframes) or in an action of its own.
- **Iframes.** Eligius looks up selectors in the document that loaded it. Giving `EngineFactory` the window of an iframe only changes which frames and input events the engine uses, so elements inside the iframe need a host operation that selects them.

## Animated jumps with Flip

A menu click, a deep link, Back or Forward rebuilds the screen at once. With GSAP's [Flip plugin](https://gsap.com/docs/v3/Plugins/Flip/) the elements move and resize from where they were to where they are after the jump.

This is a **recipe**, not part of the Eligius API: a source file to copy into your project and change as you like. It is published as `node_modules/eligius/src/recipes/gsap/flip-jumps.ts`. It imports nothing, you pass in Flip.

```typescript
import {gsap} from 'gsap';
import {Flip} from 'gsap/Flip';
import {EligiusResourceImporter, EngineFactory} from 'eligius';
import {createFlipJumps} from './flip-jumps';

gsap.registerPlugin(Flip);
const flip = createFlipJumps({
  Flip,
  vars: {duration: 0.5, ease: 'power2.inOut', absolute: true},
});

const importer = new EligiusResourceImporter({operations: flip.operations});
const {engine, eventbus} = new EngineFactory(importer, window, {
  routeHistory: true,
}).createEngine(configuration);

const disconnect = flip.connect(engine);
// only when tweens or choreographies measure flipped elements, see Limits
eventbus.on('language-change', () => flip.finish());
await engine.init();
```

`createFlipJumps` options:

| Option | Default | Meaning |
|---|---|---|
| `Flip` | required | the registered Flip plugin |
| `selector` | `'[data-flip-id]'` | the elements to morph, inside the engine root |
| `kinds` | `['navigate', 'switch']` | the kinds of [jump](#jump-events) to morph; add `'seek'` to morph every `engine.seek()` too |
| `vars` | Flip's defaults | vars for `Flip.from`, such as `duration`, `ease`, `absolute`, `scale`, `nested`, `onEnter`, `onLeave` |

The function `connect` returns finishes a running flip and removes every listener. It also runs when the engine is destroyed. `flip.finish()` only finishes the flips that run at that moment, also those of [`playFlip`](#morphing-a-change-within-an-action).

**`data-flip-id`.** Give each element to morph a `data-flip-id`. An element before the jump is paired with the element that has the same id after it, also when that is another element: one action removed it and another created a new one, on the same or another timeline. An element without a partner appears or disappears without an animation.

**Deep links.** What a deep link does at page load depends on when you call `connect`. Connected before `engine.init()`, the layout morphs from the initial one to the route. To let it snap, connect after the first navigation has settled.

**Limits**

- Only jumps are morphed: never playback, a loop wrap, `stop()`, scrolling or keyboard steps.
- A flip runs on the wall clock, not on the timeline position. It goes on while the engine is paused. A `seek()` or `stop()` during a flip does not end it: the elements first reach the places the flip was going to, and then snap to the new layout. Call `flip.finish()` before the `seek()` or `stop()` to avoid that.
- **Flip a wrapper and tween a child.** A flip and a `tween` or choreography on the same element both write its transform, and the result is undefined.
- **Values measured during a flip.** Without `scale`, Flip animates the `width` and `height` of the wrapper. A `tween` or choreography that is built meanwhile measures its child (`offsetWidth`, `width: 'auto'`) at the size of that moment and keeps that value after the flip. It happens when its action starts during a flip, because the engine plays on, and after a `language-change`, when everything shown is built again. For the language, call `flip.finish()` on that event, as above. For playback, set `scale: true` in `vars`, with which `offsetWidth` is the final one all the time, or animate to percentages.
- **Chained chapters.** At the natural end of a timeline, actions that end at or before its duration have ended before `timeline-complete`, so also before the picture of a navigation that this event starts. To morph from the last layout into the next chapter, leave out the `end` of the action that shows it: the navigation then ends it after the picture was taken.
- There are no exit animations: an element that is gone after the jump just disappears. Pass `onLeave` in `vars` for one.
- **Asynchronous operations.** The picture is taken before the end operations, and the flip starts when the start operations at the target have begun. A slow end operation can show a half-changed layout before the flip, and elements that an asynchronous start operation adds later appear without a morph.
- **A video that must start.** The flip does not wait for the video to play. While the target video loads, the old layout stays; a video that is slow to seek delays the flip.
- **Flex and grid layouts**, and any layout in which elements push each other away, need `absolute: true` or `scale: true` in `vars`. Without it elements can start hundreds of pixels from where they were.
- `props` in `vars` has no effect, because the picture only holds places and sizes.
- Flip measures places on the page: something above the elements that changes its height during a jump shifts the flip.
- While a flip runs, it owns the transform of its elements, their `width` and `height` unless `scale` is set, and `opacity` with `fade`, `onEnter` or `onLeave`: what other code writes to those is lost. Afterwards the elements have the inline styles they would have without the flip.

### Morphing a change within an action

`flip.operations` holds two operations for a layout change that the configuration makes without a jump. Register them as above and put them around the operations that change the layout, in one list:

```json
[
  {"id": "o1", "systemName": "selectElement", "operationData": {"selector": "#cards"}},
  {"id": "o2", "systemName": "captureFlipState", "operationData": {}},
  {"id": "o3", "systemName": "toggleClass", "operationData": {"className": "grid"}},
  {"id": "o4", "systemName": "playFlip", "operationData": {"duration": 0.5}}
]
```

| Operation | Operation data |
|---|---|
| `captureFlipState` | `selector` (default `[data-flip-id]`), looked up inside `selectedElement` |
| `playFlip` | `duration` (seconds) and `ease`, on top of the recipe's `vars` |

- **Every operation between the two must be synchronous.** Otherwise the browser shows the changed layout before the flip jumps back to the picture.
- In the start operations of a timeline action the list also runs when a jump enters the action. During a jump of a connected engine the pair does nothing, so the change snaps or is part of the flip of that jump. This needs `flip.connect(engine)`.
- The list does not wait for the flip. A flip that `playFlip` started is finished when the engine is destroyed, not by disconnecting.
- They are not built-in operations: declare `captureFlipState` and `playFlip` as `customOperations` for the fluent API and the [linter](#linting-configurations-eligiuslint).

GSAP's [licence](#installing-gsap) applies to Flip as well.

## Canvas rendering

The built-in `CanvasController` draws a host *renderer* on a canvas inside the selected element: raw WebGL or WebGL2, canvas 2D, or a library such as three.js or PixiJS that creates its own context. The renderer is a class in your code, registered under `renderers` with the resource importer; the configuration (or the Eligian DSL) only names it. The controller owns everything around the drawing: the canvas and its layout, the device pixel ratio, resizes, skipping frames while the canvas is off screen, context loss and restore, the frame clock, redraws after parameter writes (also while paused) and the teardown. Eligius has no WebGL, canvas or 3D library dependency.

### The renderer contract

A renderer implements `IRenderer` (exported as a type from `eligius` and `eligius/runtime`):

| Member | Meaning |
|---|---|
| `setup(context)` | Prepares the renderer: compile shaders, upload buffers, load textures. Required. May return a promise. The controller's `attach` awaits it, so the init action that attaches it, and `engine.init()`, wait until it settled. There is no timeout: a load that never settles holds `engine.init()`. A rejection rejects the attach. |
| `render(frame)` | Draws one frame. Required. Synchronous. The frame object is the engine's reused `IFrameInfo` (see "The frame object"): read it, never keep it. |
| `dispose()` | Releases everything. Required. Called exactly once for every `setup` call, after that `setup` settled (also when the controller was detached while `setup` was still running). |
| `contextType` | The context the controller creates: `'webgl2'` (the default), `'webgl'`, `'2d'`, or `'none'`. Read once, right after construction. |
| `contextAttributes` | Passed to `canvas.getContext` (`WebGLContextAttributes` or `CanvasRenderingContext2DSettings`). Not used for `'none'`. |
| `continuous` | `true`: render every delivered frame. Default: render only frames in which something changed (see "When the renderer draws"). |
| `parameterNames` | The parameter names `setParameter` accepts; any other name is an error with a "did you mean" hint. |
| `setParameter(name, value)` | Receives parameter writes through the controller's `target` (see "Declarative frame parameters"). |
| `resize(size)` | Called after the canvas size changed, in the frame that renders the new size, right before `render`. |
| `project(anchor, out)` | Projects an anchor for pinned labels (see "Labels pinned to 3D points"). |
| `contextLost()` / `contextRestored(context)` | Context loss hooks (see "Resize, pixel ratio, off screen and context loss"). |

- The controller constructs the renderer with `new Renderer(eventbus)`, one instance per attachment.
- `setup`, `render` and `dispose` must be **class methods**, not arrow-function fields: registration checks the class prototype, so an arrow field is reported as a missing method. Inherited methods count.
- `setup` receives an `IRendererContext`: `canvas`, `context` (`null` for `'none'`), `contextType`, `size` (an `ICanvasSize`, updated in place on every resize: `width` and `height` in device pixels, `cssWidth` and `cssHeight` in CSS pixels, `pixelRatio`), `options` (the configured `rendererOptions`, with `template:` and `json:` placeholders resolved and **not** sanitised), `services`, `eventbus`, and `signal`, an `AbortSignal` that is aborted when the controller detaches (pass it to `fetch`).
- **`contextType: 'none'`** is for libraries that create their own context. The renderer passes `context.canvas` to the library (three.js: `new WebGLRenderer({canvas})`). The library handles its own context loss and restore, so the controller never disposes such a renderer on a restore, and it does not lose the library's context on detach either: release it in `dispose` (three.js: `renderer.dispose()`, and `renderer.forceContextLoss()` to give the context back at once). Because the controller sets the backing store size, let the library draw at a pixel ratio of 1 in device pixels: `renderer.setPixelRatio(1)` in `setup` and `renderer.setSize(size.width, size.height, false)` in `resize` (the `false` leaves the canvas CSS alone).

### Registering renderers

Both importers take a `renderers` map:

```ts
const importer = new EligiusResourceImporter({renderers: {Pulse: PulseRenderer}});
// or, for a smaller bundle
const importer = createImporter({
  controllers: {CanvasController},
  renderers: {Pulse: PulseRenderer},
  // ...
});
```

Renderer names share one namespace with operations, controllers, functions, templates and JSON: a name may be registered once. `EligiusResourceImporter` rejects a renderer under a built-in name even with `override: true` (`override` does not apply to renderers), because the engine would otherwise construct a renderer where it expects that built-in. `getRendererNames()` lists the registered renderers; the configuration resolver uses it to reject a renderer named as an operation `systemName` ("'Pulse' is a renderer, not an operation: name it in the renderer property of a CanvasController."). Hosts that build their own `IResourceImporter` may implement the optional `getRendererNames?()` too.

### `CanvasController` properties

In this order, which is also the positional order of the Eligian DSL:

| Property | Type | Default | Meaning |
|---|---|---|---|
| `renderer` | string, required | | The name of a class registered under `renderers` |
| `target` | string | none | Registers the renderer as a parameter target under this name, for `setParameter`, `animateParameter` and `PinnedLabelController`. Unique per engine |
| `rendererOptions` | object | `{}` | Passed to `setup` as `context.options`. `template:` and `json:` placeholders in it are resolved |
| `maxPixelRatio` | positive number | 2 | The highest device pixel ratio the backing store uses |
| `renderWhenHidden` | boolean | false | Keep rendering while the canvas is off screen |

Like every built-in controller, `addControllerToElement` removes these keys from the operation data after the attach succeeded, so a second controller later in the same list does not inherit them.

### Layout

The controller prepends a `<canvas class="eligius-canvas">` to the selected element, positioned `absolute` at `left: 0; top: 0` with `width: 100%; height: 100%`, so it fills the element's padding box and positioned siblings (pinned labels) paint above it. When the element's computed `position` is `static`, it gets an inline `position: relative` while the controller is attached. The canvas takes its size from the element, never the other way round, so **the element needs its size from CSS** (a width and a height, or a flex or grid layout that gives it one). A canvas without CSS size draws nothing. Detaching removes the canvas and restores the element's inline position.

### When the renderer draws

The renderer runs in the `'render'` phase of the engine's frames, after the `'update'` phase in which `animateParameter` writes its values. A renderer without `continuous: true` draws only when something changed:

- the position moved (`positionDelta` not 0);
- a frame with any cause other than `'frame'` arrived (`start`, `pause`, `seek`, `switch`, `stop`, `loop`, `complete`, `gap`, `subscribe`, `invalidate`);
- a parameter was written through the `target`;
- `setup` or a context restore finished, the canvas was resized or came back on screen.

A paused engine therefore redraws after a `setParameter` (the write requests a frame), and a still one costs nothing. A renderer that animates on its own (particles, a shader with a time uniform) sets `continuous: true` and draws every delivered frame; frames are only delivered while the timeline plays or something requests one.

### Target, parameters and projection

With a `target`, the controller registers an `IProjectionTarget` under that name once `setup` resolved, and unregisters it on detach:

- `setParameter(name, value)` forwards to the renderer's `setParameter` and marks the next frame for drawing. The accepted names are the renderer's `parameterNames`, or any name when it declares none. A renderer without `setParameter` has no parameters, so every write fails with "has no parameters".
- `project(anchor, out)` passes the anchor unchanged to the renderer's `project`, and marks a point outside the canvas' CSS box as not visible. It returns `false` when the renderer has no `project` or does not know the anchor, and reports `visible: false` while the renderer is not ready or the context is lost.
- `projectionVersion` is incremented after every render, resize, visibility change, context loss and restore; pinned labels project again whenever it changes.
- `element` is the selected element; pinned labels must be inside it.

### Resize, pixel ratio, off screen and context loss

- **Size and pixel ratio.** The backing store is `max(1, round(cssSize * pixelRatio))` with `pixelRatio = min(devicePixelRatio || 1, maxPixelRatio)`. Layout (`clientWidth`, `clientHeight`) is read only at attach, from a `ResizeObserver` on the canvas (from `timeline-resize` where the browser has none) and when the device pixel ratio changes (a `(resolution: Ndppx)` media query), never while drawing. A size change requests a frame; that frame assigns the new `canvas.width`/`height` (only when they changed, since assigning clears the canvas), updates the size object in place and calls `resize(size)` right before `render`, so the canvas is never shown cleared. A resize during `setup`, during a restore or while the context is lost is applied at once, and `resize` is called once when the renderer is ready again.
- **Off screen.** Unless `renderWhenHidden` is true, an `IntersectionObserver` watches the canvas and nothing is drawn while it is off screen. When it scrolls back into view, a frame is requested and drawn, also while the engine is paused.
- **Context loss**, per context type:

| `contextType` | Events | On loss | On restore, renderer with `contextRestored` | On restore, renderer without it | On detach |
|---|---|---|---|---|---|
| `'webgl'`, `'webgl2'` | `webglcontextlost`, `webglcontextrestored` | `preventDefault()` (without it the browser never restores a WebGL context), then `contextLost()` | `contextRestored(context)` is awaited | `dispose()`, then `setup(context)` again: every GL resource is gone | `WEBGL_lose_context.loseContext()` |
| `'2d'` | `contextlost`, `contextrestored` | not canceled (canceling stops the browser from restoring a 2D context), then `contextLost()` | `contextRestored(context)` is awaited | `dispose()`, then `setup(context)` again | nothing |
| `'none'` | `webglcontextlost`, `webglcontextrestored`, fired by the library's context | `preventDefault()`, then `contextLost()` | `contextRestored(context)` is awaited | nothing: the library restores itself | nothing: release the context in `dispose` |

On any loss the controller stops drawing and requests a frame, so pinned labels hide also while paused. The restore receives the same context object `setup` received. Parameter writes through the target while the restore runs are recorded; afterwards the renderer gets `resize` when the size changed meanwhile, the latest value of every written parameter through `setParameter`, and drawing resumes. An error in `contextLost` or in the restore is reported like a render error; after a failed restore nothing is drawn until the next successful restore, and detach still disposes the renderer.

### Render errors

A `render` that throws is caught and reported, wrapped in "CanvasController: renderer '<name>' threw in render" with the original as `cause`, through the eventbus's `reportError` (source `'CanvasController'`) or `console.error`. Rendering is then suspended: plain `'frame'` frames are skipped until a frame with another cause (a seek, a pause, an invalidate while paused), a resize, a parameter write through the target, the canvas coming back on screen or a context restore tries `render` again, also while the engine plays. Further errors are not reported until a `render` succeeds, so a renderer that keeps failing under an animated parameter reports once. The frame handler itself never throws, so the frame clock never drops it. A `resize` that throws is reported the same way, once until a `resize` succeeds.

### Attach canvases in init actions

Attach every `CanvasController` in an **init action**, not in a timeline action:

- `engine.init()` waits for the renderer's `setup`, so shader compilation and texture uploads happen before the timeline starts and never inside a timeline tick or a frame.
- Browsers keep only about 16 live WebGL contexts per page and lose the oldest one beyond that. A canvas attached by a timeline action is created and destroyed on every pass through that action, and an action that repeats (a loop, a seek back) creates contexts faster than the page releases them.

Destroying the engine detaches the controller: it disposes the renderer, loses its WebGL context and removes the canvas. Destroying the engine while a `setup` is still running makes `engine.init()` reject with "CanvasController: detached before renderer setup finished", and the renderer is disposed once its `setup` settled.

### Example: a canvas 2D renderer

```ts
import {
  EligiusResourceImporter,
  EngineFactory,
  type ICanvasSize,
  type IFrameInfo,
  type IProjectedPoint,
  type IRenderer,
  type IRendererContext,
  type TParameterValue,
  type TProjectionAnchor,
} from 'eligius';

class PulseRenderer implements IRenderer<CanvasRenderingContext2D> {
  readonly contextType = '2d';
  readonly parameterNames = ['radius'];
  private context!: CanvasRenderingContext2D;
  private size!: Readonly<ICanvasSize>;
  private radius = 40;
  private pulse = 1;

  setup({context, size}: IRendererContext<CanvasRenderingContext2D>): void {
    this.context = context;
    this.size = size; // live: updated in place on every resize
  }

  setParameter(_name: string, value: TParameterValue): void {
    this.radius = value as number; // store it, draw it in render
  }

  render(frame: IFrameInfo): void {
    const {context, size} = this;
    // Assigning canvas.width resets the transform, so set it every frame and draw in CSS pixels
    context.setTransform(size.pixelRatio, 0, 0, size.pixelRatio, 0, 0);
    context.clearRect(0, 0, size.cssWidth, size.cssHeight);
    this.pulse = 1 + 0.1 * Math.sin(frame.position * Math.PI * 2);
    context.beginPath();
    context.arc(size.cssWidth / 2, size.cssHeight / 2, this.radius * this.pulse, 0, Math.PI * 2);
    context.fillStyle = '#e4572e';
    context.fill();
  }

  project(anchor: TProjectionAnchor, out: IProjectedPoint): boolean {
    if (anchor !== 'rim') {
      return false; // an anchor this renderer does not know
    }
    out.x = this.size.cssWidth / 2;
    out.y = this.size.cssHeight / 2 - this.radius * this.pulse;
    out.visible = true;
    return true;
  }

  dispose(): void {}
}

const importer = new EligiusResourceImporter({renderers: {Pulse: PulseRenderer}});
const {engine} = new EngineFactory(importer, window).createEngine(configuration);
await engine.init(); // waits for PulseRenderer.setup
```

The configuration attaches it in an init action and grows the circle over a timeline action:

```json
{
  "initActions": [{
    "id": "i1", "name": "SetupPulse",
    "startOperations": [
      {"id": "o1", "systemName": "selectElement", "operationData": {"selector": "#pulse"}},
      {"id": "o2", "systemName": "getControllerInstance", "operationData": {"systemName": "CanvasController"}},
      {"id": "o3", "systemName": "addControllerToElement", "operationData": {"renderer": "Pulse", "target": "pulse", "maxPixelRatio": 2}}
    ]
  }],
  "timelines": [{
    "uri": "main", "type": "animation", "duration": 10, "loop": false, "selector": "#stage",
    "timelineActions": [{
      "id": "t1", "name": "Grow", "duration": {"start": 1, "end": 4}, "endOperations": [],
      "startOperations": [
        {"id": "a1", "systemName": "animateParameter", "operationData": {
          "target": "pulse", "parameter": "radius", "from": 40, "to": 120, "easing": "easeOutCubic"}}
      ]
    }]
  }]
}
```

`#pulse` needs its size from CSS, for example `#pulse {width: 640px; height: 360px;}`. Only the relevant parts of the configuration are shown.

A WebGL renderer has the same shape: leave out `contextType` (or set `'webgl'`), compile shaders in `setup`, draw in `render`, and delete programs, buffers and textures in `dispose`.

## Labels pinned to 3D points

The built-in `PinnedLabelController` keeps a DOM label (an ordinary element with text, translated if you like) on a point of a scene that a `CanvasController` draws. It is attached to the label element:

| Property | Type | Meaning |
|---|---|---|
| `target` | string, required | The `target` name of the `CanvasController` whose renderer projects the anchor |
| `anchor` | number array or string, required | A world point passed unchanged to the renderer's `project` (for example `[x, y, z]`), or the name of an anchor the renderer resolves itself (for example `'ISS'`) |
| `translationKey` | string | The label text, translated, rendered again after a `language-change` and sanitised, as `LabelController` does it. Without it the element's content is left alone |

This is also the Eligian positional order.

```json
{"id": "l1", "systemName": "selectElement", "operationData": {"selector": "#globe .iss-label"}},
{"id": "l2", "systemName": "getControllerInstance", "operationData": {"systemName": "PinnedLabelController"}},
{"id": "l3", "systemName": "addControllerToElement", "operationData": {"target": "globe", "anchor": "ISS", "translationKey": "labels.iss"}}
```

### Point and named anchors

The renderer decides what an anchor means in its `project(anchor, out)` method: it writes where the anchor appears in the picture that the last `render` drew, in CSS pixels from the canvas' top-left corner, sets `out.visible` (false behind the camera, occluded or clipped, as the renderer sees fit), and returns `true`. It returns `false` for an anchor it cannot resolve (an unknown name, a point it cannot use); `out` is then ignored. `project` must not throw for an unknown name and must not allocate, since it runs for every label in every rendered frame. For a three.js scene:

```ts
private readonly point = new Vector3();
private readonly anchors = new Map<string, Object3D>(); // filled in setup: 'ISS' -> the ISS model

project(anchor: TProjectionAnchor, out: IProjectedPoint): boolean {
  if (typeof anchor === 'string') {
    const object = this.anchors.get(anchor);
    if (!object) {
      return false;
    }
    object.getWorldPosition(this.point);
  } else {
    this.point.set(anchor[0], anchor[1], anchor[2]);
  }
  this.point.project(this.camera); // normalised device coordinates
  out.x = ((this.point.x + 1) / 2) * this.size.cssWidth;
  out.y = ((1 - this.point.y) / 2) * this.size.cssHeight;
  out.visible = this.point.z > -1 && this.point.z < 1;
  return true;
}
```

- **Motion.** The controller increments its target's `projectionVersion` after every render (and every resize, visibility change, context loss and restore), and a label projects again whenever the version changed. A label on a named anchor therefore follows a moving object in the same frame as the render that drew it, with no extra work in the renderer.
- **Unknown anchors.** When `project` returns `false`, the label hides and the anchor is reported once per attachment ("PinnedLabelController: target 'globe' cannot project anchor 'ISS': ...") through the eventbus's `reportError`, or `console.warn` when there is none. The label keeps projecting on later versions, so an anchor that the renderer learns later (a model that finished loading) shows the label without attaching it again.
- A `project` that throws hides the label and is reported once per attachment.

### Placement

- **The placement rule.** The label must be a descendant of the `CanvasController`'s element, with no other positioned element in between: the label's origin and the canvas then share that element's padding box. A label outside it is warned about once ("...its position will be offset").
- While attached, the label is `position: absolute` at `left: 0; top: 0` and is moved with a `transform` only: `translate(Xpx, Ypx) translate(-50%, -50%)`, which **centres** it on the projected point. Put **offsets** in CSS margins (for example `margin-top: -2em` to sit above the point), not in `transform`, which the controller owns.
- **Visibility.** The label is `visibility: hidden` until a projection places it, and is hidden again while the target is missing or cannot project, the anchor is unknown, the projection is not visible (behind the camera, outside the canvas), the controller is not ready or the context is lost. A detached CanvasController and a lost context request a frame, so the label hides also while the engine is paused. Detaching the label restores the element's inline `position`, `left`, `top`, `transform` and `visibility`.
- **Translation and sanitising.** With `translationKey` the text goes through an internal `LabelController`: translated from the configuration's `locales`, rendered again on `language-change`, and sanitised with the same allowlist as every other inserted translation. A `createImporter` bundle needs no `LabelController` registration for it.

### Cost per label

Labels run in the `'overlay'` phase, after the renderer drew. Per frame, each label does one parameter registry lookup by name; it projects only when the target's `projectionVersion` changed; positions are rounded to device pixels; and `transform` and `visibility` are written only when they changed. Nothing reads layout and nothing is allocated when nothing changed, so a frame causes no reflow: a label that moves costs a style update of its transform, not a layout. The manual checklist below checks a page with 50 labels.

## Shaders as templates

Shader source belongs with the presentation, not inside the renderer. Register GLSL as templates and reference it from `rendererOptions` with `template:` names; the configuration resolver replaces the placeholders before the renderer's `setup` sees `context.options`:

```ts
// load the .frag/.vert files as text with your bundler's raw-text import
const importer = new EligiusResourceImporter({
  renderers: {Globe: GlobeRenderer},
  templates: {
    'shader/globe.vert': globeVertexSource,
    'shader/globe.frag': globeFragmentSource,
  },
});
```

```json
{"id": "o3", "systemName": "addControllerToElement", "operationData": {
  "renderer": "Globe", "target": "globe",
  "rendererOptions": {"vertexShader": "template:shader/globe.vert", "fragmentShader": "template:shader/globe.frag"}}}
```

```ts
setup({context: gl, options}: IRendererContext<WebGL2RenderingContext>): void {
  const program = compile(gl, options.vertexShader as string, options.fragmentShader as string);
  // ...
}
```

A misspelled shader name fails at `createEngine` with the JSON path of the placeholder and a "did you mean" hint, and `lintConfiguration` reports it as `E001` when the shader names are passed in its `templates` option. **Templates are not sanitised.** Shader templates must only reach a renderer: never name one as `layoutTemplate` or anywhere else that inserts it into HTML.

## Preloading assets

Eligius has no asset loader of its own; textures, models and audio are loaded by host code. Two patterns keep the first frame from stalling on a texture upload:

1. **A host operation in `initActions`** awaits its loader before the next operation runs. `engine.init()` waits for init actions, so the timeline starts with everything loaded. Report progress on the eventbus so a configuration can show it, through event actions on that event name (they receive the arguments as `eventArgs`), and finish with a `broadcastEvent` operation:

   ```ts
   import type {EventName, TOperation} from 'eligius';

   export const assets = new Map<string, ImageBitmap>();

   export const preloadAssets: TOperation<{urls: string[]}> = async function (operationData) {
     const {urls} = operationData;
     let loaded = 0;
     await Promise.all(
       urls.map(async url => {
         const response = await fetch(url);
         assets.set(url, await createImageBitmap(await response.blob()));
         loaded++;
         // a host event: EventMap only types the built-in ones
         this.eventbus.broadcast('assets-progress' as EventName, [loaded, urls.length] as never);
       })
     );
     return operationData;
   };
   ```

   ```json
   {"id": "p1", "systemName": "preloadAssets", "operationData": {"urls": ["textures/earth.jpg", "textures/clouds.png"]}},
   {"id": "p2", "systemName": "broadcastEvent", "operationData": {"eventName": "assets-ready", "eventArgs": []}}
   ```

   Place it in an init action before the one that attaches the canvas, and let the renderer take the bitmaps from `assets` in `setup`. Register `preloadAssets` under `operations` and declare it in the lint `customOperations`.

2. **The renderer awaits its loads in `setup`.** The `CanvasController` attach waits for `setup`, so the init action and `engine.init()` wait too. Pass `context.signal` to `fetch`, so a detach during the load cancels it.

Either way, release the CPU copies once the GPU has them: call `bitmap.close()` after `texImage2D`, and drop references to decoded `ArrayBuffer`s and model data, so a long-running presentation does not hold every asset twice.

## Manual browser checks

jsdom has no canvas, WebGL, layout or real animation frames, so the specs use stubs. Check these by hand in a real browser (Chrome DevTools) once per release that changes the canvas code:

1. **Context loss.** With a WebGL canvas playing, run `const ext = document.querySelector('.eligius-canvas').getContext('webgl2').getExtension('WEBGL_lose_context'); ext.loseContext();` in the console (`'webgl'` for a WebGL 1 renderer). Pinned labels hide and drawing stops. Then `ext.restoreContext();`: the picture comes back with the current parameter values, labels reappear, and at most one error is reported. Repeat while paused.
2. **Device pixel ratio.** Zoom the page (Ctrl + and Ctrl -) or switch the device emulation. `canvas.width` follows `round(clientWidth * min(devicePixelRatio, maxPixelRatio))`, the picture stays sharp, labels stay on their anchors, and the paused picture redraws.
3. **No layout in frames.** With 50 pinned labels, record 10 seconds of playback in the Performance panel. The animation frame callbacks contain no Layout entries, and no forced reflow warning appears.
4. **No context leak.** Create, initialise and destroy an engine with a WebGL canvas 100 times (`await engine.init(); await destroy();` in a loop). The console shows no "Too many active WebGL contexts" warning, and a heap snapshot afterwards holds no detached `HTMLCanvasElement`.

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
| `renderers` | the `renderer` property of the built-in `CanvasController` (see "Canvas rendering") |
| `choreographies` | the `choreography` property of the `runChoreography` operation (see [Choreographies](#choreographies-gsap-timelines-in-host-code)) |

`getImport` can retrieve any registered resource. A registered name that clashes with a built-in name (for example a custom `selectElement`, or a controller named `CanvasController` or `PinnedLabelController`) throws, unless you pass `override: true`; `override` never applies to renderers and choreographies, so one of those under a built-in name always throws. Operations and functions must be functions, not classes; controllers must be classes that implement `IController`; renderers must be classes whose prototype has `setup`, `render` and `dispose`, and choreographies classes whose prototype has `build` (class methods, not arrow-function fields). Misspelled names fail with a "did you mean" hint that includes the registered names. `getRendererNames()` and `getChoreographyNames()` list the registered renderers and choreographies.

**Configuration keys of host controllers.** Every operation in a list receives the operation data the earlier operations left behind, so the keys a configuration sets for one controller would reach the next controller in the same list. Built-in controllers declare a static `configurationKeys` list, and `addControllerToElement` deletes those keys from the operation data after a successful attach. A host controller opts in by declaring the same static (`TControllerClass.configurationKeys`); without it nothing is deleted. Only keys the configuration set are deleted: a value an earlier operation produced, such as `json` from `loadJson`, stays for the next controller. A controller that keeps the data passed to `init` must copy it, because its keys are deleted from that object afterwards:

```ts
class GaugeController extends BaseController<IGaugeOperationData> {
  static readonly configurationKeys = ['min', 'max'] as const;
  name = 'GaugeController';

  init(operationData: IGaugeOperationData): void {
    this.operationData = {...operationData}; // copy: min and max are deleted after attach
  }
  // ...
}
```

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

`createImporter` takes the same `operations`, `functions`, `controllers`, `templates`, `json`, `renderers` and `choreographies` maps as the `EligiusResourceImporter` registrations, plus `providers` (position sources, container providers and playlists) and `engines` (defaults to `{EligiusEngine}`). There are no built-in names, so there is no `override`. A misspelled name in the configuration fails with a "did you mean" hint over the names you passed. `getRendererNames()` and `getChoreographyNames()` list the renderers and choreographies.

Built-in controllers are passed like any other, for example a canvas scene with pinned labels:

```typescript
import {CanvasController, createImporter, PinnedLabelController} from 'eligius/runtime';

const importer = createImporter({
  operations: {selectElement, getControllerInstance, addControllerToElement, animateParameter},
  controllers: {CanvasController, PinnedLabelController},
  renderers: {Globe: GlobeRenderer},
  templates: {'shader/globe.frag': globeFragmentSource},
  providers: {RafPositionSource, DomContainerProvider, SimplePlaylist},
});
```

`PinnedLabelController` renders translated text with `LabelController` internally, so `LabelController` needs no entry of its own. Host controllers passed under `controllers` may declare `configurationKeys` (see "Extending Eligius").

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
| `E130` / `E131` | an expression of `when` or `evaluate` that does not parse, an unknown operand |
| `E140` / `E141` | a property chain with `__proto__`, `prototype` or `constructor`, a `__proto__` key in operation data |
| `E160` | an unrecognized `setData` target |
| `E161` / `W160` | a `setData` write to the run context (`action`, `rootAction`, `automatic`, `bySeek`, `runId` and `services`), which is read-only / to another scope field the engine uses |
| `E310` | a `requestAction` name that no action has |
| `E320` | a `CanvasController` `renderer` that is not in the `customRenderers` option (only checked when that option is given) |
| `E321` | a `runChoreography` `choreography` that is not in the `customChoreographies` option (only checked when that option is given) |
| `E330` | a `navigateToRoute` `routeName` that no route has |
| `E340` | a `tween` or `runChoreography` outside the start operations of a timeline action |
| `E341` | a GSAP var in the `from` or `to` of a `tween` that is certainly refused (see [Tween vars](#tween-vars)), a timing key in `from` next to a `to`, or a missing `duration` in an action without an end; a property chain is never checked |
| `E342` | a `tween` with neither `from` nor `to` |
| `E350` | a `sendMessage` `messageName` that is not declared in `messages` |
| `E351` | `sendMessage` arguments that do not fit the declaration of the message; a property chain is never checked |
| `W110` | a dependency (such as `selectedElement`) that no earlier operation provides |
| `W150` | a property chain in a field the operation does not resolve, so it is passed on as text |
| `W151` | an `$operationdata` read of a property that nothing provides |
| `W331` | a `navigateToRoute` in a list that re-runs on every seek or deep link: the start operations of a timeline action (again on every seek or deep link into its range), its end operations (whenever one leaves the range), an init action (against the deep link), an event action on `timeline-time`, `timeline-route-change`, `timeline-current-timeline-change` or `timeline-firstframe`, an action one of those requests by a literal `requestAction` name, or an event action on an event one of those broadcasts with a literal `broadcastEvent` name. Event actions on `timeline-complete` and `timeline-restart` (the way to chain chapters) are not reported |
| `W352` | in a configuration with `messages`, an event action on `message` without an `eventTopic`, or with one that is not a declared message: no message starts it |

Errors are certain. Warnings are likely mistakes; the data-flow warnings are only reported for timeline actions and init actions, which start with empty operation data, and never after an operation whose effect on the data is not described (a custom operation, `customFunction`, `startAction`). The options name the custom operations, controllers, providers and functions the host registers, and optionally the templates and JSON values `template:` and `json:` placeholders may use. `customRenderers` names the renderer classes the host registers under `renderers`: when it is given, a `CanvasController` `renderer` outside it is `E320`, with the closest name as a suggestion, and a declared renderer named as an operation `systemName` gets the runtime's "is a renderer, not an operation" message as `E001`; when it is left out, renderer names are not checked. A renderer named by a property chain is never checked. `customChoreographies` does the same for the names under `choreographies`: a `runChoreography` with another literal `choreography` is `E321`, a declared choreography named as an operation or timeline provider `systemName` gets the runtime's message as `E001`, and a property chain is never checked.

The engine reports the `E101` shapes as well: `ConfigurationResolver` warns about them on the console (or through its `onWarning` option) while still resolving the configuration. They become errors in the next major version.

## Developer tools

A developer tool can find every engine on a page and watch the operations it runs. Without a tool a presentation does no tracing: `createEngine` looks for the hook once, and each operation checks one local variable.

**Finding engines.** Put a hook on the window before the page creates its engine. It gets every engine at the end of `createEngine`, so before `engine.init()`:

```typescript
import type {IDevtoolsHook} from 'eligius';

const hook: IDevtoolsHook = {
  registerEngine({engine, eventbus, services, configuration, protocolVersion}) {
    engine.on('destroyed', () => console.log('engine gone'));
  },
};
(window as any).__ELIGIUS_DEVTOOLS_HOOK__ = hook;
```

**Watching operations.** Set `services.operationObserver` to start, and set it to `undefined` to stop. The `services` that `createEngine` returns are the same object, so this also works without the hook:

```typescript
services.operationObserver = {
  beforeOperation({run, index, operation}, operationData) {
    console.log(run.action.name, run.phase, index, operation.systemName);
  },
  afterOperation(execution, operationData) {},
  operationFailed(execution, error) {},
};
```

**Watching messages.** `services.messageObserver` does the same for the [messages](#messages-between-presentations) to and from other presentations: `messageSent(name, args)` when one goes out, and `messageDropped({direction, reason, name, args})` when one does not go out or arrives and is not accepted. A message that is accepted is the event `message` on the eventbus.

About `operationObserver`:

- `run` is one execution of an action's start or end operations. It is the same object in every report about that execution, and `run.caller` names the `startAction` or `endAction` that started it.
- `operationData` is the live object the operations share. Copy what you want to keep during the call.
- An execution that is already running when the observer is set is not reported. Set the observer in `registerEngine` to see the init actions.
- An error in a hook or an observer is logged with `console.error` and does not stop the presentation.
- To follow errors, use `engine.on('error', handler, {forwardOnly: true})`. Without `forwardOnly` the subscription counts as handling them, and the engine stops logging them to the console.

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
- `gsap` (optional, `^3.15.1`, only for the `tween`, `runChoreography` and `loadGsap` operations, loaded on first use; it has its own licence, see [GSAP animations](#gsap-animations))
- `@types/jquery` (optional, for TypeScript users of the main entry; also add `"DOM"` to your `lib`)

Upgrading from 3.x? Version 4.0.0 replaces the video.js player with the native video element and removes the `options` key of `VideoPositionSource`; read the [changelog](CHANGELOG.md) first. Upgrading from 2.x? Read the 3.0.0 breaking changes too.

## development

- run `npm install`
- Use `npm test -- --run` to run the unit tests (tests use Vitest)
- Use `npm run typecheck` and `npm run lint` before committing
- Use `npm run build` to create a production library bundle, then `npm run check:types` to verify the published type declarations
