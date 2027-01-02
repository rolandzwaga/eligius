import {
  calculate,
  type TArithmeticOperator,
} from '@operation/helper/calculate.ts';
import {ExpressionError} from '@operation/helper/expression-error.ts';
import {
  parseOperand,
  resolveOperand,
  type TOperand,
} from '@operation/helper/parse-operand.ts';
import type {IOperationScope, TOperationData} from '@operation/types.ts';

/**
 * The comparison operators a condition expression supports.
 */
export type TComparisonOperator = '==' | '!=' | '>=' | '<=' | '>' | '<';

/**
 * A node of a parsed expression, see {@link parseExpression}.
 */
export type TExpressionNode =
  | {
      kind: 'operand';
      operand: TOperand;
      /** Where the operand starts in the expression, 0-based */
      position: number;
    }
  | {kind: 'not' | 'negate'; operand: TExpressionNode}
  | {
      kind: 'and' | 'or' | 'join';
      left: TExpressionNode;
      right: TExpressionNode;
    }
  | {
      kind: 'arithmetic';
      operator: TArithmeticOperator;
      left: TExpressionNode;
      right: TExpressionNode;
    }
  | {
      kind: 'comparison';
      operator: TComparisonOperator;
      left: TExpressionNode;
      right: TExpressionNode;
    };

/**
 * The operators whose characters can also be in a property chain or a number. One of them is an
 * operator only when it stands on its own, or when it is a `-` right before a property chain.
 */
type TSpacedSymbol = TArithmeticOperator | '~';

type TSymbol =
  TComparisonOperator | TSpacedSymbol | '&&' | '||' | '!' | '(' | ')';

type TToken =
  | {type: 'symbol'; text: TSymbol; position: number}
  | {type: 'operand'; text: string; position: number; operand: TOperand};

// Longest first, so '!=' is not read as '!' followed by '=', and '>=' not as '>' and '='.
const symbols: readonly TSymbol[] = [
  '&&',
  '||',
  '==',
  '!=',
  '>=',
  '<=',
  '>',
  '<',
  '!',
  '(',
  ')',
];

const comparisonOperators: ReadonlySet<string> = new Set<TComparisonOperator>([
  '==',
  '!=',
  '>=',
  '<=',
  '>',
  '<',
]);

const spacedSymbols: ReadonlySet<string> = new Set<TSpacedSymbol>([
  '+',
  '-',
  '*',
  '/',
  '%',
  '**',
  '~',
]);

const isSpacedSymbol = (text: string): text is TSpacedSymbol =>
  spacedSymbols.has(text);

const sumOperators: ReadonlySet<string> = new Set(['+', '-']);
const productOperators: ReadonlySet<string> = new Set(['*', '/', '%']);

// Characters that end an unquoted operand.
const delimiterPattern = /[\s()!=<>&|]/;

function isDelimiter(char: string | undefined): boolean {
  return char === undefined || delimiterPattern.test(char);
}

