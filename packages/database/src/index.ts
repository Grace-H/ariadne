/*
 * The pure rules of databases (epic #882, #995), shared by the host and
 * the app so both filter, sort and total rows alike: no DOM, no Node.
 */
export { calculate, calculationsFor } from './calculate.ts';
export { orderedProperties, shownProperties } from './columns.ts';
export { localDay, today } from './dates.ts';
export { asRead, fieldOf, valueOf, type Field } from './fields.ts';
export {
  canGroupBy,
  defaultGroupBy,
  canMoveBetween,
  groupKeysOf,
  groupRows,
  groupsBy,
  NO_GROUP,
  valueForGroup,
  type RowGroup,
} from './groups.ts';
export {
  checkFormula,
  compileFormulas,
  computeFormulas,
  formulaResults,
  renameInFormula,
  type FormulaCheck,
} from './formula/formulas.ts';
export {
  formulaSuggestions,
  type FormulaSuggestion,
  type FormulaSuggestions,
} from './formula/suggest.ts';
export { FORMULA_FUNCTIONS } from './formula/functions.ts';
export { filterProblem, operatorsFor } from './operators.ts';
export { queryRows, type RowSource } from './query.ts';
export {
  canBeRolledUp,
  canRollUp,
  rollUp,
  rollupFunctionsFor,
  rollupResult,
} from './rollup.ts';
export {
  canDateBy,
  canReschedule,
  daysBetween,
  defaultDateBy,
  movedDate,
  resizedDate,
  spanOf,
  type DaySpan,
} from './spans.ts';
export {
  calendarDay,
  dayAfter,
  dayOfMonth,
  isoDay,
  LED_WEEKDAYS,
  MONTHS,
  WEEKDAYS,
  yearOf,
} from './search/day-words.ts';
export { projectAt, projectWords } from './search/project-words.ts';
export {
  FILTER_NAMES,
  mergeFilters,
  readSearch,
  withFound,
  withoutSettled,
  type FilterName,
  type FilterProject,
  type FoundFilter,
  type SearchFilters,
} from './search/read-search.ts';
export { readSearchDay } from './search/search-dates.ts';
export { canMatch, searchedKinds } from './search/searched-kinds.ts';
export {
  parseSearch,
  parseSearchWords,
  searchQueryOf,
  searchText,
  type SearchWords,
} from './search/search-query.ts';
