import {
  allowance,
  assertMeasurementContract,
  environmentDifferences,
  formatValue,
  inGroup,
  table,
  worsening,
} from './metrics';
import type { Group, Metric, Result } from './metrics';

export type Change = {
  name: string;
  unit: Metric['unit'];
  before?: number;
  after?: number;
  regressed: boolean;
  overBudget?: number;
  notComparable?: boolean;
  /** Past its tolerance, as a regression would be, on a metric that gates nothing. */
  noted?: boolean;
  tolerancePct?: number;
  deltaPct?: number;
};

// A budget is a ceiling of its own: a new metric, or one no worse than before, still fails past it.
const overBudget = ({ budget, value }: Metric) =>
  budget !== undefined && value > budget ? { overBudget: budget } : {};

// An informational metric is shown with what its tolerance would have said, but only its budget fails.
const changeOf = (before: Metric | undefined, after: Metric): Change => {
  const change = gatedChangeOf(before, after);

  if (!after.informational) return change;

  const over = change.overBudget !== undefined;

  return { ...change, regressed: over, ...(change.regressed && !over ? { noted: true } : {}) };
};

const gatedChangeOf = (before: Metric | undefined, after: Metric): Change => {
  const over = overBudget(after);
  const failed = over.overBudget !== undefined;

  if (!before) {
    return { name: after.name, unit: after.unit, after: after.value, regressed: failed, ...over };
  }

  if (before.kind !== after.kind || before.unit !== after.unit) {
    return {
      name: after.name,
      unit: after.unit,
      after: after.value,
      regressed: failed,
      notComparable: true,
      ...over,
    };
  }

  const worse = worsening(after.kind, before.value, after.value);

  return {
    name: after.name,
    unit: after.unit,
    before: before.value,
    after: after.value,
    regressed: failed || worse > allowance(before),
    ...over,
    tolerancePct:
      before.value === 0 ? undefined : (allowance(before) / Math.abs(before.value)) * 100,
    deltaPct:
      before.value === 0
        ? after.value === 0
          ? 0
          : undefined
        : ((after.value - before.value) / Math.abs(before.value)) * 100,
  };
};

export const compareResults = (
  before: Result,
  after: Result,
  only?: readonly Group[],
): Change[] => {
  assertMeasurementContract(before);
  assertMeasurementContract(after);

  for (const group of only ?? []) {
    if (!before.metrics.some((metric) => inGroup(metric, group))) {
      throw new Error(`The baseline has no required metrics for ${group}. Remeasure the baseline.`);
    }
  }

  const earlier = new Map(before.metrics.map((metric) => [metric.name, metric]));
  const names = new Set(after.metrics.map((metric) => metric.name));

  const gone = before.metrics
    .filter(
      (metric) =>
        (!only || only.some((group) => inGroup(metric, group))) && !names.has(metric.name),
    )
    .map((metric) => ({
      name: metric.name,
      unit: metric.unit,
      before: metric.value,
      tolerancePct:
        metric.value === 0 ? undefined : (allowance(metric) / Math.abs(metric.value)) * 100,
      regressed: !metric.optional && !metric.informational,
    }));

  return [...after.metrics.map((metric) => changeOf(earlier.get(metric.name), metric)), ...gone];
};

const percent = ({ before, after, notComparable }: Change) => {
  if (notComparable) return 'not comparable';

  if (before === undefined || after === undefined) return before === undefined ? 'new' : 'gone';

  if (before === 0) return after === 0 ? '0%' : 'new';

  const change = ((after - before) / Math.abs(before)) * 100;

  return `${change > 0 ? '+' : ''}${change.toFixed(1)}%`;
};

const flag = ({ regressed, overBudget: budget, unit, noted }: Change) => {
  if (budget !== undefined) return `OVER BUDGET (${formatValue(budget, unit)})`;

  if (noted) return 'worse (informational)';

  return regressed ? 'REGRESSED' : '';
};

export const formatComparison = (changes: Change[], label: string) =>
  table([
    ['metric', label, 'now', 'change', ''],
    ...changes.map((change) => [
      change.name,
      change.before === undefined ? '-' : formatValue(change.before, change.unit),
      change.after === undefined ? '-' : formatValue(change.after, change.unit),
      percent(change),
      flag(change),
    ]),
  ]);

export const comparisonWarnings = (before: Result, after: Result) => {
  const warnings = environmentDifferences(before.machine, after.machine);

  if (before.contractVersion !== after.contractVersion) {
    warnings.push(
      `Measurement contract: ${before.contractVersion} vs ${after.contractVersion}; only matching metric kinds and units are compared.`,
    );
  }

  const known = new Set(before.metrics.map(({ name }) => name));

  const alone = after.metrics
    .filter(({ name, budget }) => budget === undefined && !known.has(name))
    .map(({ name }) => name);

  if (alone.length) {
    warnings.push(
      `Neither a baseline nor a budget, so nothing says if they got slower: ${alone.join(', ')}.`,
    );
  }

  return warnings;
};
