import {findForbiddenProperty} from '@operation/helper/chain-cache.ts';
import {getParsedExpression} from '@operation/helper/expression-cache.ts';
import {evaluateExpressionValue} from '@operation/helper/parse-expression.ts';
import {removeProperties} from '@operation/helper/remove-operation-properties.ts';
import type {TOperation} from '@operation/types.ts';
import {isPlainObject} from '@util/guards/is-plain-object.ts';

export interface IEvaluateOperationData {
  /**
   * The expressions, by the name that each value gets in the operation data.
   *
   * @required
   * @erased
   */
  expressions: Record<string, string>;
}

/**
 * Puts the values of one or more expressions in the operation data, each under its own name.
 *
 * An expression is written as for {@link when}: with numbers, quoted texts, property chains,
 * arithmetic (`+`, `-`, `*`, `/`, `%`, `**`), `~` to join texts, comparisons, `!`, `&&`, `||` and
 * parentheses. Arithmetic is done with numbers, as `calc` does: the text `'2'` counts as 2, and a
 * value that is no number gives `NaN`. A missing value or `null` is an empty text for `~`.
 * Comparisons and `!` give `true` or `false`. `&&` and `||` give one of their sides here, so
 * `$globaldata.name || 'nobody'` has a default; in a condition of `when` they give `true` or
 * `false`.
 *
 * All expressions are evaluated before any of the values is set, so an expression does not see the
 * values of the others.
 *
 * @example
 * ```json
 * [
 *   {"systemName": "evaluate", "operationData": {"expressions": {
 *     "points": "$globaldata.points + 1",
 *     "label": "'Score: ' ~ $globaldata.points + 1",
 *     "won": "$globaldata.points + 1 >= 10"
 *   }}},
 *   {"systemName": "setData", "operationData": {"properties": {"$globaldata.points": "$operationdata.points"}}}
 * ]
 * ```
 *
 * @param operationData
 * @throws When `expressions` is not an object, when a name is one that the engine refuses
 * (`__proto__`, `constructor`, `prototype`), or when an expression does not parse. The operation
 * data is not changed then.
 *
 * @category Data
 */
export const evaluate: TOperation<
  IEvaluateOperationData,
  Omit<IEvaluateOperationData, 'expressions'>
> = function (operationData: IEvaluateOperationData) {
  const {expressions} = operationData;
  if (!isPlainObject(expressions)) {
    throw new Error('evaluate: expressions must be an object');
  }

  const values = Object.entries(expressions).map(([name, expression]) => {
    if (findForbiddenProperty(`$operationdata.${name}`) !== undefined) {
      throw new Error(`evaluate: a value cannot have the name '${name}'`);
    }
    return [
      name,
      evaluateExpressionValue(
        getParsedExpression(expression, 'evaluate'),
        operationData,
        this
      ),
    ] as const;
  });

  return Object.assign(
    removeProperties(operationData, 'expressions'),
    Object.fromEntries(values)
  );
};
