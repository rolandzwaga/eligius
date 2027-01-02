import {getParsedExpression} from '@operation/helper/expression-cache.ts';
import {findNextFlowControlIndex} from '@operation/helper/flow-control-index.ts';
import {evaluateExpression} from '@operation/helper/parse-expression.ts';
import {removeProperties} from '@operation/helper/remove-operation-properties.ts';
import type {TOperation} from '@operation/types.ts';

export {
  endWhenSystemName,
  otherwiseSystemName,
  whenSystemName,
} from '@operation/helper/flow-control-names.ts';

/**
 * A condition expression, see {@link when} for the grammar.
 */
type TExpression = string;

export interface IWhenOperationData {
  /**
   * @type=ParameterType:expression
   * @required
   * @erased
   */
  expression: TExpression;
}

/**
 * When the given expression evaluates to false, subsequent operations will be skipped
 * until an {@link endWhen} or {@link otherwise} operation is encountered.
 *
 * Practically, this means an `if` or `if`/`else` statement control flow implementation in a list of operations.
 *
 * The expression is passed in as a formatted string. An operand can be one of:
 *
 * 'constant': for a constant string (operators and parentheses inside the quotes are text)
 * "constant": for a constant string as in JSON, so with `\\"` for a quote in it
 * 100: for a constant number (the whole operand must be numeric, `10px` is invalid)
 * true, false, null: for a boolean or null constant
 * $operationData.foo: for an operation data value
 * $globaldata.foo: for a global data value
 * $scope.loopIndex: for a scope value
 * $scope.variables.foo: for a variable set with `setVariable`
 *
 * Any other operand is an error, so a misspelled chain prefix fails instead of being compared
 * as a string.
 *
 * Operands are combined with these operators, from highest to lowest precedence:
 *
 * `**`: power
 * `!`, `-`: negation
 * `*`, `/`, `%`, then `+`, `-`: arithmetic with numbers, as `calc` does it
 * `~`: joins two texts
 * `==`, `!=`, `>`, `<`, `>=`, `<=`: comparison (`==` and `!=` compare strictly, without type
 * conversion; comparisons do not chain, so write `0<$scope.loopIndex && $scope.loopIndex<5`)
 * `&&`: and
 * `||`: or
 *
 * Parentheses group. A bare operand is true when its value is truthy, so `'false'` and `'0'`
 * are true and `0`, `''`, `null` and a missing value are false. `!`, `&&` and `||` always
 * produce `true` or `false`. `!` binds tighter than a comparison: `!$operationdata.a==1`
 * compares `!$operationdata.a` with 1, write `!($operationdata.a==1)` to negate the comparison.
 * `&&` and `||` short-circuit: when the left side decides the result, the right side is not
 * resolved, so `$operationdata.user && $operationdata.user.name=='John'` does not fail when
 * `user` is missing.
 *
 * Arithmetic operators and `~` need a space on both sides, since those characters can also be in
 * a property chain: `$operationdata.a - 1` subtracts, `$operationdata.a-1` is the property `a-1`.
 * See {@link evaluate} for an operation that gives the value of an expression. Nothing in the expression is executed as
 * code, and property chains are resolved with the usual prototype-pollution and global-object
 * guards.
 *
 * @example
 * $scope.variables.foo=='bar'
 * @example
 * $operationdata.isValid==true
 * @example
 * $globalData.foo>$scope.variables.bar
 * @example
 * $operationData.foo!=100
 * @example
 * $scope.variables.position>=10 && $scope.variables.position<12
 * @example
 * ($scope.variables.answered && $scope.variables.score>=5) || $scope.variables.skipped
 * @example
 * !$operationdata.isHidden
 * @example
 * $globaldata.points + 1 > $globaldata.best
 * @example
 * $operationdata.label=='a && b' || $operationdata.label=='(none)'
 *
 * @param operationData
 * @returns
 * @throws When the expression is not a string or is empty, an operand is not one of the forms
 * above, a string is not closed, an operator is unknown or misplaced, or parentheses do not
 * balance. The message names the problem, its 0-based position and the expression, for example
 * `when: unexpected ')' at position 4 in expression '1==1)'.`
 *
 * @category Control Flow
 */
export const when: TOperation<
  IWhenOperationData,
  Omit<IWhenOperationData, 'expression'>
> = function (operationData: IWhenOperationData) {
  // The expression text comes from the configuration, so the parsed tree is
  // cached and shared between executions.
  const condition = getParsedExpression(operationData.expression, 'when');
  const evaluation = evaluateExpression(condition, operationData, this);

  removeProperties(operationData, 'expression');

  this.whenEvaluation = evaluation;

  if (!this.whenEvaluation) {
    // The `otherwise` or `endWhen` that belongs to this `when`, skipping
    // nested when/otherwise/endWhen blocks.
    this.newIndex = findNextFlowControlIndex(
      this.operations,
      this.currentIndex + 1
    );
  }

  return operationData;
};
