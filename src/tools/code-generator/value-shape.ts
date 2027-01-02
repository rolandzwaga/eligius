import type {TFieldShape, TValueShape} from '@operation/metadata/types.ts';
import {
  type Node,
  type PropertySignature,
  type Symbol as TMorphSymbol,
  type Type,
  ts,
} from 'ts-morph';
import {getNumberMetadata, toTags} from './number-metadata.ts';

/**
 * The name of the interface that a `@shape=<name>` tag refers to describes what
 * is known of an object that may have any other key as well, such as the
 * settings among the vars of a `tween`.
 */
const SHAPE_TAG = 'shape';

/**
 * What is known of the fields of an object, or of the items of a list, that the
 * property takes or gives; `any` when it can be any value. Undefined when that is
 * no more than its type says.
 *
 * @param property
 * @returns
 * @throws When a `@shape` tag names an interface that is not in the same file
 */
export function getShapeFromProperty(
  property: PropertySignature
): TValueShape | undefined {
  const tags = property.getJsDocs().flatMap(doc => doc.getTags());
  const named = tags
    .find(tag => tag.getTagName() === SHAPE_TAG)
    ?.getCommentText()
    ?.replace(/^=/, '')
    .trim();
  if (named) {
    const shape = property.getSourceFile().getInterfaceOrThrow(named).getType();
    return toShape(shape, property, []);
  }
  // The metadata calls it an object, while it can be a text or a number too.
  // A `@type` tag says more than that.
  const type = property.getType();
  if (type.isAny() || type.isUnknown()) {
    return tags.some(tag => tag.getTagName() === 'type') ? undefined : 'any';
  }
  const shape = toShape(type, property, []);
  return typeof shape === 'object' &&
    !('anyOf' in shape) &&
    !('values' in shape)
    ? shape
    : undefined;
}

function toShape(
  type: Type,
  location: Node,
  parents: readonly Type[]
): TValueShape | undefined {
  if (parents.includes(type)) {
    return undefined;
  }
  const of = (part: Type) => toShape(part, location, [...parents, type]);

  if (type.isBoolean() || type.isBooleanLiteral()) {
    return 'boolean';
  }
  if (type.isStringLiteral() || type.isNumberLiteral()) {
    return {values: [type.getLiteralValueOrThrow() as string | number]};
  }
  if (type.isString() || type.isTemplateLiteral()) {
    return 'string';
  }
  if (type.isNumber()) {
    return 'number';
  }
  if (type.isUnion()) {
    return toUnionShape(type, of);
  }
  const item = type.getArrayElementType();
  if (item) {
    const items = of(item);
    return items && {items};
  }
  return type.isObject() ? toObjectShape(type, location, of) : undefined;
}

function toUnionShape(
  type: Type,
  of: (part: Type) => TValueShape | undefined
): TValueShape | undefined {
  const isWritten = (part: Type) =>
    !part.isUndefined() && !part.isNull() && !isRuntimeOnly(part);
  const shapes = type.getUnionTypes().filter(isWritten).map(of);
  // One that is not known can be anything
  if (shapes.length === 0 || shapes.includes(undefined)) {
    return undefined;
  }
  const known = shapes as TValueShape[];
  const values = known.flatMap(shape =>
    typeof shape === 'object' && 'values' in shape ? [...shape.values] : []
  );
  const others = known.filter(
    shape => !(typeof shape === 'object' && 'values' in shape)
  );
  const each = [
    ...(values.length > 0 ? [{values}] : []),
    ...new Map(others.map(shape => [JSON.stringify(shape), shape])).values(),
  ];
  return each.length === 1 ? each[0] : {anyOf: each};
}

const numberOf = (property: TMorphSymbol) =>
  getNumberMetadata(
    toTags(
      property
        .getJsDocTags()
        .map(tag => [tag.getName(), ts.displayPartsToString(tag.getText())])
    ),
    property.getName()
  );

/** A class instance or a function: a configuration cannot have one */
const isRuntimeOnly = (type: Type): boolean =>
  type.isObject() &&
  !type.isArray() &&
  (type.getCallSignatures().length > 0 ||
    type
      .getProperties()
      .some(
        property =>
          property.getDeclarations().some(isMethod) ||
          property.getName().startsWith('__@')
      ));

const isMethod = (node: Node): boolean =>
  node.getKindName() === 'MethodSignature' ||
  node.getKindName() === 'MethodDeclaration';

function toObjectShape(
  type: Type,
  location: Node,
  of: (part: Type) => TValueShape | undefined
): TValueShape | undefined {
  if (isRuntimeOnly(type)) {
    return undefined;
  }
  const index = type.getStringIndexType();
  const properties = type.getProperties();
  if (properties.length === 0) {
    const values = index && of(index);
    return values && {valuesOf: values};
  }
  const fields = Object.fromEntries(
    properties.map(property => {
      const shape = of(property.getTypeAtLocation(location)) ?? 'any';
      const field: TFieldShape = {
        shape,
        ...(property.isOptional() && {optional: true}),
        ...(shape === 'number' && {number: numberOf(property)}),
      };
      return [property.getName(), field];
    })
  );
  return index ? {fields, open: true} : {fields};
}