/**
 * Parses an expression into a tree that {@link evaluateExpression} and
 * {@link evaluateExpressionValue} evaluate.
 *
 * The grammar, from lowest to highest precedence:
 *
 * ```
 * or         := and ('||' and)*
 * and        := comparison ('&&' comparison)*
 * comparison := join (('==' | '!=' | '>=' | '<=' | '>' | '<') join)?
 * join       := sum ('~' sum)*
 * sum        := product (('+' | '-') product)*
 * product    := unary (('*' | '/' | '%') unary)*
 * unary      := ('!' | '-') unary | power
 * power      := primary ('**' unary)?
 * primary    := '(' or ')' | operand
 * ```
 *
 * Operands are parsed by {@link parseOperand}: numbers, quoted strings, `true`,
 * `false`, `null` and `$operationdata.`, `$globaldata.` or `$scope.` property chains.
 * Inside a quoted string, operators and parentheses are part of the text. A single quote ends
 * the string only when it is followed by whitespace, an operator, a parenthesis or the end of the
 * expression, so an apostrophe inside the text (`'it's'`) needs no escaping. A string in double
 * quotes is a JSON string, so it can have any text in it: `"a' b"`, `"say \\"hi\\""`.
 *
 * `+`, `-`, `*`, `/`, `%`, `**` and `~` need a space on both sides, since a property chain and a
 * number can have those characters in them: `$scope.a - 1` subtracts, `$scope.a-1` is the property
 * `a-1`.
 *
 * Comparisons do not chain (`1<x<3` is an error, write `1<x && x<3`). Nothing in the expression is executed as code.
 *
 * @param expression The expression text.
 * @param operationName The operation parsing the expression, named in the error messages.
 * @returns The root node of the parsed expression.
 * @throws {ExpressionError} When the expression is not a string or is empty, contains an unknown operand, an
 * unterminated string, an unknown or misplaced operator, or unbalanced parentheses. The message
 * names the operation, the problem, its position (0-based) and the expression.
 *
 * @example
 * parseExpression("$scope.variables.score>=5 && !$operationdata.skipped", 'when');
 */
export function parseExpression(
  expression: string,
  operationName: string
): TExpressionNode {
  if (typeof expression !== 'string') {
    const problem = `expression must be a string, received ${expression === null ? 'null' : typeof expression}.`;
    throw new ExpressionError(
      `${operationName}: ${problem}`,
      'syntax',
      problem,
      0
    );
  }

  const tokens = tokenize(expression, operationName);
  if (!tokens.length) {
    throw new ExpressionError(
      `${operationName}: empty expression '${expression}'.`,
      'syntax',
      'empty expression',
      0
    );
  }

  let index = 0;

  const fail = (message: string, position: number, hint?: string): never => {
    throw syntaxError(operationName, expression, message, position, hint);
  };

  const unexpected = (token: TToken | undefined, hint?: string): never =>
    token
      ? fail(`unexpected '${token.text}'`, token.position, hint)
      : fail('unexpected end of expression', expression.length, hint);

  const peekSymbol = (): TSymbol | undefined => {
    const token = tokens[index];
    return token?.type === 'symbol' ? token.text : undefined;
  };

  const parseOr = (): TExpressionNode => {
    let left = parseAnd();
    while (peekSymbol() === '||') {
      index++;
      left = {kind: 'or', left, right: parseAnd()};
    }
    return left;
  };

  const parseAnd = (): TExpressionNode => {
    let left = parseComparison();
    while (peekSymbol() === '&&') {
      index++;
      left = {kind: 'and', left, right: parseComparison()};
    }
    return left;
  };

  const parseComparison = (): TExpressionNode => {
    const left = parseJoin();
    const operator = peekSymbol();
    if (operator && comparisonOperators.has(operator)) {
      index++;
      return {
        kind: 'comparison',
        operator: operator as TComparisonOperator,
        left,
        right: parseJoin(),
      };
    }
    return left;
  };

  const parseJoin = (): TExpressionNode => {
    let left = parseSum();
    while (peekSymbol() === '~') {
      index++;
      left = {kind: 'join', left, right: parseSum()};
    }
    return left;
  };

  const parseArithmetic = (
    operators: ReadonlySet<string>,
    parseSide: () => TExpressionNode
  ): TExpressionNode => {
    let left = parseSide();
    for (
      let operator = peekSymbol();
      operator && operators.has(operator);
      operator = peekSymbol()
    ) {
      index++;
      left = {
        kind: 'arithmetic',
        operator: operator as TArithmeticOperator,
        left,
        right: parseSide(),
      };
    }
    return left;
  };

  const parseSum = () => parseArithmetic(sumOperators, parseProduct);

  const parseProduct = () => parseArithmetic(productOperators, parseUnary);

  const parseUnary = (): TExpressionNode => {
    if (peekSymbol() === '!') {
      index++;
      return {kind: 'not', operand: parseUnary()};
    }
    if (peekSymbol() === '-') {
      index++;
      return {kind: 'negate', operand: parseUnary()};
    }
    return parsePower();
  };

  const parsePower = (): TExpressionNode => {
    const left = parsePrimary();
    if (peekSymbol() !== '**') {
      return left;
    }
    index++;
    return {
      kind: 'arithmetic',
      operator: '**',
      left,
      right: parseUnary(),
    };
  };

  const parsePrimary = (): TExpressionNode => {
    const token = tokens[index];
    if (token?.type === 'operand') {
      index++;
      return {
        kind: 'operand',
        operand: token.operand,
        position: token.position,
      };
    }
    if (token?.text === '(') {
      index++;
      const node = parseOr();
      const closing = tokens[index];
      if (!closing) {
        return fail("missing ')' for the '('", token.position);
      }
      if (closing.text !== ')') {
        return unexpected(closing, "Expected ')' or an operator.");
      }
      index++;
      return node;
    }
    return unexpected(token);
  };

  const root = parseOr();
  if (index < tokens.length) {
    const token = tokens[index];
    const hint =
      token.text === ')'
        ? "It has no matching '('."
        : token.type === 'symbol' && comparisonOperators.has(token.text)
          ? 'Comparisons do not chain, combine them with && or use parentheses.'
          : token.type === 'operand' && /^[-+]/.test(token.text)
            ? `Write a space after the '${token.text[0]}'.`
            : 'Expected && or || between the parts of the condition.';
    unexpected(token, hint);
  }
  return root;
}

