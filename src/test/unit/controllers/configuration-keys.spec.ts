import * as controllers from '@controllers/index.ts';
import * as controllerMetadata from '@controllers/metadata/index.ts';
import type {IControllerMetadata} from '@controllers/metadata/types.ts';
import {describe, expect, test} from 'vitest';

type TControllerWithKeys = {configurationKeys?: unknown};

const metadataByName = controllerMetadata as unknown as Record<
  string,
  (() => IControllerMetadata<Record<string, unknown>>) | undefined
>;

const controllerEntries = Object.entries(
  controllers as unknown as Record<string, TControllerWithKeys>
);

function metadataOf(
  name: string
): IControllerMetadata<Record<string, unknown>> {
  const factory = metadataByName[name];
  if (!factory) {
    throw new Error(`No generated metadata for ${name}`);
  }
  return factory();
}

/**
 * The generator reads only an interface's own properties, so the metadata of
 * LottieController lists `url` and `target` only; its list is checked against
 * a literal instead.
 */
const LOTTIE_CONFIGURATION_KEYS = [
  'url',
  'target',
  'renderer',
  'loop',
  'autoplay',
  'animationData',
  'json',
  'labelIds',
  'viewBox',
  'iefallback',
];

describe('controller configurationKeys', () => {
  test('given the controllers barrel, then it exports at least one controller class', () => {
    expect(controllerEntries.length).toBeGreaterThan(0);
  });

  test('given the controllers barrel and the generated metadata, then RoutingController is in neither', () => {
    expect(Object.keys(controllers)).not.toContain('RoutingController');
    expect(Object.keys(controllerMetadata)).not.toContain('RoutingController');
  });

  test.each(controllerEntries)(
    'given %s, then it declares configurationKeys as an array of strings',
    (_name, controllerClass) => {
      expect(Array.isArray(controllerClass.configurationKeys)).toBe(true);
      expect(
        (controllerClass.configurationKeys as unknown[]).filter(
          key => typeof key !== 'string'
        )
      ).toEqual([]);
    }
  );

  test.each(controllerEntries)(
    'given %s, then none of its configurationKeys is a dependent property of its metadata',
    (name, controllerClass) => {
      const dependent = (metadataOf(name).dependentProperties ??
        []) as string[];
      const keys = controllerClass.configurationKeys as string[];

      expect(keys.filter(key => dependent.includes(key))).toEqual([]);
    }
  );

  test.each(controllerEntries.filter(([name]) => name !== 'LottieController'))(
    'given %s, then its configurationKeys equal its generated metadata property names',
    (name, controllerClass) => {
      const propertyNames = Object.keys(metadataOf(name).properties ?? {});

      expect([...(controllerClass.configurationKeys as string[])]).toEqual(
        propertyNames
      );
    }
  );

  test('given LottieController, then its generated metadata property names are a subset of configurationKeys and configurationKeys equals the full option list', () => {
    const keys = [
      ...((controllers.LottieController as TControllerWithKeys)
        .configurationKeys as string[]),
    ];
    const propertyNames = Object.keys(
      controllerMetadata.LottieController().properties ?? {}
    );

    expect(propertyNames.length).toBeGreaterThan(0);
    expect(propertyNames.filter(key => !keys.includes(key))).toEqual([]);
    expect(keys).toEqual(LOTTIE_CONFIGURATION_KEYS);
  });
});
