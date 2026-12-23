import type {
  IGsapAnimation,
  IGsapContext,
  IGsapCore,
  IGsapTimeline,
} from '@util/gsap/types.ts';
import type {gsap} from 'gsap';
import {describe, expectTypeOf, test} from 'vitest';

// The structural types are subsets of gsap's own types, so that nothing in
// Eligius names a gsap type. These checks run in `npm run typecheck`, in one
// direction only: what the real package provides must fit the copies.
describe('structural gsap types', () => {
  test('given the real gsap types, when assigned to the structural types, then typecheck passes', () => {
    // `any` would fit everything, so make sure the real types were resolved
    expectTypeOf<typeof gsap>().not.toBeAny();
    expectTypeOf<gsap.core.Tween>().not.toBeAny();
    expectTypeOf<gsap.core.Timeline>().not.toBeAny();

    expectTypeOf<typeof gsap>().toExtend<IGsapCore>();
    expectTypeOf<gsap.core.Tween>().toExtend<IGsapAnimation>();
    expectTypeOf<gsap.core.Timeline>().toExtend<IGsapTimeline>();
    expectTypeOf<gsap.Context>().toExtend<IGsapContext>();
  });
});
