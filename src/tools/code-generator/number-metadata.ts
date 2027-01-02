import type {
  TElementMetadata,
  TNumberMetadata,
  TUnit,
} from '@operation/metadata/types.ts';

/** The text of a tag such as `@unit=seconds`, by the name of the tag */
export type TTags = ReadonlyMap<string, string>;

const UNITS: readonly TUnit[] = [
  'milliseconds',
  'seconds',
  'pixels',
  'timestamp',
  'none',
];

const OUTCOMES = ['throws', 'nothing', 'another value'] as const;

export const toTags = (
  tags: readonly (readonly [name: string, text: string | undefined])[]
): TTags =>
  new Map(
    tags.map(([name, text = '']) => [name, text.replace(/^\s*=/, '').trim()])
  );

/**
 * What the tags of a number say: `@unit`, the limits `@atLeast`, `@atMost` and
 * `@above`, and `@otherwise` for what happens outside them.
 * (`@minimum` and `@maximum` would end up in the JSON schema.)
 *
 * @param tags
 * @param name - The name of the property, for the messages
 * @throws When there is no `@unit`, so that no number is forgotten, when a
 * tag has a value that it cannot have, or when limits have no `@otherwise`
 */
export function getNumberMetadata(tags: TTags, name: string): TNumberMetadata {
  const unit = UNITS.find(each => each === tags.get('unit'));
  if (!unit) {
    throw new Error(
      `'${name}' can be a number, so it needs a tag @unit=<unit> with one of: ${UNITS.join(', ')}`
    );
  }
  const limit = (key: keyof TNumberMetadata, tag: string) => {
    const text = tags.get(tag);
    if (text === undefined) {
      return {};
    }
    const value = Number(text);
    if (text === '' || !Number.isFinite(value)) {
      throw new Error(`@${tag}=${text} of '${name}' is not a number`);
    }
    return {[key]: value};
  };
  const limits = {
    ...limit('minimum', 'atLeast'),
    ...limit('maximum', 'atMost'),
    ...limit('above', 'above'),
  };
  if (Object.keys(limits).length === 0) {
    return {unit};
  }
  const otherwise = OUTCOMES.find(each => each === tags.get('otherwise'));
  if (!otherwise) {
    throw new Error(
      `The limits of '${name}' need a tag @otherwise=<what happens> with one of: ${OUTCOMES.join(', ')}`
    );
  }
  return {unit, ...limits, otherwise};
}

/**
 * The kind of element that the tags of `selectedElement` ask for: `@element`
 * with a CSS selector, and `@otherwise` with what happens with another one.
 *
 * @throws When one of the two tags is missing or wrong
 */
export function getElementMetadata(tags: TTags): TElementMetadata | undefined {
  const selector = tags.get('element');
  const otherwise = tags.get('otherwise');
  if (selector === undefined && otherwise === undefined) {
    return undefined;
  }
  if (!selector || (otherwise !== 'throws' && otherwise !== 'nothing')) {
    throw new Error(
      `An element needs the tags @element=<selector> and @otherwise=throws or @otherwise=nothing`
    );
  }
  return {selector, otherwise};
}
