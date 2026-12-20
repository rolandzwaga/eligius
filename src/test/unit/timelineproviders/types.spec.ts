import {RafPositionSource} from '@timelineproviders/position-sources/raf-position-source.ts';
import {
  type IPositionSource,
  isFramePositionSource,
  isSeekable,
  type TSourceState,
} from '@timelineproviders/types.ts';
import {describe, expect, test, vi} from 'vitest';

function createPositionSource(extra: object = {}): IPositionSource {
  return {
    state: 'inactive' as TSourceState,
    loop: false,
    init: vi.fn(),
    destroy: vi.fn(),
    activate: vi.fn(),
    suspend: vi.fn(),
    deactivate: vi.fn(),
    getPosition: vi.fn(),
    getDuration: vi.fn(),
    onPosition: vi.fn(),
    onBoundaryReached: vi.fn(),
    onActivated: vi.fn(),
    ...extra,
  };
}

describe('isSeekable', () => {
  test('given a position source with a seek method, when checked, then it is seekable', () => {
    expect(isSeekable(createPositionSource({seek: vi.fn()}))).toBe(true);
  });

  test('given a position source without seek, when checked, then it is not seekable', () => {
    expect(isSeekable(createPositionSource())).toBe(false);
  });

  test('given a position source whose seek is not a function, when checked, then it is not seekable', () => {
    expect(isSeekable(createPositionSource({seek: 42}))).toBe(false);
  });

  test('given a seek method inherited from a prototype, when checked, then it is seekable', () => {
    class SeekableSource {
      seek() {
        return Promise.resolve(0);
      }
    }
    const source = Object.assign(new SeekableSource(), createPositionSource());

    expect(isSeekable(source)).toBe(true);
  });
});

describe('isFramePositionSource', () => {
  test('given a RafPositionSource, when checked, then it is a frame position source', () => {
    const source = new RafPositionSource({duration: 10});

    expect(isFramePositionSource(source)).toBe(true);
    source.destroy();
  });

  test('given a plain IPositionSource object, when checked, then it is not a frame position source', () => {
    expect(isFramePositionSource(createPositionSource())).toBe(false);
  });

  test('given a position source whose getFramePosition is not a function, when checked, then it is not a frame position source', () => {
    expect(
      isFramePositionSource(createPositionSource({getFramePosition: 1}))
    ).toBe(false);
  });
});
