import { MAX_MANAGED_PORTS } from '@visor/shared/network';
import { type SettingsValues, SettingsValuesSchema } from '@visor/shared/settings';
import * as z from 'zod/mini';

export type SettingsGroupProps = {
  value: SettingsValues;
  onChange: (patch: Partial<SettingsValues>) => void;
  disabled: boolean;
};

export const SettingIdSchema = z.keyof(SettingsValuesSchema);

const same = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other);

/** The settings a draft has changed from the saved ones it started from. */
export const editedSettings = (draft: SettingsValues, base: SettingsValues) =>
  SettingIdSchema.options.filter((id) => !same(draft[id], base[id]));

/** The settings as saved now, with the draft's own edits laid over them. */
export const draftOver = (
  draft: SettingsValues,
  base: SettingsValues,
  saved: SettingsValues,
): SettingsValues => ({
  ...saved,
  ...Object.fromEntries(editedSettings(draft, base).map((id) => [id, draft[id]])),
});

/**
 * A draft's own edits laid over settings saved since it started, like a switch that saved at once,
 * or undefined when that save changed one of the same settings another way.
 */
export const rebaseSettings = (
  draft: SettingsValues,
  base: SettingsValues,
  saved: SettingsValues,
): SettingsValues | undefined =>
  editedSettings(draft, base).some(
    (id) => !same(saved[id], base[id]) && !same(saved[id], draft[id]),
  )
    ? undefined
    : draftOver(draft, base, saved);

export const optionalText = (value: string) => (value.trim() ? value : undefined);

export const prepareSettings = (value: SettingsValues): SettingsValues => {
  // A row left blank is one that was added and never filled in.
  const instances = value.instances?.flatMap(({ name, url, ...badge }) =>
    name.trim() || url.trim()
      ? [{ name: name.trim(), url: url.trim().replace(/\/$/, ''), ...badge }]
      : [],
  );

  return {
    ...value,
    instances: instances?.length ? instances : undefined,
    instanceName: value.instanceName?.trim() || undefined,
    instanceShortName: value.instanceShortName?.trim() || undefined,
  };
};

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
