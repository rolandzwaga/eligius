import dashToCamelCase from '@util/dash-to-camel-case.ts';
import {findClosestNames, formatDidYouMean} from '@util/find-closest-names.ts';
import {isPlainObject} from '@util/guards/is-plain-object.ts';
import {childPath} from '@util/json-path.ts';
import {getCssPropertyGroups} from './css-property-groups.ts';

// The linter uses this module too: keep it free of gsap, jquery, operation and
// DOM-touching imports.

/** Tween settings as they are written in a configuration */
type TTweenVars = Record<string, unknown>;

/** A tween var that is refused, and where it is */
export interface ITweenVarsProblem {
  /** Path of the key, such as `to.keyframes[1].onComplete` */
  path: string;
  /** Why it is refused */
  message: string;
}

/** The name of an ease in tween vars, and where it is */
export interface ITweenEase {
  /** Path of the key, such as `to.keyframes[1].ease` */
  path: string;
  /** The name, such as `power2.out` */
  ease: string;
}

/**
 * What a value in the vars is: `frame` is the object under a percentage in
 * `keyframes`, `attrList` the list of `attr` objects in keyframes per property.
 */
type TVarsContext =
  'vars' | 'keyframes' | 'frame' | 'stagger' | 'attr' | 'attrList' | 'value';

/** The tween settings that are not a property to animate */
export const TIMING_KEYS: ReadonlySet<string> = new Set([
  'duration',
  'delay',
  'ease',
  'repeat',
  'repeatDelay',
  'yoyo',
  'easeReverse',
  'yoyoEase',
  'stagger',
  'keyframes',
  'easeEach',
]);

const EASE_KEYS: ReadonlySet<string> = new Set([
  'ease',
  'easeReverse',
  'yoyoEase',
  'easeEach',
]);

const STAGGER_KEYS: ReadonlySet<string> = new Set([
  'each',
  'amount',
  'from',
  'grid',
  'axis',
  'base',
  'ease',
  'repeat',
  'repeatDelay',
  'yoyo',
  'easeReverse',
  'yoyoEase',
]);

/** GSAP's names for parts of the transform (its CSSPlugin) */
const TRANSFORM_ALIASES = [
  'x',
  'y',
  'z',
  'xPercent',
  'yPercent',
  'scale',
  'scaleX',
  'scaleY',
  'rotation',
  'rotationX',
  'rotationY',
  'rotationZ',
  'rotate',
  'rotateX',
  'rotateY',
  'rotateZ',
  'skew',
  'skewX',
  'skewY',
  'translateX',
  'translateY',
  'translateZ',
  'transformOrigin',
  'svgOrigin',
  'smoothOrigin',
  'transformPerspective',
  'force3D',
];

const GSAP_CSS_ALIASES: ReadonlySet<string> = new Set([
  ...TRANSFORM_ALIASES,
  'autoAlpha',
  'alpha',
]);

/** `rotate` and `scale` are aliases and CSS properties at the same time */
const TRANSFORM_KEYS: ReadonlySet<string> = new Set([
  ...TRANSFORM_ALIASES,
  'transform',
  'translate',
]);

const PROTOTYPE_KEYS: ReadonlySet<string> = new Set([
  '__proto__',
  'constructor',
  'prototype',
]);

/** Settings that Eligius controls itself, or that need host code */
const CONTROL_KEYS: ReadonlySet<string> = new Set([
  'paused',
  'lazy',
  'overwrite',
  'immediateRender',
  'runBackwards',
  'startAt',
  'inherit',
  'id',
  'data',
  'callbackScope',
  'repeatRefresh',
  'reversed',
  'scrollTrigger',
  'modifiers',
  'endArray',
]);

const FORBIDDEN_ATTRIBUTES: ReadonlySet<string> = new Set([
  'style',
  'src',
  'srcdoc',
  'href',
  'xlink:href',
  'action',
  'formaction',
  'srcset',
  'poster',
  'data',
]);

/** The numbers that are lengths of time, per context */
const TIME_KEYS: Partial<Record<TVarsContext, ReadonlySet<string>>> = {
  vars: new Set(['duration', 'delay', 'repeatDelay', 'stagger']),
  stagger: new Set(['each', 'amount', 'repeatDelay']),
};