function syntaxError(
  operationName: string,
  expression: string,
  message: string,
  position: number,
  hint?: string
): ExpressionError {
  const end = hint ? ` ${hint}` : '';
  return new ExpressionError(
    `${operationName}: ${message} at position ${position} in expression '${expression}'.${end}`,
    'syntax',
    `${message} at position ${position}.${end}`,
    position
  );
}

/**
 * Splits the expression into symbols and operands. Operands are parsed with
 * {@link parseOperand}, so the operand grammar has one source.
 */
function tokenize(expression: string, operationName: string): TToken[] {
  const tokens: TToken[] = [];
  let i = 0;
  while (i < expression.length) {
    const char = expression[i];

    if (/\s/.test(char)) {
      i++;
      continue;
    }

    const symbol = symbols.find(s => expression.startsWith(s, i));
    if (symbol) {
      tokens.push({type: 'symbol', text: symbol, position: i});
      i += symbol.length;
      continue;
    }

    if (char === '=' || char === '&' || char === '|') {
      throw syntaxError(
        operationName,
        expression,
        `unexpected '${char}'`,
        i,
        `Did you mean '${char}${char}'?`
      );
    }

    const end =
      char === "'"
        ? endOfString(expression, i)
        : char === '"'
          ? endOfJsonString(expression, i)
          : endOfWord(expression, i);
    if (end < 0) {
      throw syntaxError(operationName, expression, 'unterminated string', i);
    }

    const text = expression.substring(i, end);
    const operator = text.startsWith('-$') ? '-' : text;
    if (isSpacedSymbol(operator)) {
      tokens.push({type: 'symbol', text: operator, position: i});
      i += operator.length;
      continue;
    }

    tokens.push({
      type: 'operand',
      text,
      position: i,
      operand: parseOperand(text, operationName, expression, i),
    });
    i = end;
  }
  return tokens;
}

/**
 * Returns the index after the quote that closes the string starting at `start`, or -1 when the
 * string is not closed. A quote closes the string only when a delimiter or the end follows it.
 */
function endOfString(expression: string, start: number): number {
  for (let i = start + 1; i < expression.length; i++) {
    if (expression[i] === "'" && isDelimiter(expression[i + 1])) {
      return i + 1;
    }
  }
  return -1;
}

/** The same for a string in double quotes, in which a backslash escapes the next character. */
function endOfJsonString(expression: string, start: number): number {
  for (let i = start + 1; i < expression.length; i++) {
    if (expression[i] === '\\') {
      i++;
    } else if (expression[i] === '"') {
      return i + 1;
    }
  }
  return -1;
}

