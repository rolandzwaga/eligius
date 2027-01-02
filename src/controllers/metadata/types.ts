import type {
  TElementMetadata,
  TPropertyMetadata,
} from '@operation/metadata/types.ts';

export type IControllerMetadata<T> = {
  description: string;
  dependentProperties?: (keyof T)[];
  /** The kind of element it needs; left out when any will do */
  element?: TElementMetadata;
  properties?: Partial<Record<keyof T, TPropertyMetadata>>;
};
