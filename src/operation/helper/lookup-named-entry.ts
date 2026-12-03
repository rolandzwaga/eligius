/**
 * Looks up the entry registered under `systemName` with `lookup` (one of the
 * engine services, such as `this.services.getAction`), and fails with an
 * error that names the calling operation when the lookup throws or answers
 * `undefined` or `null`.
 *
 * A message thrown by the lookup (such as the importer's "did you mean"
 * hint) is kept, and the original error becomes the `cause`.
 *
 * @param operationName - The name of the calling operation, used as the message prefix
 * @param systemName - The configured name to look up
 * @param lookup - Returns the entry for a name, or throws for an unknown one
 * @param noun - What is being looked up, for the message (for example `'controller'`)
 * @returns The registered entry, never `undefined` or `null`
 * @throws Error when the lookup throws or nothing is registered under `systemName`
 */
export function lookupNamedEntry(
  operationName: string,
  systemName: string,
  lookup: (systemName: string) => unknown,
  noun?: string
): unknown {
  let entry: unknown;
  try {
    entry = lookup(systemName);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    const what = noun ? `${noun} '${systemName}'` : `'${systemName}'`;
    throw new Error(`${operationName}: could not retrieve ${what}. ${reason}`, {
      cause: error,
    });
  }

  if (entry === undefined || entry === null) {
    const nothing = noun ? `no ${noun}` : 'nothing';
    throw new Error(
      `${operationName}: ${nothing} registered for systemName '${systemName}'. Check the spelling, or make sure the resource importer provides it.`
    );
  }

  return entry;
}