function endOfWord(expression: string, start: number): number {
  let i = start;
  while (i < expression.length && !isDelimiter(expression[i])) {
    i++;
  }
  return i;
}

/** A property chain that an expression reads, and where it starts */
export interface IExpressionChain {
  chain: string;
  position: number;
}

/** The property chains in a parsed expression, in the order they are written. */
export function findExpressionChains(
  node: TExpressionNode
): IExpressionChain[] {
  switch (node.kind) {
    case 'operand':
      return node.operand.kind === 'chain'
        ? [{chain: node.operand.chain, position: node.position}]
        : [];
    case 'not':
    case 'negate':
      return findExpressionChains(node.operand);
    default:
      return [
        ...findExpressionChains(node.left),
        ...findExpressionChains(node.right),
      ];
  }
}

/**
 * Evaluates a parsed expression as a condition.
 *
 * `&&` and `||` short-circuit: the right side is not resolved when the left side already
 * decides the result, so a property chain on the right that cannot be resolved is not read.
 * `&&`, `||` and `!` work on truthiness and produce `true` or `false`. A bare operand is
 * tested for truthiness. Comparisons work as before: `==` and `!=` compare strictly,
 * `<`, `<=`, `>` and `>=` use JavaScript ordering.
 *
 * @param node The expression returned by {@link parseExpression}.
 * @param operationData The operation data `$operationdata` chains are resolved against.
 * @param scope The scope `$scope` chains are resolved against.
 * @returns Whether the expression is true.
 * @throws When a property chain that is evaluated cannot be resolved or is not allowed.
 */
export function evaluateExpression(
  node: TExpressionNode,
  operationData: TOperationData,
  scope: IOperationScope
): boolean {
  return Boolean(evaluateNode(node, operationData, scope, false));
}

/**
 * The value of a parsed expression. Arithmetic is done with numbers, as `calc` does: a text with a
 * number in it counts as that number, and anything else gives `NaN`. `~` joins texts, in which a
 * missing value or `null` is an empty text. `&&` and `||` give one of their sides, as in
 * JavaScript, so `$globaldata.name || 'nobody'` has a default. The rest is as in
 * {@link evaluateExpression}.
 */
export function evaluateExpressionValue(
  node: TExpressionNode,
  operationData: TOperationData,
  scope: IOperationScope
): unknown {
  return evaluateNode(node, operationData, scope, true);
}

/** `sides`: `&&` and `||` give one of their sides, instead of `true` or `false` */
function evaluateNode(
  node: TExpressionNode,
  operationData: TOperationData,
  scope: IOperationScope,
  sides: boolean
): unknown {
  const sideOf = (part: TExpressionNode) =>
    evaluateNode(part, operationData, scope, sides);

  switch (node.kind) {
    case 'operand':
      return resolveOperand(node.operand, operationData, scope);
    case 'not':
      return !sideOf(node.operand);
    case 'negate':
      return -Number(sideOf(node.operand));
    case 'join':
      return [sideOf(node.left), sideOf(node.right)].join('');
    case 'arithmetic':
      return calculate(node.operator, sideOf(node.left), sideOf(node.right));
    case 'and': {
      const left = sideOf(node.left);
      const value = left ? sideOf(node.right) : left;
      return sides ? value : Boolean(value);
    }
    case 'or': {
      const left = sideOf(node.left);
      const value = left ? left : sideOf(node.right);
      return sides ? value : Boolean(value);
    }
    case 'comparison':
      return comparisons[node.operator](sideOf(node.left), sideOf(node.right));
  }
}

const comparisons: Record<
  TComparisonOperator,
  (left: any, right: any) => boolean
> = {
  '==': (left, right) => left === right,
  '!=': (left, right) => left !== right,
  '>=': (left, right) => left >= right,
  '<=': (left, right) => left <= right,
  '>': (left, right) => left > right,
  '<': (left, right) => left < right,
};
