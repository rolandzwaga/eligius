export type TArithmeticOperator = '+' | '-' | '*' | '/' | '%' | '**';

const calculations: Record<
  TArithmeticOperator,
  (left: number, right: number) => number
> = {
  '+': (left, right) => left + right,
  '-': (left, right) => left - right,
  '*': (left, right) => left * right,
  '/': (left, right) => left / right,
  '%': (left, right) => left % right,
  '**': (left, right) => left ** right,
};

export const arithmeticOperators = Object.keys(calculations);

export const isArithmeticOperator = (
  value: unknown
): value is TArithmeticOperator =>
  typeof value === 'string' && Object.hasOwn(calculations, value);

/** Calculates with two values as numbers: a text with a number in it counts as that number. */
export const calculate = (
  operator: TArithmeticOperator,
  left: unknown,
  right: unknown
): number => calculations[operator](Number(left), Number(right));
