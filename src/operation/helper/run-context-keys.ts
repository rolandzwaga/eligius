/**
 * Scope fields set by the action that runs the operations: who started the
 * run and with which services. Read-only for a configuration: `setData`
 * refuses to write them, and the linter reports that as `E161`.
 */
export const RUN_CONTEXT_KEYS: ReadonlySet<string> = new Set([
  'action',
  'rootAction',
  'automatic',
  'bySeek',
  'runId',
  'services',
]);