const EVENT_KEY_PATTERN = /^on/i;
const KEYFRAME_PERCENTAGE_PATTERN = /^\d+(\.\d+)?%?$/;
/** The vendor prefixes that browsers also expose in lower camel case */
const LOWER_CASE_PREFIX_PATTERN = /^(?:webkit|moz)(?=[A-Z])/;

const RANDOM_MESSAGE =
  'random values are not allowed, because a position must always give the same picture';
const KEYFRAMES_SHAPE_MESSAGE = 'keyframes must be a list or an object';
const KEYFRAME_SHAPE_MESSAGE = 'a keyframe must be an object with vars';
const KEYFRAME_LIST_MESSAGE =
  "keyframes in an object are either vars under a percentage, such as '50%', or a list of values under a property";
const ATTR_SHAPE_MESSAGE = 'attr must be an object with attribute names';

/**
 * Reports the tween vars that are refused whatever element they animate:
 * unsafe keys and values, settings that Eligius controls itself, random values,
 * impossible times, `keyframes` and `attr` of the wrong shape, and timing
 * settings where GSAP takes them for a property. Looks inside `keyframes`,
 * `stagger` and `attr`.
 *
 * A string that takes the place of an object or a number is not reported,
 * because it can be a property chain that is not resolved yet.
 *
 * @param vars - The value of `from` or `to`
 * @param path - The path of `vars`, which the reported paths start with
 * @returns The problems in the order of the keys; empty when there are none
 */
export function findTweenVarsProblems(
  vars: unknown,
  path: string
): ITweenVarsProblem[] {
  if (!isPlainObject(vars)) {
    return [{path, message: 'tween vars must be a plain object'}];
  }
  const problems: ITweenVarsProblem[] = [];
  collectProblems(vars, path, 'vars', problems, new Set());
  return problems;
}

/** What is known of the place of a tween, for {@link findTweenProblems} */
export interface ITweenCheckOptions {
  /** True when the action of the tween has no end */
  needsDuration?: boolean;
  /** Whether a value is only known at run time, such as a property chain */
  isUnknown?: (value: unknown) => boolean;
}

/**
 * Reports everything in the settings of one `tween` that is refused whatever
 * element it animates: the vars ({@link findTweenVarsProblems}), timing
 * settings in `from` when there is a `to`, and a missing `duration`.
 *
 * @param data - The `from` and `to` of the operation data
 * @param options
 * @returns The problems, each with a path that starts with `from` or `to`
 */
export function findTweenProblems(
  data: {from?: unknown; to?: unknown},
  {needsDuration = false, isUnknown = () => false}: ITweenCheckOptions = {}
): ITweenVarsProblem[] {
  const problems = (['from', 'to'] as const)
    .filter(key => data[key] !== undefined && !isUnknown(data[key]))
    .flatMap(key => findTweenVarsProblems(data[key], key));
  if (data.to !== undefined) {
    problems.push(...findMisplacedTiming(data.from));
  }
  const timingKey = data.to === undefined ? 'from' : 'to';
  const timing = data[timingKey];
  if (
    needsDuration &&
    isPlainObject(timing) &&
    !hasOwnDuration(timing) &&
    !mayHoldDurations(timing.keyframes)
  ) {
    problems.push({
      path: timingKey,
      message: `the action has no end, so the tween needs a ${timingKey}.duration in seconds`,
    });
  }
  return problems;
}

/** A string can be a property chain to keyframes that have durations */
function mayHoldDurations(keyframes: unknown): boolean {
  return (
    typeof keyframes === 'string' ||
    (Array.isArray(keyframes) &&
      keyframes.some(frame => typeof frame === 'string'))
  );
}

/**
 * Checks tween vars against the elements they will animate and returns a copy
 * that GSAP may change.
 *
 * Only timing settings, GSAP's CSS aliases, CSS variables, `attr` and CSS
 * properties that every element knows are kept. Any other key would make GSAP
 * write to, or call, the member of the element with that name, so a key that is
 * a member throws. A key that is nothing at all is dropped, with one warning
 * per key.
 *
 * @param vars - The value of `from` or `to`, with its property chains resolved
 * @param elements - The elements that will be animated
 * @param path - The path of `vars`, which every message starts with
 * @returns A deep copy without the dropped keys
 * @throws Error for the first var that is refused, naming its path
 */
