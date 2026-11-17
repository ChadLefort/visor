import { MAX_MANAGED_PORTS } from '@visor/shared/network';
import type { SettingsValues } from '@visor/shared/settings';

export const changePortRange = (
  current: SettingsValues['managedPortRange'],
  side: 'min' | 'max',
  value: number,
) => {
  const next = { min: current?.min ?? Number.NaN, max: current?.max ?? Number.NaN, [side]: value };

  return Number.isNaN(next.min) && Number.isNaN(next.max) ? undefined : next;
};

type PortRangeDraft = { min: number; max: number };

/** How many ports a range holds, or undefined while either end is missing or they're backwards. */
export const portCount = ({ min, max }: PortRangeDraft) =>
  Number.isNaN(min) || Number.isNaN(max) || min > max ? undefined : max - min + 1;

/** What's wrong with a port range being edited, said the way the field shows it. */
export const portRangeProblem = (range: SettingsValues['managedPortRange']) => {
  if (!range) return undefined;

  if (Number.isNaN(range.max)) return 'Set the last port too, or clear both for the default range.';

  if (Number.isNaN(range.min))
    return 'Set the first port too, or clear both for the default range.';

  if (range.min > range.max) return "The first port can't be above the last.";

  if (range.max - range.min >= MAX_MANAGED_PORTS)
    return `Use ${MAX_MANAGED_PORTS.toLocaleString('en-US')} ports at most.`;

  return undefined;
};
