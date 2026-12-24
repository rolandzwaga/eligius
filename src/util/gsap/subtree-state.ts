import {isPlainObject} from '@util/guards/is-plain-object.ts';
import {
  getPropertyNames,
  guardRemovals,
  type IElementSnapshot,
  isInsideSvg,
  readValue,
  restoreValue,
  TRANSFORM_NAMES,
} from './inline-styles.ts';
import {getTweenPropertyGroups} from './tween-vars.ts';

/** The attributes of an element at one moment */
interface IElementLook {
  /** The `style` attribute, null when there is none */
  readonly css: string | null;
  /** `css` as a style object, once {@link getLookStyle} was called */
  style: CSSStyleDeclaration | undefined;
  /** The other attributes */
  readonly attributes: ReadonlyArray<readonly [name: string, value: string]>;
}

interface IElementRecord {
  readonly element: Element;
  readonly authored: IElementLook;
  /** The CSS properties (dashed names) that belong to the animation */
  properties: Set<string> | undefined;
  /** The attributes that belong to the animation */
  attributes: Set<string> | undefined;
}

/**
 * The inline styles and attributes of some elements and everything inside
 * them, see {@link recordSubtrees}.
 */
export interface ISubtreeState {
  /** The recorded elements */
  readonly elements: readonly Element[];
  /** The recorded elements whose transform belongs to the animation */
  getTransformedElements(): Element[];
  /**
   * Counts everything that is different from the record now as changed by the
   * animation. Only right when no other code can have run since the record.
   */
  claimChanges(): void;
  /**
   * Counts the properties and attributes of tween vars as changed by the
   * animation.
   *
   * @param target - A target of the tween; ignored when it is not recorded
   * @param vars - The vars of the tween
   */
  claimVars(target: unknown, vars: Readonly<Record<string, unknown>>): void;
  /**
   * Runs `build` while a property that GSAP forgets, and removes when it
   * reverts the start state of a `from` tween, gets its recorded value back.
   *
   * @param build - Builds and renders the animation
   * @param isReverting - Whether GSAP is reverting something now
   */
  keepWhile(build: () => void, isReverting: () => boolean): void;
  /**
   * Runs `revert` and then gives the elements back what the animation changed.
   * What other code changed stays, as long as the animation did not change the
   * same property or attribute.
   *
   * @param revert - Lets GSAP revert the animation
   */
  restore(revert: () => void): void;
}

/**
 * Records the inline styles and attributes of elements and of everything
 * inside them, for an animation that is built by host code. Which properties
 * it touches is only known afterwards, from three sources: what is different
 * right after it was built and rendered, the vars of its tweens, and what
 * changes while GSAP reverts it.
 *
 * @param roots - The elements to record
 * @returns The recorded state
 */
export function recordSubtrees(roots: readonly Element[]): ISubtreeState {
  const records = new Map<Element, IElementRecord>();
  for (const root of roots) {
    for (const element of [root, ...root.querySelectorAll('*')]) {
      if (!records.has(element)) {
        records.set(element, {
          element,
          authored: readLook(element),
          properties: undefined,
          attributes: undefined,
        });
      }
    }
  }

  return {
    elements: Array.from(records.keys()),
    getTransformedElements() {
      return Array.from(records.values())
        .filter(
          ({properties, attributes}) =>
            properties?.has('transform') || attributes?.has('transform')
        )
        .map(({element}) => element);
    },
    claimChanges() {
      for (const record of records.values()) {
        claimDifferences(record, record.authored);
      }
    },
    claimVars(target, vars) {
      const record = records.get(target as Element);
      if (record) {
        claimTweenVars(record, vars);
      }
    },
    keepWhile(build, isReverting) {
      const snapshots = Array.from(records.values())
        .filter(({authored}) => authored.css)
        .flatMap(record => createSnapshot(record) ?? []);
      guardRemovals(snapshots, build, isReverting);
    },
    restore(revert) {
      const looks = new Map<IElementRecord, IElementLook>();
      for (const record of records.values()) {
        looks.set(record, readLook(record.element));
      }
      try {
        revert();
      } finally {
        for (const [record, look] of looks) {
          claimDifferences(record, look);
          restoreAttributes(record);
          restoreStyle(record);
        }
      }
    },
  };
}