export function assertTweenVars(
  vars: unknown,
  elements: readonly Element[],
  path: string
): Record<string, unknown> {
  const [problem] = findTweenVarsProblems(vars, path);
  if (problem) {
    throw refusal(problem.path, problem.message);
  }
  return copyVars(vars as TTweenVars, path, {elements, warned: new Set()});
}

/**
 * Returns the properties that a tween writes, so that two tweens on one element
 * can be compared. Everything that ends up in the CSS transform is `transform`,
 * `autoAlpha` is `opacity` and `visibility`, an attribute is `attr:<name>`, a
 * dashed CSS name counts as its camel-cased form without a vendor prefix, and a
 * shorthand such as `margin` counts as each of its longhands.
 *
 * @param from - The vars to animate from, if any
 * @param to - The vars to animate to, if any
 * @returns The names of the property groups
 */
export function getTweenPropertyGroups(
  from: Readonly<Record<string, unknown>> | undefined,
  to: Readonly<Record<string, unknown>> | undefined
): Set<string> {
  const groups = new Set<string>();
  for (const vars of [from, to]) {
    if (vars) {
      addVarsGroups(vars, groups);
    }
  }
  return groups;
}

/**
 * Lists the names of the eases in tween vars, including those inside
 * `keyframes` and `stagger`, so they can be looked up before GSAP silently
 * replaces an unknown one.
 *
 * @param vars - Vars that were checked with {@link assertTweenVars}
 * @param path - The path of `vars`, which the paths start with
 * @returns The eases in the order of the keys
 */
export function findTweenEases(
  vars: Readonly<Record<string, unknown>>,
  path: string
): ITweenEase[] {
  const eases: ITweenEase[] = [];
  collectEases(vars, path, eases);
  return eases;
}

/**
 * Lists the timing settings in `from` vars that GSAP would ignore, because
 * there are `to` vars as well.
 *
 * @param from - The value of `from` of a tween that also has `to`
 * @returns One problem per setting, with a path that starts with `from`
 */
export function findMisplacedTiming(from: unknown): ITweenVarsProblem[] {
  if (!isPlainObject(from)) {
    return [];
  }
  return Object.keys(from)
    .filter(key => TIMING_KEYS.has(key))
    .map(key => ({
      path: childPath('from', key),
      message: "with both 'from' and 'to', the timing settings belong in 'to'",
    }));
}

/**
 * Whether tween vars say themselves how long they last: with a `duration`, or
 * with a list of keyframes in which at least one has a `duration`. GSAP adds
 * such keyframes up, and one without a `duration` lasts its default 0.5 s.
 *
 * @param vars - The vars that hold the timing
 */
export function hasOwnDuration(
  vars: Readonly<Record<string, unknown>>
): boolean {
  const {duration, keyframes} = vars;
  return (
    duration != null ||
    (Array.isArray(keyframes) &&
      keyframes.some(
        (frame: unknown) => isPlainObject(frame) && frame.duration != null
      ))
  );
}

function collectEases(
  vars: Readonly<TTweenVars>,
  path: string,
  eases: ITweenEase[]
): void {
  for (const [key, value] of Object.entries(vars)) {
    const keyPath = childPath(path, key);
    if (EASE_KEYS.has(key)) {
      if (typeof value === 'string') {
        eases.push({path: keyPath, ease: value});
      }
    } else if (key === 'keyframes' && Array.isArray(value)) {
      value.forEach((frame: unknown, index) => {
        if (isPlainObject(frame)) {
          collectEases(frame, childPath(keyPath, index), eases);
        }
      });
    } else if (key !== 'attr' && isPlainObject(value)) {
      // stagger, keyframes, or the vars of one keyframe
      collectEases(value, keyPath, eases);
    }
  }
}

