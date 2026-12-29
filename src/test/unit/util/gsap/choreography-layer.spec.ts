import {
  createChoreographyLayer,
  type IChoreographyLayerSettings,
} from '@util/gsap/tween-layer.ts';
import type {ITweenLayer} from '@util/gsap/tween-registry.ts';
import type {IChoreographyContext, IGsapAnimation} from '@util/gsap/types.ts';
import {gsap} from 'gsap';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';

type TGsap = typeof gsap;
type TBuild = (context: IChoreographyContext<TGsap>) => unknown;

// Runs against the real gsap package (a devDependency). No ticker is needed:
// a layer is only ever rendered by hand.
describe('choreography layer', () => {
  let layers: ITweenLayer[];

  beforeEach(() => {
    document.body.innerHTML = '';
    layers = [];
  });

  afterEach(() => {
    for (const layer of layers.reverse()) {
      layer.revert();
    }
    if (gsap.globalTimeline.getChildren().length > 0) {
      throw new Error('the test left GSAP animations behind');
    }
  });

  /** Adds an element with two bars, `.one` and `.two` */
  function addChart(oneAttributes = '', twoAttributes = ''): HTMLElement {
    const chart = document.createElement('div');
    chart.innerHTML = `<p class="one" ${oneAttributes}></p><p class="two" ${twoAttributes}></p>`;
    document.body.append(chart);
    return chart;
  }

  const getBar = (chart: HTMLElement, name = 'one') =>
    chart.querySelector<HTMLElement>(`.${name}`)!;

  function create(
    chart: HTMLElement,
    build: TBuild,
    settings: Partial<IChoreographyLayerSettings> = {}
  ): ITweenLayer {
    const layer = createChoreographyLayer(gsap, {
      choreography: {
        build: context => build(context as any) as IGsapAnimation,
      },
      name: 'Intro',
      element: chart,
      elements: [chart],
      options: {},
      duration: 10,
      reducedMotion: false,
      ...settings,
    });
    layers.push(layer);
    return layer;
  }

  /** The inline style without its order, which a revert may change */
  function getStyleMap({style}: HTMLElement): Record<string, string> {
    return Object.fromEntries(
      Array.from(style, name => [
        name,
        `${style.getPropertyValue(name)} ${style.getPropertyPriority(name)}`,
      ])
    );
  }

  test('given sequential steps on one property, when rendered by playback steps, directly and after a backward move, then the styles are equal', () => {
    const build: TBuild = ({gsap}) =>
      gsap
        .timeline({defaults: {ease: 'none', duration: 1}})
        .to('.one', {x: 100})
        .to('.one', {x: 20})
        .from('.two', {opacity: 0, y: 10})
        .to('.one', {x: 60});
    const target = 1.75;
    const charts = [addChart(), addChart(), addChart()];
    const [played, direct, back] = charts.map(chart => create(chart, build));

    for (let time = 0; time < target; time += 0.1) {
      played.render(time);
    }
    played.render(target);
    direct.render(target);
    back.render(4);
    back.render(target);

    expect(getBar(charts[1]).style.transform).toContain('40px');
    expect(charts[0].innerHTML).toBe(charts[1].innerHTML);
    expect(charts[2].innerHTML).toBe(charts[1].innerHTML);
  });

  test('given staggered steps, when rendered by playback steps, directly and after a backward move, then the styles are equal', () => {
    const build: TBuild = ({gsap}) =>
      gsap
        .timeline({defaults: {ease: 'none', duration: 1}})
        .from('p', {scaleY: 0, stagger: 0.5})
        .to('p', {opacity: 0.2, stagger: 0.5});
    const charts = [addChart(), addChart(), addChart()];
    const [played, direct, back] = charts.map(chart => create(chart, build));

    for (let time = 0; time < 1.9; time += 0.1) {
      played.render(time);
    }
    played.render(1.9);
    direct.render(1.9);
    back.render(9);
    back.render(1.9);

    expect(getBar(charts[1]).style.opacity).not.toBe('');
    expect(charts[0].innerHTML).toBe(charts[1].innerHTML);
    expect(charts[2].innerHTML).toBe(charts[1].innerHTML);
  });

  // The parts of a stagger that yoyos are not started by a jump over the
  // point where it turns
  test.each<[string, TBuild, number[]]>([
    [
      'fromTo',
      ({gsap}) =>
        gsap
          .timeline({defaults: {ease: 'none', duration: 1}})
          .to('p', {opacity: 0.5})
          .fromTo(
            'p',
            {opacity: 0},
            {opacity: 1, duration: 0.5, stagger: 0.25, repeat: 1, yoyo: true}
          ),
      [1.6, 2.4, 2.5, 3, 5],
    ],
    [
      'from',
      ({gsap}) =>
        gsap
          .timeline({defaults: {ease: 'none', duration: 1}})
          .to('p', {x: 50})
          .from('p', {
            x: -100,
            duration: 0.5,
            stagger: 0.25,
            repeat: 1,
            yoyo: true,
          }),
      [1.6, 2.4, 2.5, 3, 5],
    ],
    [
      'fromTo that repeats without a yoyo',
      ({gsap}) =>
        gsap
          .timeline({defaults: {ease: 'none', duration: 1}})
          .to('p', {opacity: 0.5})
          .fromTo(
            'p',
            {opacity: 0},
            {opacity: 1, duration: 0.5, stagger: 0.25, repeat: -1}
          ),
      [1.6, 1.8, 2.6, 400.1],
    ],
  ])(
    'given a repeated stagger after an earlier step on the same property (%s), when rendered by playback steps, directly and after a backward move, then the styles are equal',
    (_name, build, times) => {
      for (const time of times) {
        const charts = [addChart(), addChart(), addChart()];
        const [played, direct, back] = charts.map(chart =>
          create(chart, build)
        );

        for (let step = 0; step * 0.1 < time; step++) {
          played.render(step * 0.1);
        }
        played.render(time);
        direct.render(time);
        back.render(time + 9.9);
        back.render(time);

        const expected = {time, html: charts[0].innerHTML};
        expect({time, html: charts[1].innerHTML}).toEqual(expected);
        expect({time, html: charts[2].innerHTML}).toEqual(expected);
      }
    }
  );

  test('given a step after a stagger that yoyos, when rendered, then it starts from what the stagger ends on', () => {
    const chart = addChart();
    const layer = create(chart, ({gsap}) =>
      gsap
        .timeline({defaults: {ease: 'none', duration: 1}})
        .to('p', {opacity: 0.5})
        .fromTo(
          'p',
          {opacity: 0.2},
          {opacity: 1, stagger: 0.5, repeat: 1, yoyo: true}
        )
        .to('p', {opacity: 0.6})
    );

    layer.render(4.5);

    expect(getBar(chart).style.opacity).toBe('0.4');
    expect(getBar(chart, 'two').style.opacity).toBe('0.4');
  });

  test('given repeatRefresh, when a later repeat is reached by playback steps and directly, then it has no effect and the styles are equal', () => {
    const build: TBuild = ({gsap}) =>
      gsap
        .timeline({repeat: 1, repeatRefresh: true})
        .to('.one', {
          x: '+=50',
          duration: 1,
          repeat: 4,
          repeatRefresh: true,
          ease: 'none',
        })
        .to(
          'p',
          {
            y: '+=10',
            stagger: {each: 0.1, repeat: 2, repeatRefresh: true},
            duration: 1,
            ease: 'none',
          },
          0
        );
    const charts = [addChart(), addChart()];
    const [played, direct] = charts.map(chart => create(chart, build));

    for (let step = 0; step < 25; step++) {
      played.render(step * 0.1);
    }
    played.render(2.5);
    direct.render(2.5);

    expect(getBar(charts[1]).style.transform).toContain('(25px, 5px');
    expect(charts[0].innerHTML).toBe(charts[1].innerHTML);
  });

  test.each<[string, TBuild]>([
    [
      'a tween',
      ({gsap}) => {
        gsap.to('.two', {x: 100, duration: 0.4});
        return gsap.to('.one', {x: 100, duration: 5});
      },
    ],
    [
      'the timeline around the result',
      ({gsap}) => {
        const inner = gsap.timeline().to('.one', {x: 100});
        gsap.timeline().to('.two', {x: 100}).add(inner);
        return inner;
      },
    ],
    [
      'a set with a delay',
      ({gsap}) => {
        gsap.set('.two', {x: 100, delay: 0.1});
        return gsap.to('.one', {x: 100, duration: 5});
      },
    ],
  ])(
    'given build leaves %s out of its result, when created, then it throws, names the choreography and restores the elements',
    (_name, build) => {
      const chart = addChart();
      const authored = chart.outerHTML;

      expect(() => create(chart, build)).toThrow(
        /^runChoreography: choreography 'Intro' created an animation that is not part of the one it returned/
      );

      expect(chart.outerHTML).toBe(authored);
      expect(gsap.globalTimeline.getChildren()).toEqual([]);
    }
  );

  test('given a paused timeline that a tween in the result moves, when the layer renders, then it follows the layer time', () => {
    const chart = addChart();
    const layer = create(chart, ({gsap}) => {
      const scrubbed = gsap
        .timeline({paused: true})
        .fromTo('.one', {opacity: 0}, {opacity: 1, duration: 1, ease: 'none'});
      return gsap.timeline().to(scrubbed, {time: 1, duration: 2, ease: 'none'});
    });

    layer.render(1);

    expect(getBar(chart).style.opacity).toBe('0.5');
  });

  test('given a step with from values that begins after a gap, when rendered backwards to the gap, then the end of the step before it is shown', () => {
    const build: TBuild = ({gsap}) =>
      gsap
        .timeline({defaults: {ease: 'none', duration: 1}})
        .from('.one', {opacity: 0})
        .fromTo('.one', {opacity: 0.1}, {opacity: 0.5}, '+=0.5');
    const chart = addChart('style="opacity: 0.8;"');
    const layer = create(chart, build);

    const seen = [1.2, 2, 1.2, 9, 1, 0.5, 0].map(time => {
      layer.render(time);
      return getBar(chart).style.opacity;
    });

    expect(seen).toEqual(['0.8', '0.3', '0.8', '0.5', '0.8', '0.4', '0']);
  });

  test('given a host timeline returned paused, when the layer renders, then it follows the layer time', () => {
    const chart = addChart();
    const layer = create(chart, ({gsap}) =>
      gsap
        .timeline({paused: true})
        .fromTo('.one', {opacity: 0}, {opacity: 1, duration: 2, ease: 'none'})
    );

    expect(getBar(chart).style.opacity).toBe('0');
    layer.render(1);
    expect(getBar(chart).style.opacity).toBe('0.5');
    layer.render(5);
    expect(getBar(chart).style.opacity).toBe('1');
    layer.render(0.5);
    expect(getBar(chart).style.opacity).toBe('0.25');
  });

  test('given a single tween as the result, when the layer renders, then it follows the layer time', () => {
    const chart = addChart();
    const layer = create(chart, ({gsap}) =>
      gsap.fromTo(
        '.one',
        {opacity: 0},
        {opacity: 1, duration: 1, repeat: -1, ease: 'none'}
      )
    );

    layer.render(20.25);

    expect(getBar(chart).style.opacity).toBe('0.25');
  });

  test('given a pause on the timeline, when the layer renders past it, then the timeline does not stop there', () => {
    const chart = addChart();
    const layer = create(chart, ({gsap}) =>
      gsap
        .timeline({defaults: {ease: 'none', duration: 1}})
        .to('.one', {opacity: 0.5})
        .addPause()
        .to('.one', {opacity: 0})
    );

    layer.render(0.5);
    layer.render(1.5);
    expect(getBar(chart).style.opacity).toBe('0.25');
    layer.render(1);
    layer.render(1.5);
    expect(getBar(chart).style.opacity).toBe('0.25');
  });

  test('given clearProps, when the layer is rendered at the end and back, then the authored style is not cleared', () => {
    const chart = addChart('style="color: red; opacity: 0.4"');
    const layer = create(chart, ({gsap}) =>
      gsap
        .timeline()
        .from('.one', {opacity: 0, duration: 1, clearProps: 'all'})
        .to('.two', {opacity: 0, duration: 1})
    );

    layer.render(2);
    expect(getBar(chart).style.color).toBe('red');
    layer.render(0);
    expect(getBar(chart).style.color).toBe('red');
    expect(getBar(chart).style.opacity).toBe('0');
  });

  test('given callbacks on every kind of animation, when rendered both ways and reverted, then none fires and the vars of the host are unchanged', () => {
    const chart = addChart();
    const callback = vi.fn();
    const callbacks = {
      onStart: callback,
      onUpdate: callback,
      onComplete: callback,
      onRepeat: callback,
      onReverseComplete: callback,
      onInterrupt: callback,
    };
    const shared = {opacity: 0, duration: 1, repeat: 1, ...callbacks};
    const layer = create(chart, ({gsap}) =>
      gsap
        .timeline({...callbacks})
        .call(callback, undefined, 0)
        .to('.one', shared)
        .from('.two', {y: 5, duration: 1, ...callbacks})
        .to('p', {x: 5, stagger: {each: 0.5, ...callbacks}, ...callbacks})
        .call(callback)
        .addPause('+=1', callback)
    );

    for (const time of [0.5, 2.5, 9, 3.5, 1, 0, 2.2]) {
      layer.render(time);
    }
    layer.revert();

    expect(callback).not.toHaveBeenCalled();
    expect(shared.onComplete).toBe(callback);
  });

  test('given inline styles that GSAP does not give back, when the layer is reverted, then every element has exactly the attributes it had', () => {
    const chart = addChart(
      'style="translate: 50px; transform: matrix(1, 0, 0, 1, 30, 0); transform-origin: 10px 20px 30px; --p: 20; opacity: 0.8 !important; background-color: rgb(200, 0, 0);" data-a="1"'
    );
    const authored = chart.outerHTML;
    const layer = create(chart, ({gsap, element}) => {
      gsap.set('.two', {color: 'blue', attr: {'data-b': 5}});
      return gsap
        .timeline({defaults: {duration: 1}})
        .to('.one', {x: 100, '--p': 60, opacity: 0})
        .from('.one', {background: 'rgb(0, 0, 0)'})
        .to('p', {attr: {'data-a': 9, hidden: 1}})
        .to(element, {autoAlpha: 0, margin: 4});
    });
    layer.render(2.5);
    expect(getBar(chart, 'two').style.color).toBe('blue');

    layer.revert();

    expect(chart.outerHTML).toBe(authored);
  });

  test('given styles and attributes that other code writes during the action, when the layer is reverted, then those stay and the animated ones are given back', () => {
    const chart = addChart('style="opacity: 0.8; color: red" data-a="1"');
    const [one, two] = [getBar(chart), getBar(chart, 'two')];
    const layer = create(chart, ({gsap}) => {
      gsap.set('.one', {'--p': 1});
      return gsap
        .timeline({defaults: {duration: 1}})
        .to('p', {opacity: 0, x: 5, attr: {'data-a': 5}});
    });
    layer.render(0.5);
    for (const bar of [one, two]) {
      bar.style.color = 'green';
      bar.style.setProperty('--q', '3');
      bar.classList.add('active');
      bar.setAttribute('data-c', 'x');
    }
    layer.render(0.7);

    layer.revert();

    expect(getStyleMap(one)).toEqual({
      opacity: '0.8 ',
      color: 'green ',
      '--q': '3 ',
    });
    expect(getStyleMap(two)).toEqual({color: 'green ', '--q': '3 '});
    expect(one.className).toBe('one active');
    expect(one.getAttribute('data-a')).toBe('1');
    expect(two.hasAttribute('data-a')).toBe(false);
    expect(two.getAttribute('data-c')).toBe('x');
  });

  test('given an element that the choreography does not animate, when other code writes to it, then the revert leaves it alone', () => {
    const chart = addChart();
    const two = getBar(chart, 'two');
    const layer = create(chart, ({gsap}) => gsap.to('.one', {opacity: 0}));
    two.style.opacity = '0.3';
    two.removeAttribute('class');

    layer.revert();

    expect(two.outerHTML).toBe('<p style="opacity: 0.3;"></p>');
  });

  // GSAP forgets these when it puts back the start values of a from tween
  test.each([
    ['--p: 20;', '--p', '--p', 100, '60'],
    [
      'background-color: rgb(200, 0, 0);',
      'background',
      'background-color',
      'rgb(0, 0, 0)',
      'rgb(100, 0, 0)',
    ],
  ])(
    'given an element with "%s", when %s is animated from a value, then it goes towards the authored value',
    (authored, key, name, value, halfway) => {
      const chart = addChart(`style="${authored}"`);
      const layer = create(chart, ({gsap}) =>
        gsap.timeline().from('.one', {[key]: value, duration: 2, ease: 'none'})
      );

      layer.render(1);

      const {style} = getBar(chart);
      expect(style.getPropertyValue(name)).toBe(halfway);
      expect(Object.hasOwn(style, 'removeProperty')).toBe(false);
    }
  );

  test('given an inline matrix that changes between two layers, when built again, then the second one starts from the new matrix', () => {
    const chart = addChart('style="transform: matrix(1, 0, 0, 1, 10, 0)"');
    const fresh = addChart('style="transform: matrix(1, 0, 0, 1, 200, 0)"');
    const build: TBuild = ({gsap}) =>
      gsap.to('.one', {y: 50, duration: 2, ease: 'none'});
    const first = create(chart, build);
    first.render(1);
    first.revert();

    getBar(chart).style.transform = 'matrix(1, 0, 0, 1, 200, 0)';
    create(chart, build).render(1);
    create(fresh, build).render(1);

    expect(getBar(chart).style.transform).toContain('200px, 25px');
    expect(chart.innerHTML).toBe(fresh.innerHTML);
  });

  test('given a page tween after the layer, when the matrix changed since, then that tween starts from the new matrix', () => {
    const chart = addChart('style="transform: matrix(1, 0, 0, 1, 10, 0)"');
    create(chart, ({gsap}) => gsap.to('.one', {y: 50})).revert();
    const bar = getBar(chart);
    bar.style.transform = 'matrix(1, 0, 0, 1, 200, 0)';

    const x = gsap.getProperty(bar, 'x');

    expect(x).toBe(200);
  });

  test('given a page tween on another element inside, when a choreography is created and reverted, then GSAP still knows the transform of that element', () => {
    const chart = addChart();
    const two = getBar(chart, 'two');
    const page = gsap.to(two, {xPercent: -100, duration: 10, ease: 'none'});
    page.pause(5);
    const cache = (two as {_gsap?: {uncache?: number}})._gsap;

    const layer = create(chart, ({gsap}) => gsap.to('.one', {x: 5}));

    expect(cache?.uncache).toBeFalsy();
    expect(gsap.getProperty(two, 'xPercent')).toBe(-50);
    layer.render(0.2);
    layer.revert();
    expect(cache?.uncache).toBeFalsy();
    expect(gsap.getProperty(two, 'xPercent')).toBe(-50);
    page.kill();
  });

  test('given many styled elements inside, when a choreography animates one of them, then the styles of the others are not parsed', () => {
    const chart = addChart('style="--p: 20;"');
    for (let index = 0; index < 50; index++) {
      const item = document.createElement('i');
      item.style.color = 'red';
      chart.append(item);
    }
    const createElement = vi.spyOn(document, 'createElement');

    const layer = create(chart, ({gsap}) => gsap.from('.one', {'--p': 100}));

    expect(createElement.mock.calls.length).toBeLessThan(5);
    layer.render(0.5);
    expect(getBar(chart).style.getPropertyValue('--p')).not.toBe('100');
  });

  test('given an SVG element, when a transform is animated and reverted, then it has exactly the attributes it had', () => {
    const chart = addChart();
    chart.innerHTML =
      '<svg><rect class="one" transform="matrix(1,0,0,1,5,0)"></rect><rect class="two"></rect></svg>';
    for (const rect of chart.querySelectorAll('rect')) {
      const matrix = {a: 1, b: 0, c: 0, d: 1, e: 5, f: 0};
      // jsdom has none of these; without them GSAP does not treat it as SVG
      Object.assign(rect, {
        getCTM: () => ({}),
        transform: {baseVal: {consolidate: () => ({matrix})}},
        getBBox: () => ({x: 0, y: 0, width: 10, height: 10}),
      });
    }
    const authored = chart.outerHTML;
    const layer = create(chart, ({gsap}) =>
      gsap.timeline().from('rect', {x: 50, svgOrigin: '5 5', duration: 1})
    );
    layer.render(0.5);
    expect(getBar(chart).hasAttribute('data-svg-origin')).toBe(true);

    layer.revert();

    expect(chart.outerHTML).toBe(authored);
  });

  test('given a context inside build, when rendered and reverted, then its animations behave like the others', () => {
    const chart = addChart('style="--p: 20;"');
    const authored = chart.outerHTML;
    const callback = vi.fn();
    const layer = create(chart, ({gsap}) => {
      const timeline = gsap.timeline();
      gsap.context(() => {
        timeline.to('.one', {'--p': 5, duration: 2, onInterrupt: callback});
      });
      return timeline;
    });
    layer.render(1);

    layer.revert();

    expect(callback).not.toHaveBeenCalled();
    expect(chart.outerHTML).toBe(authored);
  });

  test('given more than one selected element, when the layer is reverted, then the others are given back exactly as well', () => {
    const charts = [addChart(), addChart()];
    const second = getBar(charts[1]);
    second.style.setProperty('--p', '20');
    const authored = charts[1].outerHTML;
    const layer = create(
      charts[0],
      ({gsap, elements}) =>
        gsap.to(
          elements.map(element => element.firstElementChild),
          {'--p': 5, x: 1}
        ),
      {elements: charts}
    );
    layer.render(0.2);

    layer.revert();

    expect(charts[1].outerHTML).toBe(authored);
  });

  test('given build throws after it changed elements, when created, then they are restored and the error names the choreography', () => {
    const chart = addChart('style="--p: 20;"');
    const authored = chart.outerHTML;
    const cause = new Error('no data');
    const onInterrupt = vi.fn();

    let error: Error | undefined;
    try {
      create(chart, ({gsap}) => {
        gsap.set('.one', {'--p': 5, x: 10});
        gsap
          .timeline({onInterrupt})
          .from('.two', {opacity: 0, onInterrupt, duration: 1});
        throw cause;
      });
    } catch (thrown) {
      error = thrown as Error;
    }

    expect(error?.message).toBe(
      "runChoreography: choreography 'Intro' could not be built: no data"
    );
    expect(error?.cause).toBe(cause);
    expect(onInterrupt).not.toHaveBeenCalled();
    expect(chart.outerHTML).toBe(authored);
    // the context was closed: this tween is not collected by it
    const later = gsap.to({value: 0}, {value: 1});
    expect(gsap.globalTimeline.getChildren()).toEqual([later]);
    later.kill();
  });

  test.each([
    ['undefined', () => undefined],
    ['a promise', async () => gsap.timeline()],
    ['an object with some of the methods', () => ({totalTime() {}})],
  ])(
    'given build returns %s, when created, then it throws, explains the contract and restores the elements',
    (_what, result) => {
      const chart = addChart();
      const authored = chart.outerHTML;
      const onInterrupt = vi.fn();

      expect(() =>
        create(chart, ({gsap}) => {
          gsap.set('.one', {opacity: 0});
          gsap.timeline({onInterrupt}).to('.one', {x: 1, onInterrupt});
          return result();
        })
      ).toThrow(
        /^runChoreography: choreography 'Intro' did not return a GSAP animation.*build.*tween or timeline/
      );

      expect(chart.outerHTML).toBe(authored);
      expect(onInterrupt).not.toHaveBeenCalled();
      gsap.globalTimeline.clear();
    }
  );

  test('given a reverted layer, when render and revert are called, then nothing is written', () => {
    const chart = addChart();
    const authored = chart.outerHTML;
    const layer = create(chart, ({gsap}) => gsap.from('p', {opacity: 0}));
    layer.revert();

    layer.render(0.2);
    layer.revert();

    expect(chart.outerHTML).toBe(authored);
    expect(gsap.globalTimeline.getChildren()).toEqual([]);
  });
});
