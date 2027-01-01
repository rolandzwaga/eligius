import {findForbiddenSegment} from './chain-cache.ts';
import {RUN_CONTEXT_KEYS} from './run-context-keys.ts';

/** What is wrong with a target of `setData`, and the lint rule that reports it */
export interface IDataTargetProblem {
  code: 'E140' | 'E160' | 'E161' | 'W160';
  severity: 'error' | 'warning';
  message: string;
}

/**
 * Scope fields the engine uses to run an action. Writing them with `setData`
 * breaks the action; `newIndex` is left out because writing it is the
 * documented way to jump. `RUN_CONTEXT_KEYS` are the ones `setData` refuses.
 */
const RESERVED_SCOPE_KEYS: ReadonlySet<string> = new Set([
  'eventbus',
  'operations',
  'currentIndex',
  'parent',
  'owner',
  'loopIndex',
  'loopLength',
  'loopStartIndex',
  'loopEndIndex',
]);

const DATA_TARGETS = ['scope', 'operationdata', 'globaldata'];

/**
 * Checks one key of the `properties` of `setData`, such as `$globaldata.score`.
 *
 * @param target
 * @returns The problem, or undefined when `setData` can write the target
 */
export function findDataTargetProblem(
  target: string
): IDataTargetProblem | undefined {
  const [start, ...rest] = target.split('.');
  const root = start.toLowerCase().substring(1);
  if (!start.startsWith('$') || !DATA_TARGETS.includes(root)) {
    return {
      code: 'E160',
      severity: 'error',
      message: `unrecognized target '${target}'; a target starts with $scope, $operationdata or $globaldata.`,
    };
  }
  const forbidden = findForbiddenSegment(rest);
  if (forbidden !== undefined) {
    return {
      code: 'E140',
      severity: 'error',
      message: `property chain '${target}' contains forbidden segment '${forbidden}'. Property chains may not contain __proto__, prototype or constructor.`,
    };
  }
  const [key] = rest;
  if (root !== 'scope' || rest.length !== 1) {
    return undefined;
  }
  if (RUN_CONTEXT_KEYS.has(key)) {
    return {
      code: 'E161',
      severity: 'error',
      message: `'${target}' cannot be written: '${key}' belongs to the run context, which is read-only. Use $scope.variables.${key} for your own value.`,
    };
  }
  return RESERVED_SCOPE_KEYS.has(key)
    ? {
        code: 'W160',
        severity: 'warning',
        message: `'${target}' overwrites '${key}', which the engine uses to run the action. Use $scope.variables.${key} for your own value.`,
      }
    : undefined;
}
