// oxlint-disable no-unused-vars -- referenced by {@link} in the docs below
import type {tween} from '@operation/tween.ts';
// oxlint-enable no-unused-vars
import type {TOperation, TOperationData} from '@operation/types.ts';
import {importGsap} from '@util/gsap/gsap-loader.ts';

/**
 * Loads GSAP (https://gsap.com), an optional peer dependency, and waits until
 * it is there.
 *
 * Use it in an init action when the timelines contain {@link tween}
 * operations. Without it, the first tween starts the import and appears once
 * that is done, so a presentation that opens on a deep link first shows the
 * elements without their tweens.
 *
 * When GSAP cannot be loaded (it is not installed, or the network fails), the
 * operation still completes, so the presentation starts without its tweens. The
 * error is passed to the eventbus's `reportError`, or logged with
 * `console.error` when there is none. A later `loadGsap` or `tween` tries again.
 *
 * @param operationData
 * @returns A promise of the unchanged operation data; it never rejects
 *
 * @example
 * ```json
 * {
 *   "initActions": [
 *     {
 *       "id": "init-gsap",
 *       "name": "LoadGsap",
 *       "startOperations": [
 *         {"id": "load", "systemName": "loadGsap", "operationData": {}}
 *       ],
 *       "endOperations": []
 *     }
 *   ]
 * }
 * ```
 *
 * @category Animation
 */
export const loadGsap: TOperation<TOperationData> = async function (
  operationData: TOperationData
) {
  try {
    await importGsap();
  } catch (error) {
    // The eventbus logs what is reported to it. Rethrowing would make
    // engine.init() reject, because it awaits the init actions.
    if (this.eventbus.reportError) {
      this.eventbus.reportError(error, {source: 'loadGsap'});
    } else {
      console.error('loadGsap:', error);
    }
  }
  return operationData;
};
