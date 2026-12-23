import {EligiusResourceImporter} from '@importer/eligius-resource-importer.ts';
import type {
  IChoreography,
  IChoreographyContext,
  IGsapAnimation,
  IGsapContext,
  IGsapCore,
  IGsapTimeline,
  TChoreographyClass,
} from '@util/gsap/types.ts';
import type {gsap} from 'gsap';
import {describe, expect, expectTypeOf, test} from 'vitest';

// An alias, because a parameter named `gsap` hides the import in its own type
type TGsap = typeof gsap;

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

  test('given a class typed IChoreography<typeof gsap>, when registered, then typecheck passes', () => {
    // given: `gsap` has GSAP's own type inside build
    class ChartIntro implements IChoreography<TGsap> {
      build({gsap, element, options}: IChoreographyContext<TGsap>) {
        return gsap
          .timeline()
          .from('.bar', {scaleY: 0, stagger: 0.1, duration: 0.8})
          .to(element, {backgroundColor: String(options.color), duration: 0.4});
      }
    }

    // test
    const importer = new EligiusResourceImporter({
      choreographies: {ChartIntro},
    });

    // expect
    expect(importer.getChoreographyNames()).toEqual(['ChartIntro']);
    expectTypeOf<IChoreographyContext<typeof gsap>['gsap']>().toEqualTypeOf<
      typeof gsap
    >();
  });

  test('given a class typed IChoreography without a type argument, when registered, then gsap has the structural type and typecheck passes', () => {
    class FadeIn implements IChoreography {
      build({gsap, elements}: IChoreographyContext) {
        return gsap.timeline().from(elements, {opacity: 0, duration: 1});
      }
    }

    expectTypeOf(FadeIn).toExtend<TChoreographyClass>();
    expectTypeOf<IChoreographyContext['gsap']>().toEqualTypeOf<IGsapCore>();
  });

  test('given a class whose build returns nothing, when used as a choreography class, then typecheck refuses it', () => {
    class NoResult {
      build(): void {}
    }

    expectTypeOf(NoResult).not.toExtend<TChoreographyClass>();
  });
});
