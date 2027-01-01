const identifierPattern = /^[A-Za-z_$][\w$]*$/;

/**
 * Appends a key to a JSON path: dots for plain keys, brackets for everything
 * else. The configuration resolver, the linter and the tween vars write their
 * paths with it.
 */
export function childPath(path: string, key: string | number): string {
  if (typeof key === 'number') {
    return `${path}[${key}]`;
  }
  if (!identifierPattern.test(key)) {
    return `${path}['${key.replace(/'/g, "\\'")}']`;
  }
  return path === '' ? key : `${path}.${key}`;
}
