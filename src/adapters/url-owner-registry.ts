/**
 * Which object owns the URL of a window. Only one route integration per
 * window may write its history, so two engines on one page never fight over
 * the hash. Weak keys: a window (an iframe's included) that goes away takes
 * its entry with it.
 *
 * Internal: not exported from any entry.
 */
const owners = new WeakMap<Window, object>();

/**
 * Claims the URL of `win` for `owner`.
 *
 * @param win - The window whose URL is claimed
 * @param owner - The claiming object
 * @returns `true` when `owner` now owns the window (also when it already
 *   did), `false` when another owner holds it
 */
export function claimWindow(win: Window, owner: object): boolean {
  const current = owners.get(win);
  if (current !== undefined && current !== owner) {
    return false;
  }
  owners.set(win, owner);
  return true;
}

/**
 * Releases the URL of `win`, but only when `owner` holds it.
 *
 * @param win - The window whose URL is released
 * @param owner - The object that claimed it
 */
export function releaseWindow(win: Window, owner: object): void {
  if (owners.get(win) === owner) {
    owners.delete(win);
  }
}
