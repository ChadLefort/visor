import type {
  SettingsSnapshot,
  SettingsUpdate,
  SettingsValues,
} from '@visor/shared/settings/settings';

import { createInstanceList } from '~/server/settings/instance-list';
import type { ReadSettings, SettingsRepository } from '~/server/settings/repository';

type Applies = { apply: (settings: SettingsValues) => void };

export const createSettingsFeature = (
  {
    settings,
    tools,
    promptCache,
    earlySummaries,
    readSettings,
    sharing,
  }: {
    settings: SettingsRepository;
    tools: { applySettings: Applies['apply'] };
    promptCache: Applies;
    earlySummaries: Applies;
    readSettings: ReadSettings;
    sharing: boolean;
  },
  changed: () => void,
  check: (next: SettingsValues, current: SettingsValues) => Promise<SettingsValues>,
) => {
  settings.watch((saved) => {
    tools.applySettings(saved);
    promptCache.apply(saved);
    earlySummaries.apply(saved);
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
    watch: settings.watch,
    instances: createInstanceList(settings),
    file: settings.file,
  };
};
