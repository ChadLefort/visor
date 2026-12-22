import { useQueryClient } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { modelReference } from '@visor/shared/models/model-options';
import * as z from 'zod/mini';

import { changeSettings, SETTINGS_PATH } from '../backend/change-settings';
import { useRead } from '../backend/useRead';
import { useRun } from '../conversation/useRun';
import { ModelPicker } from '../palette/ModelPicker';
import { Picker } from '../palette/Picker';
import { AVAILABLE_MODELS } from '../palette/useModelCatalog';

const SETTING = 'commit-model';

const ABOUT = 'For commit messages';

const SettingsSchema = z.object({
  settings: z.object({ gitCommitModel: z.optional(z.string()) }),
});

export const CommitModelPicker = () => {
  const { chats } = useApp();
  const client = useQueryClient();
  const run = useRun();

  const saved = useRead({
    name: SETTING,
    path: SETTINGS_PATH,
    schema: SettingsSchema,
    wanted: true,
  })?.settings;

  if (!saved) {
    return (
      <Picker
        title="Model"
        about={ABOUT}
        searchable={false}
        items={[]}
        empty="Reading the settings..."
      />
    );
  }

  const used = saved.gitCommitModel;

  const save = (gitCommitModel?: string) =>
    run(async () => {
      await changeSettings(chats, () => ({ gitCommitModel }));
      await client.invalidateQueries({ queryKey: ['chat', SETTING] });
    });

  return (
    <ModelPicker
      about={ABOUT}
      catalog={AVAILABLE_MODELS}
      used={used}
      first={{
        id: 'default',
        label: 'Default model',
        current: !used,
        run: () => save(),
      }}
      onPick={({ provider, id }) => save(modelReference(provider, id))}
    />
  );
};
