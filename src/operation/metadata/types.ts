import type {PARAMETER_TYPES} from './parameter-types.ts';

export type THasRequired = {
  required?: boolean;
};

export type THasErased = {
  erased?: boolean;
};

export type THasDescription = {
  description?: string;
};

/**
 * What is in a value of a configuration: in the object or the list that an
 * operation takes, or that it leaves in the operation data.
 *
 * - `values`: one of these texts or numbers
 * - `fields`: an object with these fields; with `open` it may have others too
 * - `valuesOf`: an object with any names, of which each value has this shape
 * - `items`: a list, of which each item has this shape
 * - `anyOf`: one of these
 */
export type TValueShape =
  | 'any'
  | 'string'
  | 'number'
  | 'boolean'
  | {readonly values: readonly (string | number)[]}
  | {
      readonly fields: Readonly<Record<string, TFieldShape>>;
      readonly open?: true;
    }
  | {readonly valuesOf: TValueShape}
  | {readonly items: TValueShape}
  | {readonly anyOf: readonly TValueShape[]};

export type TFieldShape = {
  readonly shape: TValueShape;
  readonly optional?: true;
};

export type THasShape = {
  /** What is in the object or the list, when the types of Eligius say it */
  shape?: TValueShape;
};

export type TComplexPropertyMetadata = {
  type: TConstantParametersTypes[] | TParameterTypes | TParameterTypesDelimited;
  defaultValue?: unknown;
} & THasRequired &
  THasErased &
  THasDescription &
  THasShape;

export type TArrayProperyMetadata = {
  type: 'ParameterType:array';
  itemType: TParameterTypes;
} & THasRequired &
  THasErased &
  THasDescription &
  THasShape;

export type TConstantParametersTypes = {
  value: string;
  default?: boolean;
} & THasDescription;

export type TPropertyMetadata =
  TComplexPropertyMetadata | TArrayProperyMetadata | TParameterTypes;

export type TPropertiesMetadata<T> = {[P in keyof T]?: TPropertyMetadata};

export interface IOperationMetadata<T> {
  category: TOperationCategory;
  description: string;
  dependentProperties?: (keyof T)[];
  properties?: TPropertiesMetadata<T>;
  outputProperties?: TPropertiesMetadata<T>;
}

export type TParameterTypesDelimited =
  `${TParameterTypes}` | `${TParameterTypes}|${string}`;

export type TParameterTypes = (typeof PARAMETER_TYPES)[number];

/**
 * A parameter type without its `ParameterType:` prefix, e.g. `className`.
 */
export type TParameterTypeName =
  TParameterTypes extends `ParameterType:${infer Name}` ? Name : never;

export type TOperationCategory =
  | 'DOM' //DOM manipulation and element operations
  | 'Controller' //Controller lifecycle management
  | 'Data' //Data storage, operation data, and global state
  | 'Control Flow' //Conditionals, loops, and flow control
  | 'Animation' //CSS and jQuery animations
  | 'Form' //Form field manipulation and validation
  | 'Scroll' //Viewport scrolling operations
  | 'Focus' //Focus management
  | 'Array' //Array transformations and queries
  | 'String' //String manipulation
  | 'Text' //Text content operations
  | 'Date' //Date comparison and formatting
  | 'HTTP' //HTTP requests (POST, PUT, DELETE)
  | 'Action' //Action lifecycle operations
  | 'Utility' //Logging, math, events, and miscellaneous
  | 'Accessibility' //Screen reader announcements
  | 'Messages'; //Messages between presentations
