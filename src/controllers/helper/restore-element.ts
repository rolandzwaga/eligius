/**
 * Remembers an attribute, so a controller can undo what it writes.
 *
 * @param element - The element the controller writes on
 * @param name - The attribute name
 * @returns A function that gives the attribute the value it has now
 */
export function restoreAttribute(element: Element, name: string): () => void {
  const value = element.getAttribute(name);
  return () => {
    if (value === null) {
      element.removeAttribute(name);
    } else {
      element.setAttribute(name, value);
    }
  };
}

/**
 * Remembers one inline style property (a CSS variable, for example), so a
 * controller can undo what it writes. Other inline styles are left alone.
 *
 * @param element - The element the controller writes on
 * @param name - The CSS property name
 * @returns A function that gives the property the inline value it has now
 */
export function restoreStyleProperty(
  element: HTMLElement,
  name: string
): () => void {
  const {style} = element;
  const hadStyleAttribute = element.hasAttribute('style');
  const value = style.getPropertyValue(name);
  const priority = style.getPropertyPriority(name);
  return () => {
    style.removeProperty(name);
    if (value !== '') {
      style.setProperty(name, value, priority);
    } else if (!hadStyleAttribute && style.length === 0) {
      element.removeAttribute('style');
    }
  };
}
