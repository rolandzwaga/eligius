import type {IAction} from '@action/types.ts';
import {requestAction} from '@operation/request-action.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {applyOperation} from '@util/apply-operation.ts';
import {describe, expect, test} from 'vitest';
import type {IEngineServices} from '@/engine-services.ts';

const scopeFor = (services: IEngineServices) => ({
  currentIndex: -1,
  services,
  eventbus: {} as any,
  operations: [],
});

describe('requestAction', () => {
  test('should request the specified action', () => {
    // given
    const operationData = {
      systemName: 'testActionName',
    } as any;
    const action = {name: 'testActionName'} as IAction;
    const services = createMockServices({actions: {testActionName: action}});

    // test
    const newData: any = applyOperation(
      requestAction,
      operationData,
      scopeFor(services)
    );

    // expect
    expect(services.getAction).toHaveBeenCalledWith('testActionName');
    expect(newData.actionInstance).toBe(action);
  });

  test('should remove the systemName from the operation data', () => {
    // given
    const operationData = {
      systemName: 'testActionName',
    } as any;
    const services = createMockServices({
      actions: {testActionName: {} as IAction},
    });

    // test
    const newData: any = applyOperation(
      requestAction,
      operationData,
      scopeFor(services)
    );

    // expect
    expect('systemName' in newData).toBe(false);
  });
});

describe('requestAction with an unknown name', () => {
  test('given getAction answers null, when requestAction runs, then it throws naming the operation and the systemName', () => {
    const services = createMockServices();
    services.getAction.mockImplementation(() => null as any);

    expect(() =>
      applyOperation(
        requestAction,
        {systemName: 'ShowPanle'},
        scopeFor(services)
      )
    ).toThrow("requestAction: no action registered for systemName 'ShowPanle'");
  });

  test('given getAction throws a did you mean hint, when requestAction runs, then the hint is kept and the original error is the cause', () => {
    // given
    const hint = new Error("Did you mean 'ShowPanel'?");
    const services = createMockServices();
    services.getAction.mockImplementation(() => {
      throw hint;
    });

    // test
    let error: any;
    try {
      applyOperation(
        requestAction,
        {systemName: 'ShowPanle'},
        scopeFor(services)
      );
    } catch (e) {
      error = e;
    }

    // expect
    expect(error.message).toBe(
      "requestAction: could not retrieve action 'ShowPanle'. Did you mean 'ShowPanel'?"
    );
    expect(error.cause).toBe(hint);
  });
});
