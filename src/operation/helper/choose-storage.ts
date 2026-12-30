/**
 * The storage that `storageType` names. A missing `storageType` means localStorage; any other
 * value, such as a typo, must not silently use persistent storage.
 *
 * @throws When `storageType` is neither `'local'` nor `'session'`; the message names the operation
 */
export function chooseStorage(
  operationName: string,
  storageType: unknown
): Storage {
  if (
    storageType !== undefined &&
    storageType !== 'local' &&
    storageType !== 'session'
  ) {
    throw new Error(
      // oxlint-disable-next-line typescript/no-base-to-string
      `${operationName}: storageType must be 'local' or 'session', got "${String(storageType)}"`
    );
  }
  return storageType === 'session' ? sessionStorage : localStorage;
}
