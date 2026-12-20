/**
 * Event: engine-command-error
 * Broadcast when an engine command that nothing can await fails: by
 * EngineEventbusAdapter for a command an eventbus event triggered, for
 * example `engine.start()` after a `timeline-play-request` when the browser
 * blocks autoplay, and by the engine services for a
 * `services.navigateToRoute()` whose navigation rejects. The failure is also
 * logged with `console.error`.
 * @param command - The engine method that failed: `'start'`, `'stop'`, `'seek'`, `'switchTimeline'` or `'navigate'`
 * @param error - The value the engine's promise rejected with
 * @category Engine
 */
export interface EngineCommandErrorEvent {
  name: 'engine-command-error';
  args: [command: string, error: unknown];
}
