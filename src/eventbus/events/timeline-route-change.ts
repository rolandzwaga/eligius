/**
 * Event: timeline-route-change
 * Broadcast by EngineEventbusAdapter when the engine's current route changes
 * (the engine's `routeChange` event). Only the route names travel on the
 * eventbus; read `engine.routes` or `services.getRoutes()` for the route
 * objects. The history mode of the change is not broadcast.
 * @param routeName - The name of the new current route, or undefined when the position lies before the first route of the current timeline or that timeline has no routes
 * @param previousRouteName - The name of the previous current route, or undefined when there was none
 * @param cause - Why the route changed: `'init'`, `'navigate'`, `'playback'`, `'seek'`, `'switch'` or `'stop'`
 * @category Engine
 */
export interface RouteChangeEvent {
  name: 'timeline-route-change';
  args: [
    routeName: string | undefined,
    previousRouteName: string | undefined,
    cause: 'init' | 'navigate' | 'playback' | 'seek' | 'switch' | 'stop',
  ];
}
