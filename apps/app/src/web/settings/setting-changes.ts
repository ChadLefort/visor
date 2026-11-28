import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import type { SettingId, SettingsSnapshot, SettingsValues } from '@visor/shared/settings';
import * as z from 'zod/mini';

import { useOptimisticChanges, usePendingChanges } from '~/web/shared/useOptimisticChanges';

import { putSettings, SETTINGS_KEY, settingsConflict, settingsOptions } from './data';
import { SettingIdSchema } from './draft';
import { settingsSaved } from './useSettings';

/** Settings that are a list of names, where a switch adds or removes one. */
type ListSettingId = {
  [Key in SettingId]-?: NonNullable<SettingsValues[Key]> extends readonly string[] ? Key : never;
}[SettingId];

const ListSettingSchema = z.enum([
  'sidebarOff',
  'hiddenCalendars',
  'disabledTools',
  'disabledSkills',
  'disabledMcpServers',
] as const satisfies readonly ListSettingId[]);

const SettingChangeSchema = z.union([
  z.strictObject({
    kind: z.literal('set'),
    key: SettingIdSchema,
    value: z.unknown(),
    failure: z.string(),
  }),
  z.strictObject({
    kind: z.literal('list'),
    key: ListSettingSchema,
    item: z.string(),
    included: z.boolean(),
    failure: z.string(),
  }),
]);

type SettingChange = z.infer<typeof SettingChangeSchema>;

type ListSetting = z.infer<typeof ListSettingSchema>;

/** The settings saved the moment they change, for a page that says whether they saved. */
export const SETTING_CHANGES = ['setting-changes'] as const;

const asList = (value: unknown) =>
  Array.isArray(value)
    ? value.filter((each): each is string => typeof each === 'string')
    : undefined;

const nextList = (current: unknown, item: string, included: boolean) => {
  const list = asList(current) ?? [];

  const next = included
    ? [...list.filter((each) => each !== item), item]
    : list.filter((each) => each !== item);

  return next.length ? next : undefined;
};

/** Settings with one change laid over them; the server checks the result before it keeps it. */
export const applySettingChange = (
  settings: SettingsValues,
  change: SettingChange,
): SettingsValues => ({
  ...settings,
  [change.key]:
    change.kind === 'set'
      ? change.value
      : nextList(settings[change.key], change.item, change.included),
});

/** The setting changes still on their way, oldest first, to lay over what was last saved. */
export const usePendingSettings = () => usePendingChanges(SETTING_CHANGES, SettingChangeSchema);

/** A list setting as it shows, with the changes to it still on their way. */
export const showList = (
  list: readonly string[] | undefined,
  key: ListSetting,
  pending: readonly SettingChange[],
) =>
  pending.reduce<readonly string[] | undefined>(
    (current, change) =>
      change.key !== key
        ? current
        : change.kind === 'set'
          ? asList(change.value)
          : nextList(current, change.item, change.included),
    list,
  );

/** A setting as it shows, with the last whole value set for it still on its way laid over. */
export const showSetting = (value: unknown, key: SettingId, pending: readonly SettingChange[]) =>
  pending.reduce(
    (current, change) => (change.kind === 'set' && change.key === key ? change.value : current),
    value,
  );

/** Whether a change on its way, read from the mutation cache, is one to `key`. */
export const changesTo = (key: SettingId) => (change: unknown) =>
  SettingChangeSchema.safeParse(change).data?.key === key;

/** What a switch does, for the toast if it's refused, like `turn off the Calendar view`. */
export const turnFailure = (on: boolean, what: string) => `turn ${on ? 'on' : 'off'} ${what}`;

// One setting goes onto what's saved now, never onto a draft: if another save landed since the
// app last read them, it reads them again and puts the change on those instead.
const sendSettingChange = async (client: QueryClient, change: SettingChange) => {
  const put = ({ revision, settings }: SettingsSnapshot) =>
    putSettings({ revision, settings: applySettingChange(settings, change) });

  try {
    return await put(await client.ensureQueryData(settingsOptions));
  } catch (error) {
    if (!settingsConflict(error)) throw error;

    return put(await client.fetchQuery({ ...settingsOptions, staleTime: 0 }));
  }
};

/**
 * Saves one setting the moment its switch flips, apart from the page's draft. Changes go one at a
 * time in the order they were made, so quick flips end on the last; a refused one flips back on its
 * own and raises a toast naming it.
 */
export const useSettingChanges = () => {
  const client = useQueryClient();

  const { push } = useOptimisticChanges({
    mutationKey: SETTING_CHANGES,
    schema: SettingChangeSchema,
    send: (change: SettingChange) => sendSettingChange(client, change),
    confirm: async (queryClient, _change, saved: SettingsSnapshot) => {
      await queryClient.cancelQueries({ queryKey: SETTINGS_KEY });
      settingsSaved(queryClient, saved);
    },
    failed: ({ failure }) => failure,
    refresh: (queryClient) => queryClient.invalidateQueries({ queryKey: SETTINGS_KEY }),
  });

  return {
    /** Sets one setting, with `failure` naming it for the toast if the server refuses it. */
    set: <Key extends SettingId>(key: Key, value: SettingsValues[Key], failure: string) =>
      push({ kind: 'set', key, value, failure }),
    /** Adds a name to a list setting, or takes it out. */
    list: (key: ListSetting, item: string, included: boolean, failure: string) =>
      push({ kind: 'list', key, item, included, failure }),
  };
};
