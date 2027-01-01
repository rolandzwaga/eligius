/**
 * Rejects the attach promise of a controller that was detached before it was
 * ready. The operations after it do not run, but nothing is wrong: the engine
 * does not report it.
 */
export class DetachedDuringAttachError extends Error {
  override readonly name = 'DetachedDuringAttachError';
}
