import hotkeys from 'hotkeys-js';

/**
 * Splits a hotkeys-js key description into its comma separated shortcuts,
 * the way hotkeys-js does.
 */
export function splitShortcuts(key: string): string[] {
  const keys = key.replace(/\s/g, '').split(',');
  // An empty part after a trailing ',' means the comma key itself ('ctrl+,')
  const last = keys.lastIndexOf('');
  if (last >= 0) {
    keys.splice(last, 1);
    if (keys.length) {
      keys[keys.length - 1] += ',';
    }
  }
  return keys;
}

/**
 * Names hotkeys-js treats as the same key (they share a key code), mapped to
 * one of them.
 */
const keyAliases: Readonly<Record<string, string>> = {
  '⌫': 'backspace',
  '↩': 'enter',
  return: 'enter',
  escape: 'esc',
  arrowup: 'up',
  arrowdown: 'down',
  arrowleft: 'left',
  arrowright: 'right',
  delete: 'del',
  insert: 'ins',
  '⇪': 'capslock',
  '{': '[',
  '}': ']',
  '⇧': 'shift',
  '⌥': 'alt',
  option: 'alt',
  '⌃': 'ctrl',
  control: 'ctrl',
  '⌘': 'meta',
  cmd: 'meta',
  command: 'meta',
};

const canonicalKey = (name: string): string => {
  const lower = name.toLowerCase();
  return keyAliases[lower] ?? lower;
};

/**
 * Returns one id for every spelling of a shortcut, so `'Space'` and
 * `'space'`, `'ArrowRight'` and `'right'`, `'cmd+s'` and `'command+s'` match.
 *
 * @param shortcut - One shortcut, such as `'shift+right'`
 */
export function shortcutId(shortcut: string): string {
  const parts = shortcut.replace(/\s/g, '').split('+');
  const key = canonicalKey(parts.pop() ?? '');
  const modifiers = [...new Set(parts.map(canonicalKey))].sort();
  return [...modifiers, key].join('+');
}

/**
 * Returns the first part of a shortcut that hotkeys-js can't match, or
 * `undefined` when every part is valid. The last part must be a hotkeys-js
 * key name (case insensitive, which includes the `KeyboardEvent.key` names
 * of the arrow keys, `Enter`, `Escape`, `Home`, `F1` and so on) or a single
 * letter or digit. Any parts before it must be modifiers.
 *
 * @param shortcut - One shortcut, such as `'shift+right'`
 */
export function findInvalidKeyName(shortcut: string): string | undefined {
  const parts = shortcut.split('+');
  const key = parts.pop() ?? '';
  const invalidModifier = parts.find(
    part => !Object.hasOwn(hotkeys.modifier, part.toLowerCase())
  );
  if (invalidModifier !== undefined) {
    return invalidModifier;
  }
  const isKey =
    Object.hasOwn(hotkeys.keyMap, key.toLowerCase()) || /^[a-z0-9]$/i.test(key);
  return isKey ? undefined : key;
}
