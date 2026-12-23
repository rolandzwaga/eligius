import type {IEventbus} from '@eventbus/types.ts';
import {loadGsap} from '@operation/load-gsap.ts';
import {tween} from '@operation/tween.ts';
import type {IOperationScope} from '@operation/types.ts';
import {createMockTimelineAction} from '@test/fixtures/action-factory.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {applyOperation} from '@util/apply-operation.ts';
import {getImportedGsap} from '@util/gsap/gsap-loader.ts';
import {gsap} from 'gsap';
import $ from 'jquery';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';

// Runs against the real gsap package (a devDependency).
describe('loadGsap', () => {
  let services: ReturnType<typeof createMockServices>;
  let reportError: ReturnType<
    typeof vi.fn<NonNullable<IEventbus['reportError']>>
  >;

  beforeEach(() => {
    document.body.innerHTML = '<div id="root"><p id="box"></p></div>';
    services = createMockServices({position: 1, engineRoot: $('#root')});
    reportError = vi.fn();
  });

  afterEach(() => {
    services.dispose();
  });

  function createScope(scope: Partial<IOperationScope> = {}): IOperationScope {
    return {
      currentIndex: -1,
      services,
      eventbus: {reportError, on: vi.fn()} as unknown as IEventbus,
      operations: [],
      ...scope,
    };
  }

  test('given loadGsap resolved, when a tween runs, then it is built synchronously', async () => {
    const box = document.querySelector<HTMLElement>('#box')!;
    const action = createMockTimelineAction({start: 0, end: 4}, 'Show');
    // Without this the spec would prove nothing: the loader is still empty
    expect(getImportedGsap()).toBeUndefined();

    await applyOperation(loadGsap, {}, createScope());
    void action.start();
    applyOperation(
      tween,
      {selectedElement: $(box), from: {opacity: 0, ease: 'none'}},
      createScope({action})
    );

    expect(getImportedGsap()).toBe(gsap);
    expect(box.style.opacity).toBe('0.25');
  });

  test('given operation data, when loadGsap runs, then it resolves to the same data and reports nothing', async () => {
    const data = {selectedElement: $('#box'), some: 'value'};

    const result = await applyOperation(loadGsap, data, createScope());

    expect(result).toBe(data);
    expect(Object.keys(data)).toEqual(['selectedElement', 'some']);
    expect(reportError).not.toHaveBeenCalled();
  });
});