function collectProblems(
  value: unknown,
  path: string,
  context: TVarsContext,
  problems: ITweenVarsProblem[],
  ancestors: Set<object>
): void {
  const message =
    describeValueProblem(value, ancestors) ??
    describeShapeProblem(value, context);
  if (message) {
    problems.push({path, message});
    return;
  }
  if (value === null || typeof value !== 'object') {
    return;
  }

  ancestors.add(value);
  if (Array.isArray(value)) {
    const itemContext = getItemContext(context);
    // Not forEach, which skips the holes of a sparse array
    for (let i = 0; i < value.length; i++) {
      collectProblems(
        value[i],
        childPath(path, i),
        itemContext,
        problems,
        ancestors
      );
    }
  } else {
    for (const [key, child] of Object.entries(value)) {
      const keyPath = childPath(path, key);
      const keyMessage = describeKeyProblem(key, child, context);
      if (keyMessage) {
        problems.push({path: keyPath, message: keyMessage});
      } else {
        collectProblems(
          child,
          keyPath,
          getChildContext(key, child, context),
          problems,
          ancestors
        );
      }
    }
  }
  ancestors.delete(value);
}

function describeValueProblem(
  value: unknown,
  ancestors: ReadonlySet<object>
): string | undefined {
  switch (typeof value) {
    case 'string':
      return value.includes('random(') ? RANDOM_MESSAGE : undefined;
    case 'number':
      return Number.isFinite(value)
        ? undefined
        : `must be a finite number, not ${value}`;
    case 'boolean':
      return undefined;
    case 'object':
      if (value === null) {
        return undefined;
      }
      if (ancestors.has(value)) {
        return 'tween vars must not contain themselves';
      }
      return Array.isArray(value) || isPlainObject(value)
        ? undefined
        : 'only plain JSON data is allowed';
    default:
      return `only plain JSON data is allowed, not ${typeof value}`;
  }
}

/**
 * A string is never reported: it can be a property chain that is not resolved
 * yet.
 */
function describeShapeProblem(
  value: unknown,
  context: TVarsContext
): string | undefined {
  if (typeof value === 'string') {
    return undefined;
  }
  switch (context) {
    case 'vars':
      // `from` and `to` themselves were checked before
      return isPlainObject(value) ? undefined : KEYFRAME_SHAPE_MESSAGE;
    case 'keyframes':
      return Array.isArray(value) || isPlainObject(value)
        ? undefined
        : KEYFRAMES_SHAPE_MESSAGE;
    case 'attr':
      return isPlainObject(value) ? undefined : ATTR_SHAPE_MESSAGE;
    case 'attrList':
      return Array.isArray(value) ? undefined : KEYFRAME_LIST_MESSAGE;
    case 'frame':
    case 'stagger':
    case 'value':
      return undefined;
  }
}

function describeKeyProblem(
  key: string,
  value: unknown,
  context: TVarsContext
): string | undefined {
  if (PROTOTYPE_KEYS.has(key)) {
    return 'this key is not allowed, because it could change a prototype';
  }
  if (EVENT_KEY_PATTERN.test(key)) {
    return 'callbacks and event handlers are not allowed in tween vars';
  }
  if (key === 'cssText') {
    return 'cssText is not allowed, because it replaces the whole inline style; animate single CSS properties';
  }
  if (context === 'attr') {
    return FORBIDDEN_ATTRIBUTES.has(key.trim().toLowerCase())
      ? 'this attribute is not allowed, because it can load content or run script'
      : undefined;
  }
  if (context === 'value') {
    return undefined;
  }
  if (CONTROL_KEYS.has(key)) {
    return 'this GSAP setting is not available, because the engine position drives the tween';
  }
  if (
    // GSAP takes any other setting here for a property to animate
    (context === 'keyframes' || context === 'frame') &&
    TIMING_KEYS.has(key) &&
    key !== 'ease' &&
    !(context === 'keyframes' && key === 'easeEach')
  ) {
    return 'this setting is not allowed at this place';
  }
  if (
    context === 'keyframes' &&
    // Refused for every element; whether another key is a property depends on
    // the element
    (key.startsWith('--') || GSAP_CSS_ALIASES.has(key)) &&
    !Array.isArray(value) &&
    typeof value !== 'string'
  ) {
    return KEYFRAME_LIST_MESSAGE;
  }
  if (context === 'stagger' && key === 'from' && value === 'random') {
    return RANDOM_MESSAGE;
  }
  if (
    TIME_KEYS[context]?.has(key) &&
    typeof value === 'number' &&
    !(value >= 0 && Number.isFinite(value))
  ) {
    return `must be a finite number of seconds that is not negative, not ${value}`;
  }
  return undefined;
}

