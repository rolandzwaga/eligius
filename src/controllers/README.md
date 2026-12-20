# Controllers

This is a list of all the available controllers with links to their respective documentation
- [BaseController](https://rolandzwaga.github.io/eligius/classes/BaseController.html "Abstract base class for controllers providing standardized event listener management")

- [CanvasController](https://rolandzwaga.github.io/eligius/classes/CanvasController.html "This controller draws a canvas inside the selected element with a host renderer: raw WebGL or WebGL2, canvas 2D, or a library such as three.js that creates its own context. The renderer is a class registered under `renderers` with the resource importer and named by the `renderer` property; the renderer declares the context it needs (`contextType`, default `'webgl2'`), so the configuration only names it.")

- [DOMEventListenerController](https://rolandzwaga.github.io/eligius/classes/DOMEventListenerController.html "This controller attaches to the given selected element and adds a DOM event listener for the specified event name that executes the given actions with the given operation data.")

- [KeyboardController](https://rolandzwaga.github.io/eligius/classes/KeyboardController.html "This controller runs the given actions when one of the given keys is pressed.")

- [LabelController](https://rolandzwaga.github.io/eligius/classes/LabelController.html "This controller attaches to the given selected element and renders the text associated with the given translation key.")

- [LottieController](https://rolandzwaga.github.io/eligius/classes/LottieController.html "This controller renders a [lottie-web](https://github.com/airbnb/lottie-web) animation inside the given selected element.")

- [MutationObserverController](https://rolandzwaga.github.io/eligius/classes/MutationObserverController.html "Controller that observes DOM mutations on a selected element and broadcasts events.")

- [NavigationController](https://rolandzwaga.github.io/eligius/classes/NavigationController.html "Renders a navigation menu in the selected element and keeps it in sync with the active navigation entry.")

- [PinnedLabelController](https://rolandzwaga.github.io/eligius/classes/PinnedLabelController.html "This controller pins the selected element, a DOM label, to a point of a scene drawn by a `CanvasController`. The `target` property names the CanvasController's `target`, whose renderer projects the anchor to a position on the canvas; the label is moved there in every frame that changed the projection, and hidden while the anchor is behind the camera, off the canvas, or not known to the renderer.")

- [ProgressbarController](https://rolandzwaga.github.io/eligius/classes/ProgressbarController.html "This controller renders a progressbar that displays the progress of the current timeline in the given selected element.")

- [RoutingController](https://rolandzwaga.github.io/eligius/classes/RoutingController.html "Keeps the browser history in sync with the navigation entries: each entry gets a `#/<id>/<position>` URL, and back/forward navigation requests the entry in the URL.")

- [SubtitlesController](https://rolandzwaga.github.io/eligius/classes/SubtitlesController.html "This controller shows the subtitle whose duration contains the current timeline position in the selected element, in the current language, and re-renders it after a `language-change` event.")
