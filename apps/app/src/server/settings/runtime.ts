import type {
  SettingsSnapshot,
  SettingsUpdate,
  SettingsValues,
} from '@visor/shared/settings/settings';

import { createApplicationModelState } from '~/server/models/application-models';
import type { ApplicationOptions } from '~/server/runtime/options';
import { createInstanceList } from '~/server/settings/instance-list';
import type { ReadSettings, SettingsRepository } from '~/server/settings/repository';

export const openSettings = async ({
  config,
  modelOptions,
  modelsAfter,
  settings,
}: Pick<ApplicationOptions, 'config' | 'modelOptions' | 'modelsAfter' | 'settings'>) => {
  const readSettings = async () => (await settings.read()).settings;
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
    sharing: boolean;
  },
  changed: () => void,
  check: (next: SettingsValues, current: SettingsValues) => Promise<SettingsValues>,
) => {
  settings.watch((saved) => {
    tools.applySettings(saved);
    promptCache.apply(saved);
    changed();
  });

  return {
    read: readSettings,
    snapshot: async (): Promise<SettingsSnapshot> => ({ ...(await settings.read()), sharing }),
    update: async (input: SettingsUpdate): Promise<SettingsSnapshot> => ({
      ...(await settings.update({
        ...input,
        settings: await check(input.settings, await readSettings()),
      })),
      sharing,
    }),
    appearance: settings.appearance,
    instances: createInstanceList(settings),
    file: settings.file,
  };
};
