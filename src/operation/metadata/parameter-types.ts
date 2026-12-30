import type {TParameterTypeName} from './types.ts';

/**
 * Every parameter type the operation and controller metadata may use. The
 * metadata generator fails on a type name that is not in this list.
 *
 * `RegExp` and the DOM node types (`Element`, `Text`, `Comment`, `Document`,
 * `DocumentFragment`) are the names the generator emits for `string | RegExp`
 * and `string | JQuery.Node` properties.
 *
 * Kept out of `types.ts`: the generated metadata index re-exports `types.ts`
 * into the `metadata` namespace, whose consumers expect only metadata
 * functions there.
 */
export const PARAMETER_TYPES = [
  'ParameterType:htmlElementName',
  'ParameterType:className',
  'ParameterType:selector',
  'ParameterType:string',
  'ParameterType:number',
  'ParameterType:object',
  'ParameterType:boolean',
  'ParameterType:array',
  'ParameterType:eventTopic',
  'ParameterType:eventName',
  'ParameterType:systemName',
  'ParameterType:actionName',
  'ParameterType:controllerName',
  'ParameterType:dimensions',
  'ParameterType:dimensionsModifier',
  'ParameterType:url',
  'ParameterType:htmlContent',
  'ParameterType:labelId',
  'ParameterType:ImagePath',
  'ParameterType:QuadrantPosition',
  'ParameterType:jQuery',
  'ParameterType:expression',
  'ParameterType:mathfunction',
  'ParameterType:cssProperties',
  'ParameterType:function',
  'ParameterType:Date',
  'ParameterType:languagecode',
  'ParameterType:RegExp',
  'ParameterType:Element',
  'ParameterType:Text',
  'ParameterType:Comment',
  'ParameterType:Document',
  'ParameterType:DocumentFragment',
] as const;

/** The JSON types a parameter type can have */
export type TParameterJsonType =
  'string' | 'number' | 'boolean' | 'object' | 'array';

/**
 * Maps the `ParameterType` names used in `@type=ParameterType:<name>` tags to
 * the JSON type a configuration writes them in. ParameterTypes are editor hints, several of them share one
 * JSON type.
 */
export const PARAMETER_JSON_TYPES: Readonly<
  Record<TParameterTypeName, TParameterJsonType>
> = {
  // String-like types
  htmlElementName: 'string',
  className: 'string',
  selector: 'string',
  string: 'string',
  eventTopic: 'string',
  eventName: 'string',
  systemName: 'string',
  actionName: 'string',
  controllerName: 'string',
  url: 'string',
  htmlContent: 'string',
  labelId: 'string',
  ImagePath: 'string',
  QuadrantPosition: 'string',
  expression: 'string',
  mathfunction: 'string',
  languagecode: 'string',
  // Primitive types
  number: 'number',
  boolean: 'boolean',
  // Complex types
  object: 'object',
  array: 'array',
  dimensions: 'object',
  dimensionsModifier: 'string',
  jQuery: 'object',
  cssProperties: 'object',
  function: 'string', // Functions are typically passed as strings in JSON config
  Date: 'string', // Dates are typically passed as ISO strings in JSON config
  // Runtime values: JSON can't hold them literally, they arrive through the
  // operation data of an earlier operation
  RegExp: 'object',
  Element: 'object',
  Text: 'object',
  Comment: 'object',
  Document: 'object',
  DocumentFragment: 'object',
};
