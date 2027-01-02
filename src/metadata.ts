/**
 * Metadata-only entry point (`eligius/metadata`).
 *
 * This re-exports the operation / controller / event metadata namespaces
 * and their types. The metadata is pure data — each descriptor file imports the
 * operation's data interface as a `type` (erased at build), never the operation
 * implementation — so this entry is bundled into its own chunk that does NOT
 * import jquery / lottie-web.
 *
 * It also has the small, DOM-free rules such tooling needs without the linter
 * and its `ConfigurationResolver`: `findFlowControlProblems`, `findLanguage`,
 * `findClosestNames` (the "did you mean" of the engine), `RESOLVING_FIELDS` and
 * `isPropertyChain` (which fields of an operation take a property chain, and
 * what one is), `findTweenProblems` (what is refused in the vars of a `tween`),
 * `findDataTargetProblem` (what `setData` cannot write),
 * `findForbiddenProperty` (the names that no property chain may have),
 * `parseExpression`, `findExpressionChains` and `ExpressionError` (the
 * condition of a `when`),
 * and `splitShortcuts` and `findInvalidKeyName` (the keys of
 * `KeyboardController`).
 *
 * Importing from the main `eligius` entry evaluates the full engine bundle,
 * which pulls in jquery@4 — and jquery@4 throws `jQuery requires a window with a
 * document` the instant it is evaluated in a DOM-less Node context. Tooling that
 * only needs metadata (code generators, completion providers, DSL compilers)
 * should import from `eligius/metadata` so it works in plain Node without a DOM.
 */
export * as ctrlmetadata from '@controllers/metadata/index.ts';
export * from '@controllers/metadata/types.ts';
export * as eventmetadata from '@eventbus/events/metadata/index.ts';
export * from '@eventbus/events/metadata/types.ts';
export {RESOLVING_FIELDS} from '@lint/resolving-fields.ts';
export {
  findLanguage,
  type IConfiguredLanguages,
} from '@locale/find-language.ts';
export {
  findForbiddenProperty,
  isPropertyChain,
} from '@operation/helper/chain-cache.ts';
export {
  findDataTargetProblem,
  type IDataTargetProblem,
} from '@operation/helper/data-targets.ts';
export {
  ExpressionError,
  type TExpressionProblem,
} from '@operation/helper/expression-error.ts';
export {
  findFlowControlProblems,
  type IFlowControlProblem,
} from '@operation/helper/flow-control-structure.ts';
export {
  findExpressionChains,
  type IExpressionChain,
  parseExpression,
  type TComparisonOperator,
  type TExpressionNode,
} from '@operation/helper/parse-expression.ts';
export type {TOperand} from '@operation/helper/parse-operand.ts';
export * as metadata from '@operation/metadata/index.ts';
export {
  PARAMETER_JSON_TYPES,
  PARAMETER_TYPES,
  type TParameterJsonType,
} from '@operation/metadata/parameter-types.ts';
export * from '@operation/metadata/types.ts';
export {findClosestNames} from '@util/find-closest-names.ts';
export {
  findTweenProblems,
  type ITweenCheckOptions,
  type ITweenVarsProblem,
} from '@util/gsap/tween-vars.ts';
export {findInvalidKeyName, splitShortcuts} from '@util/key-names.ts';
