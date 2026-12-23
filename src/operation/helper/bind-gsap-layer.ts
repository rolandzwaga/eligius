import type {ITimelineAction} from '@action/types.ts';
import {isTimelineAction} from '@operation/helper/is-timeline-action.ts';
import type {IOperationScope} from '@operation/types.ts';
import {getImportedGsap, importGsap} from '@util/gsap/gsap-loader.ts';
import {
  getTweenRegistry,
  type ITweenClaim,
  type ITweenLayer,
  type TGsapOperationName,
} from '@util/gsap/tween-registry.ts';
import type {IGsapCore} from '@util/gsap/types.ts';

/** The run of a timeline action whose start operations are running */
export interface ITimelineActionRun {
  action: ITimelineAction;
  runId: number;
}

/** What {@link bindGsapLayer} shows */
export interface IGsapLayerSettings {
  /** The operation, for messages and as the error source */
  operationName: TGsapOperationName;
  /** What the layer writes, see `ITweenBinding` */
  claims: readonly ITweenClaim[];
  /** Runs once, as soon as GSAP is there; what it throws stops the operation */
  check?(gsap: IGsapCore): void;
  /**
   * Creates the layer; called again after it had to give way to another one,
   * and after a language change
   */
  build(gsap: IGsapCore): ITweenLayer;
  /**
   * True to throw what `build` throws while the operation runs. Otherwise that
   * is reported like everything that goes wrong later.
   */
  throwsBuildErrors?: boolean;
}

/**
 * Returns the run that an operation belongs to.
 *
 * @param scope - The scope of the operation
 * @param operationName - The name of the operation, for the message
 * @throws Error when the operation does not run in a timeline action
 */
export function getTimelineActionRun(
  {action, runId}: IOperationScope,
  operationName: string
): ITimelineActionRun {
  if (!isTimelineAction(action)) {
    throw new Error(
      `${operationName}: only works in the start operations of a timeline action`
    );
  }
  // The run of the scope is older than action.runId when these operations were
  // queued behind a superseded run
  return {action, runId: runId ?? action.runId};
}

/**
 * Checks whether a run still goes on.
 */
export function isCurrentRun({action, runId}: ITimelineActionRun): boolean {
  return action.active && action.runId === runId;
}

/**
 * Shows a GSAP layer for as long as a run of a timeline action lasts, in step
 * with the engine position.
 *
 * Never waits: when GSAP is not imported yet, the import starts and the layer
 * is bound once it is there, if the run is still going on. What goes wrong
 * after this function returned is passed to the eventbus's `reportError`, or
 * logged when there is none.
 *
 * @param scope - The scope of the operation
 * @param run - The run, from {@link getTimelineActionRun}
 * @param settings - What to show
 * @throws When GSAP is imported already: what `check` throws, and what `build`
 * throws with `throwsBuildErrors`
 */
export function bindGsapLayer(
  scope: IOperationScope,
  run: ITimelineActionRun,
  settings: IGsapLayerSettings
): void {
  const {operationName, claims, throwsBuildErrors = false} = settings;
  // Looked up now, because the engine may be destroyed by the time GSAP is
  // loaded
  const registry = getTweenRegistry(scope.services);
  registry.followLanguage(scope.eventbus);
  const reportError = createErrorHandler(scope, operationName);

  const bind = (gsap: IGsapCore) => {
    settings.check?.(gsap);
    let binding = true;
    let failure: {error: unknown} | undefined;
    registry.bind({
      ...run,
      operationName,
      claims,
      build() {
        try {
          return settings.build(gsap);
        } catch (error) {
          if (binding && throwsBuildErrors) {
            failure = {error};
          }
          throw error;
        }
      },
      onError(error) {
        if (failure === undefined) {
          reportError(error);
        }
      },
    });
    binding = false;
    if (failure !== undefined) {
      throw (failure as {error: unknown}).error;
    }
  };

  const imported = getImportedGsap();
  if (imported) {
    bind(imported);
    return;
  }
  // Not awaited: that would hold up the end operations, a seek and destroy()
  void importGsap()
    .then(gsap => {
      if (isCurrentRun(run)) {
        bind(gsap);
      }
    })
    .catch(reportError);
}

/**
 * The eventbus logs what is reported to it, so the error is logged here only
 * when the eventbus cannot take it.
 */
function createErrorHandler(
  {eventbus}: IOperationScope,
  operationName: string
): (error: unknown) => void {
  return error => {
    if (eventbus.reportError) {
      eventbus.reportError(error, {source: operationName});
    } else {
      console.error(`${operationName}:`, error);
    }
  };
}
