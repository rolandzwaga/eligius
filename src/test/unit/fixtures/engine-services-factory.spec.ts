import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {describe, expect, test, vi} from 'vitest';

describe('createMockServices position', () => {
  test('given createMockServices(), when getPosition is called, then it returns 0', () => {
    expect(createMockServices().getPosition()).toBe(0);
  });

  test('given createMockServices({position: 2}), when emitFrame({position: 4}) runs, then getPosition returns 4', () => {
    const services = createMockServices({position: 2});
    expect(services.getPosition()).toBe(2);

    services.emitFrame({position: 4});

    expect(services.getPosition()).toBe(4);
  });

  test('given a frame handler, when a frame is emitted, then getPosition already returns the position of that frame', () => {
    const services = createMockServices({position: 2});
    let position: number | undefined;
    services.onFrame(() => {
      position = services.getPosition();
    });

    services.emitFrame({position: 4});

    expect(position).toBe(4);
  });
});

describe('createMockServices dispose', () => {
  test('given onDispose callbacks, when dispose() is called twice, then each ran once in registration order', () => {
    const services = createMockServices();
    const calls: string[] = [];
    services.onDispose(() => calls.push('first'));
    services.onDispose(() => calls.push('second'));

    services.dispose();
    services.dispose();

    expect(calls).toEqual(['first', 'second']);
    expect(services.onDispose).toHaveBeenCalledTimes(2);
  });

  test('given a removed callback, when dispose() is called, then it does not run', () => {
    const services = createMockServices();
    const callback = vi.fn();

    services.onDispose(callback)();
    services.dispose();

    expect(callback).not.toHaveBeenCalled();
  });

  test('given a throwing callback, when dispose() is called, then it is logged and the others run', () => {
    const services = createMockServices();
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    const error = new Error('cleanup failed');
    const callback = vi.fn();
    services.onDispose(() => {
      throw error;
    });
    services.onDispose(callback);

    services.dispose();

    expect(callback).toHaveBeenCalledTimes(1);
    expect(consoleError.mock.calls[0]).toContain(error);
  });
});
