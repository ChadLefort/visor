import { type SettingsValues, SettingsValuesSchema } from '@visor/shared/settings';
import * as z from 'zod/mini';

export type SettingsGroupProps = {
  value: SettingsValues;
  onChange: (patch: Partial<SettingsValues>) => void;
  disabled: boolean;
};

export const SettingIdSchema = z.keyof(SettingsValuesSchema);

/** Two values as JSON would save them, compared. */
export const same = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other);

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
