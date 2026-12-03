import {Eventbus, type IEventbus} from '@eventbus/index.ts';
import {EligiusResourceImporter} from '@importer/eligius-resource-importer.ts';
import {getImport} from '@operation/get-import.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {applyOperation} from '@util/apply-operation.ts';
import {describe, expect, test} from 'vitest';
import {EngineServices, type IEngineServices} from '@/engine-services.ts';

function applyWithServices(services: IEngineServices, systemName: string) {
  return applyOperation(
    getImport,
    {systemName},
    {
      currentIndex: -1,
      services,
      eventbus: {} as IEventbus,
      operations: [],
    }
  );
}

/** Services backed by a real importer, as an engine creates them */
function servicesFor(importer: EligiusResourceImporter) {
  return new EngineServices(importer, new Eventbus());
}

describe('getImport with an unknown systemName', () => {
  test('given getImport answers undefined, when getImport is applied, then it throws naming the operation and the missing name', () => {
    // given
    const services = createMockServices();
    services.getImport.mockImplementation(() => undefined);

    // test + expect
    expect(() => applyWithServices(services, 'missingThing')).toThrowError(
      "getImport: nothing registered for systemName 'missingThing'. Check the spelling, or make sure the resource importer provides it."
    );
  });

  test('given the import lookup throws, when getImport is applied, then it throws naming the operation and the name, keeping the lookup message and cause', () => {
    // given
    const lookupError = new Error("Did you mean 'thing'?");
    const services = createMockServices();
    services.getImport.mockImplementation(() => {
      throw lookupError;
    });

    // test
    let error: any;
    try {
      applyWithServices(services, 'thng');
    } catch (e) {
      error = e;
    }

    // expect
    expect(error.message).toBe(
      "getImport: could not retrieve 'thng'. Did you mean 'thing'?"
    );
    expect(error.cause).toBe(lookupError);
  });

  test('given engine services with the EligiusResourceImporter and a misspelled systemName, when getImport is applied, then it throws suggesting the closest registered name', () => {
    const services = servicesFor(new EligiusResourceImporter());

    expect(() => applyWithServices(services, 'LabelControler')).toThrowError(
      "getImport: could not retrieve 'LabelControler'. EligiusResourceImporter: unknown system name 'LabelControler'. Did you mean 'LabelController'?"
    );
  });

  test('given engine services with the EligiusResourceImporter and a known systemName, when getImport is applied, then importedInstance is the registered value', () => {
    const services = servicesFor(new EligiusResourceImporter());

    const result = applyWithServices(services, 'LabelController');

    expect(typeof result.importedInstance).toBe('function');
  });
});

describe('getImport with registered resources', () => {
  test('given an EligiusResourceImporter with a registered JSON value, template and function, when getImport is applied with each name, then importedInstance is the registered value', () => {
    // given
    const settings = {colors: ['red']};
    const greet = () => 'hello';
    const services = servicesFor(
      new EligiusResourceImporter({
        json: {settings},
        templates: {intro: '<p class="intro"></p>'},
        functions: {greet},
      })
    );

    // test + expect
    expect(applyWithServices(services, 'settings').importedInstance).toBe(
      settings
    );
    expect(applyWithServices(services, 'intro').importedInstance).toBe(
      '<p class="intro"></p>'
    );
    expect(applyWithServices(services, 'greet').importedInstance).toBe(greet);
  });

  test('given an EligiusResourceImporter with a registered JSON value and a misspelled systemName, when getImport is applied, then it throws suggesting the registered name', () => {
    const services = servicesFor(
      new EligiusResourceImporter({json: {chartData: [1, 2]}})
    );

    expect(() => applyWithServices(services, 'chartDta')).toThrowError(
      "getImport: could not retrieve 'chartDta'. EligiusResourceImporter: unknown system name 'chartDta'. Did you mean 'chartData'?"
    );
  });
});

describe('get-import', () => {
  test('should get the named import', () => {
    // given
    const importedThing = {imported: true};
    const services = createMockServices({imports: {thing: importedThing}});

    // test
    const result = applyWithServices(services, 'thing');

    // expect
    expect(services.getImport).toHaveBeenCalledWith('thing');
    expect(result.importedInstance).toBe(importedThing);
  });

  test('should remove the systemName from the operation data', () => {
    // given
    const services = createMockServices({imports: {thing: {imported: true}}});

    // test
    const result = applyWithServices(services, 'thing');

    // expect
    expect('systemName' in result).toBe(false);
  });
});