function getChildContext(
  key: string,
  value: unknown,
  context: TVarsContext
): TVarsContext {
  switch (context) {
    case 'vars':
      return key === 'attr' || key === 'keyframes' || key === 'stagger'
        ? key
        : 'value';
    case 'frame':
      return key === 'attr' ? 'attr' : 'value';
    case 'keyframes':
      if (key === 'attr') {
        return 'attrList';
      }
      return isPlainObject(value) ? 'frame' : 'value';
    case 'stagger':
    case 'attr':
    case 'attrList':
    case 'value':
      return 'value';
  }
}

function getItemContext(context: TVarsContext): TVarsContext {
  switch (context) {
    case 'keyframes':
      return 'vars';
    case 'attrList':
      return 'attr';
    default:
      return 'value';
  }
}

interface ICopyContext {
  elements: readonly Element[];
  /** The unknown keys that were reported already */
  warned: Set<string>;
}

function copyVars(
  vars: TTweenVars,
  path: string,
  context: ICopyContext
): TTweenVars {
  const copy: TTweenVars = {};
  for (const [key, value] of Object.entries(vars)) {
    const keyPath = childPath(path, key);
    if (key === 'keyframes') {
      copy[key] = copyKeyframes(value, keyPath, context);
    } else if (key === 'stagger') {
      copy[key] = copyStagger(value, keyPath, context);
    } else if (TIMING_KEYS.has(key)) {
      copy[key] = copyData(value);
    } else if (isAnimatable(key, keyPath, context)) {
      copy[normalizePrefix(key)] = copyPropertyValue(key, value, keyPath);
    }
  }
  return copy;
}

/**
 * Copies a list of vars, or an object that holds vars per percentage and lists
 * of values per property. GSAP reads the entries of any other value as vars,
 * so it must not get past this check.
 */
function copyKeyframes(
  keyframes: unknown,
  path: string,
  context: ICopyContext
): unknown {
  if (Array.isArray(keyframes)) {
    return keyframes.map((frame: unknown, index) => {
      const framePath = childPath(path, index);
      if (!isPlainObject(frame)) {
        throw refusal(framePath, KEYFRAME_SHAPE_MESSAGE);
      }
      return copyVars(frame, framePath, context);
    });
  }
  if (!isPlainObject(keyframes)) {
    throw refusal(path, KEYFRAMES_SHAPE_MESSAGE);
  }

  const copy: TTweenVars = {};
  for (const [key, value] of Object.entries(keyframes)) {
    const keyPath = childPath(path, key);
    if (key === 'ease' || key === 'easeEach') {
      copy[key] = copyData(value);
    } else if (KEYFRAME_PERCENTAGE_PATTERN.test(key) && isPlainObject(value)) {
      copy[key] = copyVars(value, keyPath, context);
    } else if (isAnimatable(key, keyPath, context)) {
      if (!Array.isArray(value)) {
        throw refusal(keyPath, KEYFRAME_LIST_MESSAGE);
      }
      copy[normalizePrefix(key)] = value.map((item: unknown, index) =>
        copyPropertyValue(key, item, childPath(keyPath, index))
      );
    }
  }
  return copy;
}

function copyStagger(
  stagger: unknown,
  path: string,
  context: ICopyContext
): unknown {
  if (!isPlainObject(stagger)) {
    return copyData(stagger);
  }
  const copy: TTweenVars = {};
  for (const [key, value] of Object.entries(stagger)) {
    if (STAGGER_KEYS.has(key)) {
      copy[key] = copyData(value);
    } else {
      warnUnknownKey(key, childPath(path, key), [...STAGGER_KEYS], context);
    }
  }
  return copy;
}

function copyPropertyValue(key: string, value: unknown, path: string): unknown {
  if (key === 'attr' && !isPlainObject(value)) {
    throw refusal(path, ATTR_SHAPE_MESSAGE);
  }
  return copyData(value);
}

/**
 * GSAP cannot remove `webkitFilter` when it reverts: it turns the name into
 * `webkit-filter`. `WebkitFilter` becomes `-webkit-filter`.
 */
function normalizePrefix(key: string): string {
  return LOWER_CASE_PREFIX_PATTERN.test(key)
    ? key[0].toUpperCase() + key.slice(1)
    : key;
}

/** Copies checked data, which is JSON without cycles or prototype keys */
function copyData(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(copyData);
  }
  if (isPlainObject(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => [key, copyData(child)])
    );
  }
  return value;
}

