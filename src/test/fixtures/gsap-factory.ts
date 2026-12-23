import type {ITweenLayer} from '@util/gsap/tween-registry.ts';
import {vi} from 'vitest';

/**
 * A tween layer that records what the tween registry asks of it, see
 * {@link createRecordingTweenLayer}.
 */
export interface IRecordingTweenLayer extends ITweenLayer {
  render: ReturnType<typeof vi.fn<ITweenLayer['render']>>;
  revert: ReturnType<typeof vi.fn<ITweenLayer['revert']>>;
  /** The times `render` was called with, in call order */
  readonly times: number[];
  /** Whether `revert` was called */
  readonly reverted: boolean;
}

/**
 * Creates a tween layer without GSAP for specs of the tween registry
 * (`src/util/gsap/tween-registry.ts`). `render` and `revert` are `vi.fn()`
 * mocks; `times` lists the times `render` received and `reverted` says whether
 * `revert` was called. Like a real layer, it does not check that `render` is
 * left alone after `revert`: assert that on `times`.
 *
 * To make a call fail, replace the implementation:
 * `layer.render.mockImplementation(() => { throw new Error('boom'); })`. Such
 * a call is not added to `times`.
 *
 * @returns The layer, never rendered and not reverted
 */
export function createRecordingTweenLayer(): IRecordingTweenLayer {
  const times: number[] = [];
  let reverted = false;
  return {
    times,
    get reverted() {
      return reverted;
    },
    render: vi.fn<ITweenLayer['render']>(time => {
      times.push(time);
    }),
    revert: vi.fn<ITweenLayer['revert']>(() => {
      reverted = true;
    }),
  };
}
