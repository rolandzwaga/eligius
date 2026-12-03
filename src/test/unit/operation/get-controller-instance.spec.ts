import {LabelController} from '@controllers/label-controller.ts';
import type {IController} from '@controllers/types.ts';
import {Eventbus, type IEventbus} from '@eventbus/index.ts';
import {EligiusResourceImporter} from '@importer/eligius-resource-importer.ts';
import {
  getControllerInstance,
  type IGetControllerInstanceOperationData,
} from '@operation/get-controller-instance.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {applyOperation} from '@util/apply-operation.ts';
import {describe, expect, test} from 'vitest';
import {EngineServices, type IEngineServices} from '@/engine-services.ts';

const scopeFor = (services: IEngineServices, eventbus = {} as IEventbus) => ({
  currentIndex: -1,
  services,
  eventbus,
  operations: [],
});

/** Services whose createInstance returns what `create` returns or throws */
function servicesCreating(create: () => unknown) {
  const services = createMockServices();
  services.createInstance.mockImplementation(create);
  return services;
}

describe('getControllerInstance', () => {
  test('should get the controller instance for the given systemName', () => {
    // given
    const operationData: IGetControllerInstanceOperationData = {
      systemName: 'LabelController',
    };
    const controller = {} as IController<any>;
    const services = servicesCreating(() => controller);

    // test
    const newData = applyOperation(
      getControllerInstance,
      operationData,
      scopeFor(services)
    );

    // expect
    expect(services.createInstance).toHaveBeenCalledWith('LabelController');
    expect(newData.controllerInstance).toBe(controller);
  });

  test('should remove the systemName property from the operation data', () => {
    // given
    const operationData: IGetControllerInstanceOperationData = {
      systemName: 'LabelController',
    };
    const services = servicesCreating(() => ({}));

    // test
    const newData = applyOperation(
      getControllerInstance,
      operationData,
      scopeFor(services)
    );

    // expect
    expect('systemName' in newData).toBe(false);
  });
});

describe('getControllerInstance with an unknown name', () => {
  test('given createInstance answers undefined, when getControllerInstance runs, then it throws naming the operation and the systemName', () => {
    expect(() =>
      applyOperation(
        getControllerInstance,
        {systemName: 'LabelControler' as any},
        scopeFor(servicesCreating(() => undefined))
      )
    ).toThrow(
      "getControllerInstance: no controller registered for systemName 'LabelControler'"
    );
  });

  test('given the systemName is not a class, when creating it throws, then the error names getControllerInstance and keeps the cause', () => {
    // given
    const failure = new TypeError('addClass is not a constructor');

    // test
    let error: any;
    try {
      applyOperation(
        getControllerInstance,
        {systemName: 'addClass' as any},
        scopeFor(
          servicesCreating(() => {
            throw failure;
          })
        )
      );
    } catch (e) {
      error = e;
    }

    // expect
    expect(error.message).toBe(
      "getControllerInstance: could not retrieve controller 'addClass'. addClass is not a constructor"
    );
    expect(error.cause).toBe(failure);
  });
});

describe('getControllerInstance with engine services', () => {
  test('given engine services with the EligiusResourceImporter and a misspelled systemName, when getControllerInstance runs, then it throws suggesting the closest controller name and keeps the importer error as cause', () => {
    // given
    const services = new EngineServices(
      new EligiusResourceImporter(),
      new Eventbus()
    );

    // test
    let error: any;
    try {
      applyOperation(
        getControllerInstance,
        {systemName: 'LabelControler' as any},
        scopeFor(services)
      );
    } catch (e) {
      error = e;
    }

    // expect
    expect(error.message).toBe(
      "getControllerInstance: could not retrieve controller 'LabelControler'. EligiusResourceImporter: unknown system name 'LabelControler'. Did you mean 'LabelController'?"
    );
    expect(error.cause).toBeInstanceOf(Error);
  });

  test('given engine services with the EligiusResourceImporter, when getControllerInstance runs twice with LabelController, then each run assigns a new LabelController', () => {
    // given
    const services = new EngineServices(
      new EligiusResourceImporter(),
      new Eventbus()
    );

    // test
    const first = applyOperation(
      getControllerInstance,
      {systemName: 'LabelController'},
      scopeFor(services)
    );
    const second = applyOperation(
      getControllerInstance,
      {systemName: 'LabelController'},
      scopeFor(services)
    );

    // expect
    expect(first.controllerInstance).toBeInstanceOf(LabelController);
    expect(second.controllerInstance).not.toBe(first.controllerInstance);
  });
});
