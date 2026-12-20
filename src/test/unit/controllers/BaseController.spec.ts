import {BaseController} from '@controllers/base-controller.js';
import type {IEventbus} from '@eventbus/types.js';
import type {TOperationData} from '@operation/types.js';
import {createMockTimelineAction} from '@test/fixtures/action-factory.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {createMockEventbus} from '@test/fixtures/eventbus-factory.js';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import type {IEngineServices} from '@/engine-services.ts';
import type {
  IFrameInfo,
  IFrameSubscriptionOptions,
  IParameterTarget,
  TFrameHandler,
  TParameterValue,
} from '@/types.ts';

// Concrete implementation for testing that exposes protected methods through public attach()
class TestController extends BaseController<TOperationData> {
  name = 'TestController';
  initCalled = false;
  attachCalled = false;

  // Store handlers to register during attach - allows testing addListener behavior
  private pendingListeners: Array<{
    eventName: string;
    handler: (...args: any[]) => void;
  }> = [];

  init(operationData: TOperationData): void {
    this.operationData = operationData;
    this.initCalled = true;
  }

  // Queue a listener to be added during attach()
  queueListener(eventName: string, handler: (...args: any[]) => void): void {
    this.pendingListeners.push({eventName, handler});
  }

  attach(eventbus: IEventbus): void {
    this.attachCalled = true;
    // Register all queued listeners using the protected addListener method
    this.pendingListeners.forEach(({eventName, handler}) => {
      this.addListener(eventbus, eventName as any, handler);
    });
  }
}

