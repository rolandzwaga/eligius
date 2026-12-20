/**
 * Eventbus events the engine broadcasts on its own while a timeline plays,
 * without any user input: an event action on one of them runs because of
 * playback, so `ActionRegistryEventbusListener` starts it as an automatic
 * run (`IActionRunContext.automatic`), and a `navigateToRoute` in it
 * replaces the current history entry instead of pushing one.
 *
 * The check is by event name: host code that broadcasts one of these names
 * itself is taken as playback too, and an event action on any other event
 * (also a custom event that a timeline action broadcasts during playback)
 * is not automatic.
 *
 * DOM-free on purpose: the linter (`eligius/lint`) shares this module.
 */
export const PLAYBACK_EVENT_NAMES: ReadonlySet<string> = new Set([
  'timeline-time',
  'timeline-complete',
  'timeline-firstframe',
  'timeline-restart',
  'timeline-route-change',
  'timeline-current-timeline-change',
]);
