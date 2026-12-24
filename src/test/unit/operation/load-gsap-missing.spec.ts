import {Eventbus} from '@eventbus/eventbus.ts';
import type {IEventbus} from '@eventbus/types.ts';
import {loadGsap} from '@operation/load-gsap.ts';
import type {IOperationScope} from '@operation/types.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {applyOperation} from '@util/apply-operation.ts';
import {beforeEach, describe, expect, type Mock, test, vi} from 'vitest';

vi.mock('gsap', () => {
  throw new Error("Cannot find package 'gsap'");
});

const INSTALL_HINT = expect.objectContaining({
  message: expect.stringContaining('npm install gsap'),
});

describe('loadGsap without gsap', () => {
  let log: Mock<typeof console.error>;

  beforeEach(() => {
    log = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  function createScope(eventbus: IEventbus): IOperationScope {
    return {
      currentIndex: -1,
      services: createMockServices(),
      eventbus,
      operations: [],
    };
  }

  test('given gsap cannot be imported, when loadGsap runs, then it resolves, logs the install hint and reports the error once', async () => {
    const onHandlerError = vi.fn();
    // The real eventbus, which logs what is reported to it
    const eventbus = new Eventbus({onHandlerError});
    const data = {some: 'value'};

    const result = await applyOperation(loadGsap, data, createScope(eventbus));

    expect(result).toBe(data);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining('loadGsap'),
      INSTALL_HINT
    );
    expect(onHandlerError).toHaveBeenCalledTimes(1);
    expect(onHandlerError).toHaveBeenCalledWith(
      INSTALL_HINT,
      expect.objectContaining({source: 'reported', reporter: 'loadGsap'})
    );
  });

  test('given an eventbus without reportError, when loadGsap fails, then it resolves and logs the install hint once', async () => {
    const data = {some: 'value'};

    const result = await applyOperation(
      loadGsap,
      data,
      createScope({} as IEventbus)
    );

    expect(result).toBe(data);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith('loadGsap:', INSTALL_HINT);
  });
});
