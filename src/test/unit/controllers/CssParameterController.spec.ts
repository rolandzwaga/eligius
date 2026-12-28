import {CssParameterController} from '@controllers/css-parameter-controller.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {createMockEventbus} from '@test/fixtures/eventbus-factory.ts';
import $ from 'jquery';
import {beforeEach, describe, expect, test} from 'vitest';

describe('CssParameterController', () => {
  let element: HTMLElement;
  let controller: CssParameterController;
  const eventbus = createMockEventbus();

  beforeEach(() => {
    element = document.createElement('div');
    controller = new CssParameterController();
  });

  function attach(selectedElement = $(element)) {
    const services = createMockServices();
    controller.init({selectedElement, target: 'race'});
    controller.attach(eventbus, services);
    return services.getParameterRegistry();
  }

  const variable = (name: string) => element.style.getPropertyValue(name);

  test('given parameters of the target, when set, then they are CSS variables on the element', () => {
    const registry = attach();

    registry.set('race', 'hare', 232);
    registry.set('race', 'noseLength', 0.5);
    registry.set('race', 'sky', [10, 20, 30]);
    registry.set('race', 'mood', 'calm');

    expect(['--hare', '--noseLength', '--sky', '--mood'].map(variable)).toEqual(
      ['232', '0.5', '10 20 30', 'calm']
    );
  });

  test('given several elements, then each gets the variable', () => {
    const other = document.createElement('div');
    const registry = attach($([element, other]));

    registry.set('race', 'hare', 3);

    expect(other.style.getPropertyValue('--hare')).toBe('3');
    expect(variable('--hare')).toBe('3');
  });

  test('given variables the element had and had not, when detached, then the inline style is as it was and the target is gone', () => {
    element.setAttribute('style', '--hare: 7 !important; color: red;');
    const before = element.style.cssText;
    const registry = attach();
    registry.set('race', 'hare', 1);
    registry.set('race', 'hare', 2);
    registry.set('race', 'tortoise', 2);

    controller.detach(eventbus);
    controller.detach(eventbus);

    expect(variable('--tortoise')).toBe('');
    expect(variable('--hare')).toBe('7');
    expect(element.style.getPropertyPriority('--hare')).toBe('important');
    expect(element.style.length).toBe(2);
    expect(element.style.cssText).toHaveLength(before.length);
    expect(registry.find('race')).toBeUndefined();
  });

  test('given an element without a style attribute, when detached, then it has none', () => {
    const registry = attach();
    registry.set('race', 'hare', 1);

    controller.detach(eventbus);

    expect(element.outerHTML).toBe('<div></div>');
  });

  test('given a target name that is taken, then attach throws', () => {
    const services = createMockServices();
    services.getParameterRegistry().register('race', {setParameter() {}});
    controller.init({selectedElement: $(element), target: 'race'});

    expect(() => controller.attach(eventbus, services)).toThrow(
      /'race' is already registered/
    );
  });

  test.each([undefined, '', 5])(
    'given the target %s, then init throws',
    target => {
      expect(() =>
        controller.init({
          selectedElement: $(element),
          target: target as string,
        })
      ).toThrow(/target must be the name/);
    }
  );
});
