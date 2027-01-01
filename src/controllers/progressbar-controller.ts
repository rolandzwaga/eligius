import {BaseController} from '@controllers/base-controller.ts';
import {PLAYBACK_EVENTS, readPlayback} from '@controllers/helper/playback.ts';
import type {IEventbus} from '@eventbus/types.ts';
import type {IEngineServices} from '@/engine-services.ts';

export interface IProgressbarControllerOperationData {
  /**
   * @dependency
   */
  selectedElement: JQuery;
  /**
   * @dependency
   */
  textElement: JQuery;
}

/**
 * This controller renders a progressbar that displays the progress of the current timeline in the given selected element.
 *
 * The current progress as a percentage is rendered in the given text element. Both follow the
 * timeline while it plays, and after a seek, a stop and a switch to another timeline.
 */
export class ProgressbarController extends BaseController<IProgressbarControllerOperationData> {
  /**
   * The configuration keys `addControllerToElement` deletes from the
   * operation data after a successful attach (see `TControllerClass`)
   */
  static readonly configurationKeys =
    [] as const satisfies readonly (keyof IProgressbarControllerOperationData)[];

  name: string = 'ProgressbarController';
  selectedElement: JQuery | null = null;
  textElement: JQuery | null = null;
  duration: number = 0;
  /** The inline pointer-events value attach() replaced, restored on detach */
  private _previousPointerEvents: string | null = null;
  /** The last width and text written, so unchanged values are not rewritten */
  private _renderedWidth: string | null = null;
  private _renderedText: string | null = null;

  init(operationData: IProgressbarControllerOperationData) {
    this.operationData = {...operationData};
    this.selectedElement = operationData.selectedElement;
    this.textElement = operationData.textElement;
  }

  attach(eventbus: IEventbus, services: IEngineServices) {
    this.beginAttach(eventbus);
    const refresh = () => this._show(eventbus, services);
    for (const eventName of PLAYBACK_EVENTS) {
      this.addListener(eventbus, eventName, refresh);
    }
    refresh();

    if (this.selectedElement) {
      this._previousPointerEvents =
        (this.selectedElement[0] as HTMLElement | undefined)?.style
          ?.pointerEvents ?? '';
      this.selectedElement.css({'pointer-events': 'none'});
    }

    const container = this.selectedElement?.parent();

    if (container) {
      const clickHandler = this._clickHandler.bind(
        this,
        eventbus,
        services,
        container
      );
      container.on('click', clickHandler);
      this.eventListeners.push(() => container.off('click', clickHandler));
    }
  }

  detach(eventbus: IEventbus) {
    super.detach(eventbus);
    if (this._previousPointerEvents !== null) {
      this.selectedElement?.css('pointer-events', this._previousPointerEvents);
      this._previousPointerEvents = null;
    }
    this._renderedWidth = null;
    this._renderedText = null;
  }

  /** Shows the progress at this moment */
  private _show(eventbus: IEventbus, services: IEngineServices) {
    const {position, duration} = readPlayback(eventbus, services);
    this.duration = duration;
    if (duration === 0 && this._renderedWidth === null) {
      // Nothing to show yet
      return;
    }
    const percentage =
      duration === 0 ? 0 : clamp((100 / duration) * position, 0, 100);
    // 'timeline-time' arrives once per position source update (every 100 ms
    // tick for RafPositionSource, every 'timeupdate' for video), not every
    // display frame; display-rate updates would subscribe through
    // addFrameListener. Only touch the DOM when the rendered value changes.
    // A 0.1% width step is at most a pixel or two.
    const width = `${Math.round(percentage * 10) / 10}%`;
    if (width !== this._renderedWidth) {
      this._renderedWidth = width;
      this.selectedElement?.css('width', width);
    }
    const text = `${Math.floor(percentage)}%`;
    if (text !== this._renderedText) {
      this._renderedText = text;
      this.textElement?.text(text);
    }
  }

  private _clickHandler(
    eventbus: IEventbus,
    services: IEngineServices,
    container: JQuery,
    event: any
  ) {
    // Measure against the container the handler is bound to, not event.target,
    // which may be a child such as the text element
    const rect = (
      container[0] as HTMLElement | undefined
    )?.getBoundingClientRect();
    const {duration} = readPlayback(eventbus, services);
    if (!rect || !(rect.width > 0) || duration === 0) {
      return;
    }

    const x = event.clientX - rect.left; //x position within the container.

    const percentage = clamp((100 / rect.width) * x, 0, 100);
    const position = (duration / 100) * percentage;

    // Round to the 0.1s action precision
    eventbus.broadcast('timeline-seek-request', [
      Math.round(position * 10) / 10,
    ]);
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
