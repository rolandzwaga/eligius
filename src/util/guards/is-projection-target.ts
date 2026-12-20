import type {IProjectionTarget} from '@controllers/types.ts';

/**
 * Checks whether a registered parameter target can project anchors, as the
 * target a `CanvasController` registers under its `target` name does: it has
 * `setParameter` and `project` methods and a numeric `projectionVersion`.
 *
 * Internal, not exported from the package.
 *
 * @param value - Usually the result of `IParameterRegistry.find`
 * @returns true when `value` is an {@link IProjectionTarget}
 */
export function isProjectionTarget(value: unknown): value is IProjectionTarget {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Partial<Record<keyof IProjectionTarget, unknown>>;
  return (
    typeof candidate.setParameter === 'function' &&
    typeof candidate.project === 'function' &&
    typeof candidate.projectionVersion === 'number'
  );
}
