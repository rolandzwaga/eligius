import {BaseController} from '@controllers/base-controller.ts';
import type {IEventbus} from '@eventbus/types.ts';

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
 * The current progress as a percentage is rendered in the given text element.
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
  private _eventbus: IEventbus | null = null;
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

  attach(eventbus: IEventbus) {
    this.beginAttach(eventbus);
    this.addListener(eventbus, 'timeline-time', this._positionUpdateHandler);
    this.addListener(eventbus, 'timeline-duration', this._durationHandler);

    this._eventbus = eventbus;
    // Read the current duration once; later changes (for example a timeline
    // switch) arrive through 'timeline-duration'.
    this._refreshDuration();

    if (this.selectedElement) {
      this._previousPointerEvents =
        (this.selectedElement[0] as HTMLElement | undefined)?.style
          ?.pointerEvents ?? '';
      this.selectedElement.css({'pointer-events': 'none'});
    }

    const container = this.selectedElement?.parent();

    if (container) {
      const clickHandler = this._clickHandler.bind(this, eventbus, container);
      container.on('click', clickHandler);
      this.eventListeners.push(() => container.off('click', clickHandler));
    }
  }

  detach(eventbus: IEventbus) {
    super.detach(eventbus);
    this._eventbus = null;
    if (this._previousPointerEvents !== null) {
      this.selectedElement?.css('pointer-events', this._previousPointerEvents);
      this._previousPointerEvents = null;
    }
    this._renderedWidth = null;
    this._renderedText = null;
  }

  /**
   * Requests the duration of the active timeline.
   */
  private _refreshDuration() {
    this.duration =
      this._eventbus?.request<number>('timeline-duration-request') ??
      this.duration;
  }

  /**
   * Stores the duration the engine reports when a timeline starts, which
   * changes when the engine switches timelines.
   */
  private _durationHandler(getDuration: (() => number) | undefined) {
    const duration = getDuration?.();
    if (typeof duration === 'number' && Number.isFinite(duration)) {
      this.duration = duration;
    }
  }

  private _positionUpdateHandler(position: number) {
    if (!(this.duration > 0)) {
      return;
    }
    const percentage = clamp((100 / this.duration) * position, 0, 100);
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

  private _clickHandler(eventbus: IEventbus, container: JQuery, event: any) {
    // Measure against the container the handler is bound to, not event.target,
    // which may be a child such as the text element
    const rect = (
      container[0] as HTMLElement | undefined
    )?.getBoundingClientRect();
    if (!rect || !(rect.width > 0) || !(this.duration > 0)) {
      return;
    }

    const x = event.clientX - rect.left; //x position within the container.

    const percentage = clamp((100 / rect.width) * x, 0, 100);
    const position = (this.duration / 100) * percentage;

    // Round to the 0.1s action precision
    eventbus.broadcast('timeline-seek-request', [
      Math.round(position * 10) / 10,
    ]);
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
