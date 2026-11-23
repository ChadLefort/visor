import type { SettingsSnapshot, SettingsUpdate, SettingsValues } from '@visor/shared/settings';

import { createApplicationModelState } from '@/server/models/application-models';
import { type ApplicationOptions } from '@/server/runtime/options';
import { type ReadSettings, type SettingsRepository } from '@/server/settings/repository';

export const openSettings = async ({
  config,
  modelOptions,
  modelsAfter,
  settings,
}: Pick<ApplicationOptions, 'config' | 'modelOptions' | 'modelsAfter' | 'settings'>) => {
  const readSettings = async () => (await settings.read()).settings;
  // Pi's models load behind it, after the backend listens.
  const modelState = createApplicationModelState(config, modelOptions, readSettings, modelsAfter);

  return { settings, readSettings, modelState };
};

type Applies = { apply: (settings: SettingsValues) => void };

export const createSettingsFeature = (
  {
    settings,
    tools,
    promptCache,
    readSettings,
    sharing,
  }: {
    settings: SettingsRepository;
    tools: { applySettings: Applies['apply'] };
    promptCache: Applies;
    readSettings: ReadSettings;
    /** Whether this backend can share on the home network. */
    sharing: boolean;
  },
  changed: () => void,
  /** Checks the values a save changes, and gives what to save. */
  check: (next: SettingsValues, current: SettingsValues) => Promise<SettingsValues>,
) => ({
  read: readSettings,
  snapshot: async (): Promise<SettingsSnapshot> => ({ ...(await settings.read()), sharing }),
  update: async (input: SettingsUpdate): Promise<SettingsSnapshot> => {
    const saved = await settings.update({
      ...input,
      settings: await check(input.settings, await readSettings()),
    });

    tools.applySettings(saved.settings);
    promptCache.apply(saved.settings);
    changed();

    return { ...saved, sharing };
  },
});
