import type {TOperation} from '@operation/types.ts';

export interface ISetFocusOperationData {
  /**
   * @dependency
   * @element=a[href], area[href], audio, button, details, dialog, embed, iframe, input, object, select, summary, textarea, video, [tabindex], [contenteditable]
   * @otherwise=nothing
   */
  selectedElement: JQuery;
  /**
   * True to keep the page where it is. By default the browser scrolls the
   * element into view.
   *
   * @erased
   */
  preventScroll?: boolean;
}

/**
 * Sets focus to the selected element, the first one when there are more.
 *
 * During a seek it does nothing: a viewer who drags a scrubber or presses an
 * arrow key on it keeps the focus there, whatever actions the new position
 * starts or ends. Playback, a navigation to a route, a timeline change and user
 * input do move the focus.
 *
 * An element takes the focus when it is a control or a link, or has a
 * `tabindex` (`tabindex="-1"` for a heading), and is neither hidden nor
 * disabled. When it does not take the focus, a warning is logged.
 *
 * @param operationData
 * @returns The operation data without `preventScroll`
 * @throws Error when no element is selected
 *
 * @example
 * ```json
 * [
 *   {"systemName": "selectElement", "operationData": {"selector": "#chapter-title"}},
 *   {"systemName": "setFocus", "operationData": {"preventScroll": true}}
 * ]
 * ```
 *
 * @category Focus
 */
export const setFocus: TOperation<
  ISetFocusOperationData,
  Omit<ISetFocusOperationData, 'preventScroll'>
> = function (operationData: ISetFocusOperationData) {
  const {preventScroll = false, ...result} = operationData;
  const {selectedElement} = result;

  if (!selectedElement || selectedElement.length === 0) {
    throw new Error('setFocus: selectedElement is required');
  }
  if (this.bySeek) {
    return result;
  }

  const element = selectedElement[0];
  element.focus({preventScroll});
  if (!hasFocus(element)) {
    console.warn(
      `setFocus: ${describe(element)} did not take the focus. It has to be a control, a link or an element with a tabindex, and may not be hidden or disabled.`
    );
  }

  return result;
};

/** Also right for an element in a shadow root, whose host the document names */
function hasFocus(element: HTMLElement): boolean {
  const root = element.getRootNode() as Partial<DocumentOrShadowRoot>;
  return root.activeElement === element;
}

function describe({tagName, id}: HTMLElement): string {
  return `<${tagName.toLowerCase()}${id ? ` id="${id}"` : ''}>`;
}
