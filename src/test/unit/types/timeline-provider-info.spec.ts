import type {
  IContainerProvider,
  IPlaylist,
  IPositionSource,
} from '@timelineproviders/types.ts';
import {describe, expectTypeOf, test} from 'vitest';
import type {ITimelineProviderInfo} from '@/types.ts';

// ITimelineProviderInfo is public: a position source is required, the
// container provider and playlist are optional. The engine and the factory are
// tested against their behaviour elsewhere; these checks only pin the shape and
// run in `npm run typecheck`.
describe('ITimelineProviderInfo', () => {
  test('given only a position source, then it is a complete provider info', () => {
    expectTypeOf<{
      positionSource: IPositionSource;
    }>().toExtend<ITimelineProviderInfo>();
  });

  test('given no position source, then it is not a provider info', () => {
    expectTypeOf<{
      containerProvider: IContainerProvider;
      playlist: IPlaylist;
    }>().not.toExtend<ITimelineProviderInfo>();
  });

  test('given the optional pieces, then they are the container provider and playlist interfaces', () => {
    expectTypeOf<
      ITimelineProviderInfo['positionSource']
    >().toEqualTypeOf<IPositionSource>();
    expectTypeOf<ITimelineProviderInfo['containerProvider']>().toEqualTypeOf<
      IContainerProvider | undefined
    >();
    expectTypeOf<ITimelineProviderInfo['playlist']>().toEqualTypeOf<
      IPlaylist | undefined
    >();
  });
});