/**
 * Whether GSAP may animate the key on every element. Warns once about a key
 * that means nothing.
 *
 * @throws Error when the key is a member of an element
 */
function isAnimatable(
  key: string,
  path: string,
  context: ICopyContext
): boolean {
  const {elements} = context;
  if (
    key === 'attr' ||
    key.startsWith('--') ||
    GSAP_CSS_ALIASES.has(key) ||
    elements.every(element => isCssProperty(element, key))
  ) {
    return true;
  }
  if (elements.some(element => key in element)) {
    throw refusal(
      path,
      `tween vars animate CSS properties, CSS variables and attributes only, and '${key}' is a member of the element. Use attr for an attribute.`
    );
  }
  warnUnknownKey(key, path, getAnimatableNames(elements), context);
  return false;
}

function warnUnknownKey(
  key: string,
  path: string,
  knownNames: readonly string[],
  {warned}: ICopyContext
): void {
  if (warned.has(key)) {
    return;
  }
  warned.add(key);
  const suggestion = formatDidYouMean(findClosestNames(key, knownNames));
  console.warn(
    `${path}: '${key}' is unknown and is skipped.${suggestion ? ` ${suggestion}` : ''}`
  );
}

function getStyle(element: Element): Record<string, unknown> | undefined {
  // Elements outside HTML, SVG and MathML have no style
  return (element as Partial<ElementCSSInlineStyle>).style as
    | Record<string, unknown>
    | undefined;
}

function isCssProperty(element: Element, key: string): boolean {
  // An index gives the name of a property that is set, which is a string too
  return typeof getStyle(element)?.[key] === 'string' && !/^\d/.test(key);
}

function getAnimatableNames(elements: readonly Element[]): string[] {
  const names = new Set([...TIMING_KEYS, ...GSAP_CSS_ALIASES, 'attr']);
  const [first] = elements;
  if (first) {
    // for...in, because browsers define the properties on the prototype
    for (const name in getStyle(first)) {
      if (
        name !== 'cssText' &&
        !name.includes('-') &&
        elements.every(element => isCssProperty(element, name))
      ) {
        names.add(name);
      }
    }
  }
  return [...names];
}

function addVarsGroups(vars: Readonly<TTweenVars>, groups: Set<string>): void {
  for (const [key, value] of Object.entries(vars)) {
    if (key === 'keyframes') {
      addKeyframesGroups(value, groups);
    } else if (!TIMING_KEYS.has(key)) {
      addPropertyGroups(key, value, groups);
    }
  }
}

function addKeyframesGroups(keyframes: unknown, groups: Set<string>): void {
  if (Array.isArray(keyframes)) {
    for (const frame of keyframes) {
      if (isPlainObject(frame)) {
        addVarsGroups(frame, groups);
      }
    }
  } else if (isPlainObject(keyframes)) {
    for (const [key, value] of Object.entries(keyframes)) {
      if (isPlainObject(value)) {
        addVarsGroups(value, groups);
      } else if (!TIMING_KEYS.has(key)) {
        addPropertyGroups(key, value, groups);
      }
    }
  }
}

function addPropertyGroups(
  key: string,
  value: unknown,
  groups: Set<string>
): void {
  if (key === 'attr') {
    // Keyframes per property hold a list of attribute objects
    for (const attributes of Array.isArray(value) ? value : [value]) {
      if (isPlainObject(attributes)) {
        for (const name of Object.keys(attributes)) {
          groups.add(`attr:${name}`);
        }
      }
    }
    return;
  }
  if (key.startsWith('--')) {
    // CSS variables are case-sensitive and keep their dashes
    groups.add(key);
    return;
  }
  const property = dashToCamelCase(key).replace(
    /^(?:[Ww]ebkit|[Mm]oz|[Mm]s)([A-Z])/,
    (_match, first: string) => first.toLowerCase()
  );
  if (TRANSFORM_KEYS.has(property)) {
    groups.add('transform');
  } else if (property === 'autoAlpha') {
    groups.add('opacity').add('visibility');
  } else if (property === 'alpha') {
    groups.add('opacity');
  } else {
    for (const longhand of getCssPropertyGroups(property)) {
      groups.add(longhand);
    }
  }
}

function refusal(path: string, message: string): Error {
  return new Error(`${path}: ${message}`);
}
