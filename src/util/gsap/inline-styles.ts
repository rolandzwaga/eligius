import {getTweenPropertyGroups} from './tween-vars.ts';

/** The inline value of a property, `''` when the element has none */
export interface IInlineValue {
  value: string;
  priority: string;
}

/**
 * What GSAP writes for a transform. It folds `translate`, `rotate` and
 * `scale` into `transform` and sets them to `none`.
 */
export const TRANSFORM_NAMES: readonly string[] = [
  'transform',
  'translate',
  'rotate',
  'scale',
];

/** The earlier inline style of one element */
export interface IElementSnapshot {
  style: CSSStyleDeclaration;
  /**
   * @param name - The dashed name of a property
   * @returns The earlier value, undefined when it is not known
   */
  getValue(name: string): IInlineValue | undefined;
}

/** The inline styles and attributes that some elements had at one moment */
export interface IInlineStyles {
  /** Gives the elements those styles back, and removes added attributes */
  restore(): void;
  /**
   * Runs `build` while a removed property gets its earlier value back at once.
   */
  keepWhile(build: () => void): void;
}

/**
 * Records the inline styles that a tween may change, for what GSAP does not
 * give back when it reverts: the value of a CSS variable, a longhand whose
 * shorthand is tweened (`style.background` is empty on an element that only has
 * a `background-color`), `!important`, the `transform-origin` that it
 * rewrites when it parses a transform, the `translate`, `rotate` and `scale`
 * that it folds into the transform, and the absence of an attribute (it leaves
 * an empty one, and an empty `hidden` still hides).
 *
 * @param targets - The elements that will be animated
 * @param groups - The properties, from `getTweenPropertyGroups`
 * @returns The recorded styles
 */
export function recordInlineStyles(
  targets: readonly Element[],
  groups: ReadonlySet<string>
): IInlineStyles {
  const names = getPropertyNames(groups);
  if (groups.has('transform')) {
    names.push(...TRANSFORM_NAMES);
  }
  const attributes = getAttributeNames(groups);
  const snapshots: Array<{
    style: CSSStyleDeclaration;
    values: Map<string, IInlineValue>;
  }> = [];
  const absent: Array<[target: Element, attribute: string]> = [];
  for (const target of targets) {
    for (const attribute of attributes) {
      if (!target.hasAttribute(attribute)) {
        absent.push([target, attribute]);
      }
    }
    const {style} = target as Partial<ElementCSSInlineStyle>;
    if (!style) {
      continue;
    }
    const values = new Map<string, IInlineValue>();
    for (const name of names) {
      // GSAP keeps the origin of an SVG element in its transform attribute
      if (name !== 'transform-origin' || !isInsideSvg(target)) {
        values.set(name, readValue(style, name));
      }
    }
    snapshots.push({style, values});
  }

  return {
    restore() {
      for (const {style, values} of snapshots) {
        for (const [name, saved] of values) {
          restoreValue(style, name, saved);
        }
      }
      for (const [target, attribute] of absent) {
        target.removeAttribute(attribute);
      }
    },
    keepWhile(build) {
      guardRemovals(
        snapshots.map(({style, values}) => ({
          style,
          getValue: name => values.get(name),
        })),
        build
      );
    },
  };
}

/**
 * Runs `build` while a property that is removed gets the value of its snapshot
 * back at once.
 *
 * @param snapshots - The elements and their earlier values
 * @param build - Runs at once
 * @param isActive - Whether a removal is undone at the moment; always by default
 */
export function guardRemovals(
  snapshots: readonly IElementSnapshot[],
  build: () => void,
  isActive: () => boolean = () => true
): void {
  try {
    for (const snapshot of snapshots) {
      guardRemoval(snapshot, isActive);
    }
    build();
  } finally {
    for (const {style} of snapshots) {
      Reflect.deleteProperty(style, 'removeProperty');
    }
  }
}

/**
 * Shadows `removeProperty` of one style object. GSAP reverts the start state
 * of a `from` tween before it reads the values to animate to, so a value it
 * forgot has to be back by then.
 */
function guardRemoval(
  {style, getValue}: IElementSnapshot,
  isActive: () => boolean
): void {
  const remove = style.removeProperty;
  style.removeProperty = name => {
    const removed = remove.call(style, name);
    if (!isActive()) {
      return removed;
    }
    const groups = getTweenPropertyGroups({[name]: ''}, undefined);
    for (const restored of getPropertyNames(groups)) {
      const saved = getValue(restored);
      if (saved?.value) {
        restoreValue(style, restored, saved);
      }
    }
    return removed;
  };
}

function getAttributeNames(groups: ReadonlySet<string>): string[] {
  return Array.from(groups)
    .filter(group => group.startsWith('attr:'))
    .map(group => group.slice('attr:'.length));
}

/**
 * The dashed names of the properties. A transform only gives its origin here:
 * while a `from` tween is built, GSAP needs the transform it folded.
 */
export function getPropertyNames(groups: ReadonlySet<string>): string[] {
  const names: string[] = [];
  for (const group of groups) {
    if (group.startsWith('--')) {
      names.push(group);
    } else if (group === 'transform') {
      names.push('transform-origin');
    } else if (!group.startsWith('attr:')) {
      names.push(group.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`));
    }
  }
  return names;
}

export function isInsideSvg(element: Element): boolean {
  return Boolean((element as Partial<SVGElement>).ownerSVGElement);
}

export function readValue(
  style: CSSStyleDeclaration,
  name: string
): IInlineValue {
  return {
    value: style.getPropertyValue(name),
    priority: style.getPropertyPriority(name),
  };
}

export function restoreValue(
  style: CSSStyleDeclaration,
  name: string,
  {value, priority}: IInlineValue
): void {
  const current = readValue(style, name);
  if (current.value === value && current.priority === priority) {
    return;
  }
  if (value === '') {
    style.removeProperty(name);
  } else {
    style.setProperty(name, value, priority);
  }
}
