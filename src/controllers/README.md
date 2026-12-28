# Controllers

This is a list of all the available controllers with links to their respective documentation
- [BaseController](https://rolandzwaga.github.io/eligius/classes/BaseController.html "Abstract base class for controllers providing standardized event listener management")

- [CanvasController](https://rolandzwaga.github.io/eligius/classes/CanvasController.html "This controller draws a canvas inside the selected element with a host renderer: raw WebGL or WebGL2, canvas 2D, or a library such as three.js that creates its own context. The renderer is a class registered under `renderers` with the resource importer and named by the `renderer` property; the renderer declares the context it needs (`contextType`, default `'webgl2'`), so the configuration only names it.")

- [CssParameterController](https://rolandzwaga.github.io/eligius/classes/CssParameterController.html "Lets the timeline write CSS variables on the selected element. It registers the element as the parameter target `target`, so `animateParameter` with that target and the parameter `hare`, from 0 to 232, sets the variable `--hare` in every frame, and the stylesheet turns it into the picture: `translate: calc(var(--hare) * 1px)`.")

- [DOMEventListenerController](https://rolandzwaga.github.io/eligius/classes/DOMEventListenerController.html "This controller attaches to the given selected element and adds a DOM event listener for the specified event name that executes the given actions with the given operation data.")

- [KeyboardController](https://rolandzwaga.github.io/eligius/classes/KeyboardController.html "This controller runs the given actions when one of the given keys is pressed.")

- [LabelController](https://rolandzwaga.github.io/eligius/classes/LabelController.html "This controller attaches to the given selected element and renders the text associated with the given translation key.")

- [LanguageController](https://rolandzwaga.github.io/eligius/classes/LanguageController.html "Makes the buttons in the selected element choose the language. Every `<button value=\"nl-NL\">` in it names a language of the configuration's `locales`; other elements are left alone.")

- [LottieController](https://rolandzwaga.github.io/eligius/classes/LottieController.html "This controller renders a [lottie-web](https://github.com/airbnb/lottie-web) animation inside the given selected element.")

- [MutationObserverController](https://rolandzwaga.github.io/eligius/classes/MutationObserverController.html "Controller that observes DOM mutations on a selected element and broadcasts events.")

- [NavigationController](https://rolandzwaga.github.io/eligius/classes/NavigationController.html "Makes a menu of the engine's routes in the selected element, from the author's own `data-route` elements, from an `itemTemplate`, or as a `ul > li > a` list.")

- [PinnedLabelController](https://rolandzwaga.github.io/eligius/classes/PinnedLabelController.html "This controller pins the selected element, a DOM label, to a point of a scene drawn by a `CanvasController`. The `target` property names the CanvasController's `target`, whose renderer projects the anchor to a position on the canvas; the label is moved there in every frame that changed the projection, and hidden while the anchor is behind the camera, off the canvas, or not known to the renderer.")

- [PlayToggleController](https://rolandzwaga.github.io/eligius/classes/PlayToggleController.html "Makes the selected buttons play and pause the timeline, and shows on them what the engine does. Use `<button type=\"button\">` elements; the icon is a matter of CSS.")

- [PositionTextController](https://rolandzwaga.github.io/eligius/classes/PositionTextController.html "Writes the position of the timeline in the selected element, as text, and keeps it up to date while playing, after a seek, a stop and a timeline switch, and in the current language. Once the timeline has ended it shows the duration.")

- [ProgressbarController](https://rolandzwaga.github.io/eligius/classes/ProgressbarController.html "This controller renders a progressbar that displays the progress of the current timeline in the given selected element.")

- [ScrubberController](https://rolandzwaga.github.io/eligius/classes/ScrubberController.html "Makes an `<input type=\"range\">` show the position of the timeline and move it. The browser brings the handle, the dragging and the touch screen.")

- [SubtitlesController](https://rolandzwaga.github.io/eligius/classes/SubtitlesController.html "This controller shows the subtitle whose duration contains the current timeline position in the selected element, in the current language, and re-renders it after a `language-change` event.")
