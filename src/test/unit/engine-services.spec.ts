import type {IAction} from '@action/types.ts';
import {Eventbus} from '@eventbus/index.ts';
import {EligiusResourceImporter} from '@importer/eligius-resource-importer.ts';
import $ from 'jquery';
import {describe, expect, test} from 'vitest';
import {
  createUnavailableServices,
  EngineServices,
  importSystemEntry,
} from '@/engine-services.ts';
import type {ISimpleResourceImporter} from '@/types.ts';

function createServices(
  importer: ISimpleResourceImporter = new EligiusResourceImporter()
) {
  const eventbus = new Eventbus();
  return {services: new EngineServices(importer, eventbus), eventbus};
}

const showMenu = {name: 'ShowMenu'} as IAction;

describe('EngineServices', () => {
  test('given supplied actions, when a known action is looked up, then it is returned', () => {
    const {services} = createServices();
    services.setActions({ShowMenu: showMenu});

    expect(services.getAction('ShowMenu')).toBe(showMenu);
  });

  test('given supplied actions, when a misspelled action is looked up, then it throws with a did-you-mean hint', () => {
    const {services} = createServices();
    services.setActions({ShowMenu: showMenu});

    expect(() => services.getAction('ShowMneu')).toThrow(
      "Unknown action 'ShowMneu'. Did you mean 'ShowMenu'?"
    );
  });

  test('given supplied actions, when an inherited property name is looked up, then it throws instead of returning it', () => {
    const {services} = createServices();
    services.setActions({ShowMenu: showMenu});

    expect(() => services.getAction('toString')).toThrow(
      "Unknown action 'toString'"
    );
  });

  test('given no actions were supplied yet, when an action is looked up, then it throws saying they are not available yet', () => {
    const {services} = createServices();

    expect(() => services.getAction('ShowMenu')).toThrow(
      'EngineServices: the actions are not available yet'
    );
  });

  test('given an importer with a registered function, when it is imported, then the function is returned', () => {
    const greet = () => 'hello';
    const {services} = createServices(
      new EligiusResourceImporter({functions: {greet}})
    );

    expect(services.getImport('greet')).toBe(greet);
  });

  test('given a registered controller class, when an instance is created, then it is constructed with the engine eventbus', () => {
    class Probe {
      constructor(public eventbus: unknown) {}
    }
    const {services, eventbus} = createServices({
      import: (name: string) => ({[name]: Probe}),
    } as any);

    const instance = services.createInstance<Probe>('Probe');

    expect(instance).toBeInstanceOf(Probe);
    expect(instance.eventbus).toBe(eventbus);
  });

  test('given a supplied engine, when the engine root is requested, then the engine root is returned', () => {
    const {services} = createServices();
    const root = $('<div></div>');
    services.setEngine({engineRoot: root});

    expect(services.getEngineRoot()).toBe(root);
  });

  test('given no engine was supplied yet, when the engine root is requested, then it throws saying it is not available yet', () => {
    const {services} = createServices();

    expect(() => services.getEngineRoot()).toThrow(
      'EngineServices: the engine is not available yet'
    );
  });

  test('given disposed services, when anything is looked up, then every lookup throws that the engine was destroyed', () => {
    const {services} = createServices(
      new EligiusResourceImporter({functions: {greet: () => {}}})
    );
    services.setActions({ShowMenu: showMenu});
    services.setEngine({engineRoot: $('<div></div>')});

    services.dispose();

    const destroyed = 'EngineServices: the engine was destroyed';
    expect(() => services.getAction('ShowMenu')).toThrow(destroyed);
    expect(() => services.getImport('greet')).toThrow(destroyed);
    expect(() => services.createInstance('LabelController')).toThrow(destroyed);
    expect(() => services.getEngineRoot()).toThrow(destroyed);
  });
});

describe('createUnavailableServices', () => {
  test('given unavailable services, when anything is looked up, then it throws naming the context', () => {
    const services = createUnavailableServices('lintConfiguration');
    const message =
      'lintConfiguration: engine services are not available here (no engine)';

    expect(() => services.getAction('a')).toThrow(message);
    expect(() => services.getImport('a')).toThrow(message);
    expect(() => services.createInstance('a')).toThrow(message);
    expect(() => services.getEngineRoot()).toThrow(message);
  });
});

describe('importSystemEntry', () => {
  test('given an importer whose record lacks the name, when it is imported, then it throws naming the missing export', () => {
    const importer = {import: () => ({})};

    expect(() => importSystemEntry(importer, 'thing')).toThrow(
      "Failed to import 'thing': module does not export 'thing'"
    );
  });

  test('given registered falsy values, when they are imported, then they are returned', () => {
    const importer = {import: (name: string) => ({[name]: 0})};

    expect(importSystemEntry(importer, 'zero')).toBe(0);
  });
});
