import {LanguageController} from '@controllers/language-controller.ts';
import {Eventbus} from '@eventbus/eventbus.ts';
import $ from 'jquery';
import {beforeEach, describe, expect, test} from 'vitest';

const HTML = `<button value="en-US" aria-current="page">English</button>
<button value="nl-NL">Nederlands</button>
<button>Close</button><button value="">Empty</button>`;

describe('LanguageController', () => {
  let host: HTMLElement;
  let eventbus: Eventbus;
  let language: string;
  let changes: string[];
  let controller: LanguageController;

  beforeEach(() => {
    host = document.createElement('nav');
    host.innerHTML = HTML;
    language = 'nl-NL';
    changes = [];
    eventbus = new Eventbus();
    eventbus.onRequest('request-current-language', () => language as any);
    eventbus.on('language-change', code => {
      language = code;
      changes.push(code);
    });
    controller = new LanguageController();
  });

  function attach(element: HTMLElement = host) {
    controller.init({selectedElement: $(element)});
    controller.attach(eventbus);
  }

  const buttons = () => [...host.querySelectorAll('button')];
  const current = () =>
    buttons().map(button => button.getAttribute('aria-current'));

  test('given a current language, when attached, then only its button is marked', () => {
    attach();

    expect(current()).toEqual([null, 'true', null, null]);
  });

  test('given a click on another language, then the language changes and that button is marked', () => {
    attach();

    buttons()[0].click();

    expect(changes).toEqual(['en-US']);
    expect(current()).toEqual(['true', null, null, null]);
  });

  test('given a click on the current language or on a button without one, then nothing happens', () => {
    attach();

    buttons()[1].click();
    buttons()[2].click();
    buttons()[3].click();

    expect(changes).toEqual([]);
  });

  test('given a language without a button, when it becomes the current one, then no button is marked', () => {
    attach();

    eventbus.broadcast('language-change', ['fr-FR']);

    expect(current()).toEqual([null, null, null, null]);
  });

  test('given a detached controller, then the buttons are as they were and do nothing', () => {
    attach();
    controller.attach(eventbus);

    controller.detach(eventbus);
    controller.detach(eventbus);
    buttons()[0].click();
    eventbus.broadcast('language-change', ['en-US']);

    expect(host.innerHTML).toBe(HTML);
    expect(changes).toEqual(['en-US']);
  });

  test('given an element without language buttons, then attach throws', () => {
    expect(() => attach(document.createElement('div'))).toThrow(
      /contains no language buttons/
    );
  });

  test('given an empty selection, then attach does nothing', () => {
    controller.init({selectedElement: $()});

    expect(() => controller.attach(eventbus)).not.toThrow();
  });
});
