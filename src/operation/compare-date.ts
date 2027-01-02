import {removeProperties} from '@operation/helper/remove-operation-properties.ts';
import {toDate} from '@operation/helper/to-date.ts';
import type {TOperation} from '@operation/types.ts';

export interface ICompareDateOperationData {
  /**
   * @required
   * @erased
   * @unit=timestamp
   * @atLeast=-8640000000000000
   * @atMost=8640000000000000
   * @otherwise=throws
   */
  date1: Date | string | number;
  /**
   * @required
   * @erased
   * @unit=timestamp
   * @atLeast=-8640000000000000
   * @atMost=8640000000000000
   * @otherwise=throws
   */
  date2: Date | string | number;
  /**
   * @output
   * @unit=none
   */
  comparison?: number;
  /**
   * @output
   */
  isEqual?: boolean;
  /**
   * @output
   */
  isBefore?: boolean;
  /**
   * @output
   */
  isAfter?: boolean;
}

/**
 * Compares two dates.
 * comparison: -1 (before), 0 (equal), 1 (after)
 *
 * @category Date
 */
export const compareDate: TOperation<
  ICompareDateOperationData,
  Omit<ICompareDateOperationData, 'date1' | 'date2'>
> = (operationData: ICompareDateOperationData) => {
  const {date1, date2} = operationData;

  if (date1 == null || date1 === '' || date2 == null || date2 === '') {
    throw new Error('compareDate: both dates are required');
  }

  const dateObj1 = toDate(date1);
  const dateObj2 = toDate(date2);

  if (Number.isNaN(dateObj1.getTime()) || Number.isNaN(dateObj2.getTime())) {
    throw new Error('compareDate: invalid date');
  }

  const time1 = dateObj1.getTime();
  const time2 = dateObj2.getTime();

  operationData.comparison = time1 < time2 ? -1 : time1 > time2 ? 1 : 0;
  operationData.isEqual = time1 === time2;
  operationData.isBefore = time1 < time2;
  operationData.isAfter = time1 > time2;

  removeProperties(operationData, 'date1', 'date2');

  return operationData;
};
