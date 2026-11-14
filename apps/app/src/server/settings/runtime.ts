import type { SettingsUpdate, SettingsValues } from '@visor/shared/settings';

import { createApplicationModelState } from '@/server/models/application-models';
import { type ApplicationOptions } from '@/server/runtime/options';
import { type ReadSettings, type SettingsRepository } from '@/server/settings/repository';

export const openSettings = async ({
  config,
  modelOptions,
  settings,
}: Pick<ApplicationOptions, 'config' | 'modelOptions' | 'settings'>) => {
  const readSettings = async () => (await settings.read()).settings;
  const modelState = await createApplicationModelState(config, modelOptions, readSettings);

  return { settings, readSettings, modelState };
};

type Applies = { apply: (settings: SettingsValues) => void };

export const createSettingsFeature = (
  {
    settings,
    tools,
    promptCache,
    readSettings,
  }: {
    settings: SettingsRepository;
    tools: { applySettings: Applies['apply'] };
    promptCache: Applies;
    readSettings: ReadSettings;
  },
  changed: () => void,
  /** Checks the values a save changes, and gives what to save. */
  check: (next: SettingsValues, current: SettingsValues) => Promise<SettingsValues>,
) => ({
  read: readSettings,
  snapshot: settings.read,
  update: async (input: SettingsUpdate) => {
    const saved = await settings.update({
      ...input,
      settings: await check(input.settings, await readSettings()),
    });

    tools.applySettings(saved.settings);
    promptCache.apply(saved.settings);
    changed();

    return saved;
  },
});
