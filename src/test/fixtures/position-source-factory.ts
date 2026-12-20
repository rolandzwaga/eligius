import type {
  IPositionSource,
  ISeekable,
  TSourceState,
} from '@timelineproviders/types.ts';
import {vi} from 'vitest';

/**
 * A seekable position source driven by the test: `report(position)` moves it
 * and emits the position while it is active.
 */
export type ManualSource = IPositionSource &
  ISeekable & {report(position: number): void};

/**
 * A position source that reports whatever positions the test feeds it. It
 * emits on activate and on seek while active, like BasePositionSource.
 */
export function createManualPositionSource(duration = 10): ManualSource {
  const positionCallbacks: Array<(position: number) => void> = [];
  const activatedCallbacks: Array<() => void> = [];
  let state: TSourceState = 'inactive';
  let position = 0;
  const emit = (value: number) => {
    positionCallbacks.forEach(callback => callback(value));
  };
  return {
    get state() {
      return state;
    },
    loop: false,
    init: vi.fn().mockResolvedValue(undefined),
    destroy: vi.fn(() => {
      state = 'inactive';
    }),
    activate: vi.fn(async () => {
      if (state === 'active') {
        return;
      }
      state = 'active';
      emit(position);
      activatedCallbacks.forEach(callback => callback());
    }),
    suspend: vi.fn(() => {
      if (state === 'active') {
        state = 'suspended';
      }
    }),
    deactivate: vi.fn(() => {
      state = 'inactive';
      position = 0;
    }),
    getPosition: () => position,
    getDuration: () => duration,
    onPosition: vi.fn(callback => {
      positionCallbacks.push(callback);
      return () => {};
    }),
    onBoundaryReached: vi.fn(() => () => {}),
    onActivated: vi.fn(callback => {
      activatedCallbacks.push(callback);
      return () => {};
    }),
    seek: vi.fn(async (value: number) => {
      position = value;
      if (state === 'active') {
        emit(value);
      }
      return value;
    }),
    report(value: number) {
      position = value;
      if (state === 'active') {
        emit(value);
      }
    },
  };
}