describe('BaseController', () => {
  let controller: TestController;
  let mockEventbus: IEventbus;

  beforeEach(() => {
    controller = new TestController();
    mockEventbus = createMockEventbus();
  });

  describe('addListener (via attach)', () => {
    it('should register event handlers that get called on broadcast', () => {
      const handler = vi.fn();
      controller.queueListener('test-event', handler);

      controller.attach(mockEventbus);
      mockEventbus.broadcast('test-event' as any, ['arg1', 'arg2']);

      expect(handler).toHaveBeenCalledWith('arg1', 'arg2');
    });

    it('should bind handler to controller instance', () => {
      const testMethod = vi.fn(function (this: TestController) {
        expect(this).toBe(controller);
      });
      controller.queueListener('test-event', testMethod);

      controller.attach(mockEventbus);
      mockEventbus.broadcast('test-event' as any, []);

      expect(testMethod).toHaveBeenCalled();
    });

    it('should track multiple listeners for cleanup', () => {
      const handler1 = vi.fn();
      const handler2 = vi.fn();
      controller.queueListener('event1', handler1);
      controller.queueListener('event2', handler2);

      controller.attach(mockEventbus);

      // Both handlers should be called
      mockEventbus.broadcast('event1' as any, []);
      mockEventbus.broadcast('event2' as any, []);

      expect(handler1).toHaveBeenCalledTimes(1);
      expect(handler2).toHaveBeenCalledTimes(1);

      // After detach, neither should be called
      controller.detach(mockEventbus);
      mockEventbus.broadcast('event1' as any, []);
      mockEventbus.broadcast('event2' as any, []);

      expect(handler1).toHaveBeenCalledTimes(1); // Still 1, not 2
      expect(handler2).toHaveBeenCalledTimes(1); // Still 1, not 2
    });
  });

  describe('typed addListener', () => {
    it('given a handler whose parameters do not match the event arguments, when it is registered, then the compiler rejects it', () => {
      class TypedController extends BaseController<TOperationData> {
        name = 'TypedController';
        init(): void {}
        attach(eventbus: IEventbus): void {
          this.addListener(eventbus, 'timeline-time', this.onTime);
          // @ts-expect-error timeline-time passes a number, not a string
          this.addListener(eventbus, 'timeline-time', this.onText);
        }
        onTime(_position: number) {}
        onText(_text: string) {}
      }
      const typed = new TypedController();

      typed.attach(mockEventbus);

      expect(mockEventbus.on).toHaveBeenCalledTimes(2);
    });
  });

  describe('attached-state guard', () => {
    class GuardedController extends TestController {
      attach(eventbus: IEventbus): void {
        this.beginAttach(eventbus);
        super.attach(eventbus);
      }
    }

    it('given an attached controller, when attach is called again, then every listener is registered once', () => {
      const guarded = new GuardedController();
      const handler = vi.fn();
      guarded.queueListener('test-event', handler);

      guarded.attach(mockEventbus);
      guarded.attach(mockEventbus);
      mockEventbus.broadcast('test-event' as any, []);

      expect(handler).toHaveBeenCalledTimes(1);
    });

    it('given a controller attached twice, when it is detached, then no listener remains', () => {
      const guarded = new GuardedController();
      const handler = vi.fn();
      guarded.queueListener('test-event', handler);

      guarded.attach(mockEventbus);
      guarded.attach(mockEventbus);
      guarded.detach(mockEventbus);
      mockEventbus.broadcast('test-event' as any, []);

      expect(handler).not.toHaveBeenCalled();
    });
  });

  describe('addFrameListener', () => {
    class FrameController extends BaseController<TOperationData> {
      name = 'FrameController';
      frames: IFrameInfo[] = [];
      receivers: unknown[] = [];

      constructor(private readonly options?: IFrameSubscriptionOptions) {
        super();
      }

      init(operationData: TOperationData): void {
        this.operationData = operationData;
      }

      attach(eventbus: IEventbus, services: IEngineServices): void {
        this.beginAttach(eventbus);
        this.addFrameListener(services, this.onFrame, this.options);
      }

      private onFrame(frame: IFrameInfo): void {
        this.receivers.push(this);
        this.frames.push({...frame});
      }
    }

    /**
     * Wraps the mock's onFrame so every subscribe and remove is logged in
     * call order.
     */
    function logSubscriptions(
      services: ReturnType<typeof createMockServices>
    ): string[] {
      const log: string[] = [];
      const original = services.onFrame.getMockImplementation() as (
        handler: TFrameHandler,
        options?: IFrameSubscriptionOptions
      ) => () => void;
      let count = 0;
      services.onFrame.mockImplementation(
        (handler: TFrameHandler, options?: IFrameSubscriptionOptions) => {
          const index = count++;
          log.push(`subscribe ${index}`);
          const remove = original(handler, options);
          return () => {
            log.push(`remove ${index}`);
            remove();
          };
        }
      );
      return log;
    }

    it('given an attached controller, when addFrameListener is used and the mock emits a frame, then the handler receives it', () => {
      const services = createMockServices();
      const frameController = new FrameController();

      frameController.attach(mockEventbus, services);
      services.emitFrame({position: 2.5, cause: 'seek', jump: true});

      expect(frameController.frames).toHaveLength(1);
      expect(frameController.frames[0]).toMatchObject({
        position: 2.5,
        cause: 'seek',
        jump: true,
      });
    });

    it('given a frame listener, when a frame arrives, then the handler runs bound to the controller', () => {
      const services = createMockServices();
      const frameController = new FrameController();

      frameController.attach(mockEventbus, services);
      services.emitFrame();

      expect(frameController.receivers).toEqual([frameController]);
    });

    it('given subscription options, when addFrameListener is used, then they are passed to services.onFrame', () => {
      const services = createMockServices();
      const options: IFrameSubscriptionOptions = {
        phase: 'overlay',
        onlyOnChange: true,
      };
      const frameController = new FrameController(options);

      frameController.attach(mockEventbus, services);

      expect(services.onFrame).toHaveBeenCalledTimes(1);
      expect(services.onFrame).toHaveBeenCalledWith(
        expect.any(Function),
        options
      );
    });

    it('given a frame listener, when detach() is called, then the remover returned by services.onFrame is called', () => {
      const services = createMockServices();
      const log = logSubscriptions(services);
      const frameController = new FrameController();
      frameController.attach(mockEventbus, services);

      frameController.detach(mockEventbus);
      services.emitFrame();

      expect(log).toEqual(['subscribe 0', 'remove 0']);
      expect(frameController.frames).toHaveLength(0);
    });

    it('given an attached controller with a frame listener, when attach runs again, then the first subscription is removed before the new one is added', () => {
      const services = createMockServices();
      const log = logSubscriptions(services);
      const frameController = new FrameController();
      frameController.attach(mockEventbus, services);

      frameController.attach(mockEventbus, services);
      services.emitFrame();

      expect(log).toEqual(['subscribe 0', 'remove 0', 'subscribe 1']);
      expect(frameController.frames).toHaveLength(1);
    });

    it('given a detached frame listener, when detach() is called again, then the remover is not called a second time', () => {
      const services = createMockServices();
      const log = logSubscriptions(services);
      const frameController = new FrameController();
      frameController.attach(mockEventbus, services);

      frameController.detach(mockEventbus);
      frameController.detach(mockEventbus);

      expect(log).toEqual(['subscribe 0', 'remove 0']);
    });
  });

  describe('addParameterTarget', () => {
    class SceneController extends BaseController<TOperationData> {
      name = 'SceneController';
      readonly values: Array<[string, TParameterValue]> = [];
      readonly target: IParameterTarget = {
        parameterNames: ['distance'],
        setParameter: (name, value) => {
          this.values.push([name, value]);
        },
      };

      init(operationData: TOperationData): void {
        this.operationData = operationData;
      }

      attach(eventbus: IEventbus, services: IEngineServices): void {
        this.beginAttach(eventbus);
        this.addParameterTarget(services, 'globe', this.target);
      }
    }

    it('given an attached controller, when addParameterTarget was called, then the registry finds the target', () => {
      const services = createMockServices();
      const scene = new SceneController();

      scene.attach(mockEventbus, services);

      expect(services.getParameterRegistry().find('globe')).toBe(scene.target);
    });

    it('given a controller that called addParameterTarget, when detached, then the target is unregistered', () => {
      const services = createMockServices();
      const scene = new SceneController();
      scene.attach(mockEventbus, services);

      scene.detach(mockEventbus);

      expect(services.getParameterRegistry().find('globe')).toBeUndefined();
    });

    it('given an attached controller, when attach runs again, then the target is registered again without a duplicate-name error', () => {
      const services = createMockServices();
      const scene = new SceneController();
      scene.attach(mockEventbus, services);

      expect(() => scene.attach(mockEventbus, services)).not.toThrow();
      expect(services.getParameterRegistry().find('globe')).toBe(scene.target);
    });

    it('given a target name that is already registered, when addParameterTarget is called, then it throws and the listener list is unchanged', () => {
      const services = createMockServices();
      services
        .getParameterRegistry()
        .register('globe', {setParameter: () => {}});
      const scene = new SceneController();

      expect(() => scene.attach(mockEventbus, services)).toThrow(
        "A parameter target named 'globe' is already registered"
      );
      expect((scene as any).eventListeners).toHaveLength(0);
    });

    it('given a controller registered as a target, when a binding is added and a frame emitted, then the controller receives the value', () => {
      const services = createMockServices();
      const scene = new SceneController();
      scene.attach(mockEventbus, services);
      const action = createMockTimelineAction({start: 0, end: 10});
      void action.start();

      services.getParameterRegistry().bind({
        target: 'globe',
        parameter: 'distance',
        from: 10,
        to: 20,
        easing: 'linear',
        action,
        runId: action.runId,
      });
      services.emitFrame({position: 5, positionDelta: 0.1, duration: 20});

      expect(scene.values).toEqual([['distance', 15]]);
    });
  });

  describe('detach', () => {
    it('should remove all event listeners', () => {
      const handler = vi.fn();
      controller.queueListener('test-event', handler);

      controller.attach(mockEventbus);

      // Handler should be called before detach
      mockEventbus.broadcast('test-event' as any, []);
      expect(handler).toHaveBeenCalledTimes(1);

      // After detach, handler should not be called
      controller.detach(mockEventbus);
      mockEventbus.broadcast('test-event' as any, []);

      expect(handler).toHaveBeenCalledTimes(1); // Still 1, not 2
    });

    it('should prevent memory leaks by removing all listeners', () => {
      const handler1 = vi.fn();
      const handler2 = vi.fn();
      const handler3 = vi.fn();

      controller.queueListener('event1', handler1);
      controller.queueListener('event2', handler2);
      controller.queueListener('event3', handler3);

      controller.attach(mockEventbus);
      controller.detach(mockEventbus);

      // None of the handlers should be called after detach
      mockEventbus.broadcast('event1' as any, []);
      mockEventbus.broadcast('event2' as any, []);
      mockEventbus.broadcast('event3' as any, []);

      expect(handler1).not.toHaveBeenCalled();
      expect(handler2).not.toHaveBeenCalled();
      expect(handler3).not.toHaveBeenCalled();
    });

    it('should allow safe multiple detach calls', () => {
      const handler = vi.fn();
      controller.queueListener('test-event', handler);

      controller.attach(mockEventbus);
      controller.detach(mockEventbus);
      controller.detach(mockEventbus); // Second detach should not throw

      mockEventbus.broadcast('test-event' as any, []);
      expect(handler).not.toHaveBeenCalled();
    });
  });

  describe('IController implementation', () => {
    it('should implement required init method', () => {
      const operationData = {test: 'data'};
      controller.init(operationData);

      expect(controller.initCalled).toBe(true);
      expect(controller.operationData).toEqual(operationData);
    });

    it('should implement required attach method', () => {
      controller.attach(mockEventbus);

      expect(controller.attachCalled).toBe(true);
    });

    it('should have name property', () => {
      expect(controller.name).toBe('TestController');
    });
  });
});
