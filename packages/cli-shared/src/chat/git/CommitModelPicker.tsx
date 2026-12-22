import { useQueryClient } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { useRun } from '@visor/cli-shared/hooks/useRun';
import { Picker } from '@visor/cli-shared/popup/Picker';
import { API_PATHS } from '@visor/shared/api/api-paths';
import { modelReference } from '@visor/shared/models/model-options';
import * as z from 'zod/mini';

import { changeSettings } from '../backend/change-settings';
import { useRead } from '../backend/useRead';
import { ModelPicker } from '../pickers/ModelPicker';

const ABOUT = 'For commit messages';

const SettingsSchema = z.object({
  settings: z.object({ gitCommitModel: z.optional(z.string()) }),
});

export const CommitModelPicker = () => {
  const { chats } = useApp();
  const client = useQueryClient();
  const run = useRun();

  const saved = useRead({
    path: API_PATHS.settings,
    schema: SettingsSchema,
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
    run(() => changeSettings(chats, client, () => ({ gitCommitModel })));

  return (
    <ModelPicker
      about={ABOUT}
      catalog={API_PATHS.availableModels}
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