function readLook(element: Element): IElementLook {
  const attributes: Array<[string, string]> = [];
  for (const {name, value} of element.attributes) {
    if (name !== 'style') {
      attributes.push([name, value]);
    }
  }
  return {css: element.getAttribute('style'), style: undefined, attributes};
}

function getStyle(element: Element): CSSStyleDeclaration | undefined {
  // Elements outside HTML, SVG and MathML have no style
  return (element as Partial<ElementCSSInlineStyle>).style;
}

/** The inline style that `element` had when it looked like `look` */
function getLookStyle(
  {ownerDocument}: Element,
  look: IElementLook
): CSSStyleDeclaration {
  if (look.style === undefined) {
    look.style = ownerDocument.createElement('div').style;
    look.style.cssText = look.css ?? '';
  }
  return look.style;
}

/** Claims what is different between `look` and the element now */
function claimDifferences(record: IElementRecord, look: IElementLook): void {
  const {element} = record;
  const style = getStyle(element);
  if (style && element.getAttribute('style') !== look.css) {
    record.properties ??= new Set();
    for (const name of findDifferences(getLookStyle(element, look), style)) {
      record.properties.add(name);
    }
  }

  let kept = 0;
  for (const [name, value] of look.attributes) {
    const current = element.getAttribute(name);
    if (current !== null) {
      kept++;
    }
    if (current !== value) {
      (record.attributes ??= new Set()).add(name);
    }
  }
  const count = element.attributes.length;
  if (count - (element.hasAttribute('style') ? 1 : 0) > kept) {
    const known = new Set(look.attributes.map(([name]) => name));
    for (const {name} of element.attributes) {
      if (name !== 'style' && !known.has(name)) {
        (record.attributes ??= new Set()).add(name);
      }
    }
  }
}

function claimTweenVars(
  record: IElementRecord,
  vars: Readonly<Record<string, unknown>>
): void {
  // GSAP also takes the CSS properties in an object of their own
  const groups = getTweenPropertyGroups(
    vars,
    isPlainObject(vars.css) ? vars.css : undefined
  );
  record.properties ??= new Set();
  for (const name of getPropertyNames(groups)) {
    record.properties.add(name);
  }
  if (groups.has('transform')) {
    for (const name of TRANSFORM_NAMES) {
      record.properties.add(name);
    }
  }
  for (const group of groups) {
    if (group.startsWith('attr:') && group !== 'attr:style') {
      (record.attributes ??= new Set()).add(group.slice('attr:'.length));
    }
  }
}

/** The names of the properties that differ between two styles */
function findDifferences(
  first: CSSStyleDeclaration,
  second: CSSStyleDeclaration
): string[] {
  const names = new Set([...Array.from(first), ...Array.from(second)]);
  return Array.from(names).filter(name => {
    const one = readValue(first, name);
    const other = readValue(second, name);
    return one.value !== other.value || one.priority !== other.priority;
  });
}

/**
 * Reads the values when GSAP removes one: it animates a few elements, while
 * there can be thousands inside the selected one.
 */
function createSnapshot({
  element,
  authored,
}: IElementRecord): IElementSnapshot | undefined {
  const style = getStyle(element);
  return (
    style && {
      style,
      getValue: name =>
        // GSAP keeps the origin of an SVG element in its transform attribute
        name === 'transform-origin' && isInsideSvg(element)
          ? undefined
          : readValue(getLookStyle(element, authored), name),
    }
  );
}

function restoreAttributes(record: IElementRecord): void {
  const {element, authored, attributes} = record;
  for (const name of attributes ?? []) {
    const saved = authored.attributes.find(([other]) => other === name);
    if (saved === undefined) {
      element.removeAttribute(name);
    } else if (element.getAttribute(name) !== saved[1]) {
      element.setAttribute(name, saved[1]);
    }
  }
}

function restoreStyle({element, authored, properties}: IElementRecord): void {
  const style = getStyle(element);
  const {css} = authored;
  if (!style || !properties || element.getAttribute('style') === css) {
    return;
  }
  const saved = getLookStyle(element, authored);
  const others = findDifferences(saved, style).some(
    name => !properties.has(name)
  );
  if (others) {
    for (const name of properties) {
      restoreValue(style, name, readValue(saved, name));
    }
  } else if (css === null) {
    // GSAP leaves an empty attribute
    element.removeAttribute('style');
  } else {
    // Not setAttribute, which a Content Security Policy can refuse
    style.cssText = css;
  }
}
