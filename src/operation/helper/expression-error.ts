/** What is wrong with a condition expression: an operand that is not one of the known forms, or the rest */
export type TExpressionProblem = 'operand' | 'syntax';

/**
 * Thrown for a condition expression that does not parse. The message names the operation and quotes
 * the whole expression; `problem` is the same without those, for tooling that shows it at the
 * expression itself.
 */
export class ExpressionError extends Error {
  constructor(
    message: string,
    readonly code: TExpressionProblem,
    readonly problem: string,
    /** Where it is in the expression, 0-based */
    readonly position: number
  ) {
    super(message);
    this.name = 'ExpressionError';
  }
}
