import { useQueryClient } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { changeSettings } from '@visor/cli-shared/chat/backend/change-settings';
import { answerKey } from '@visor/cli-shared/chat/backend/query-keys';
import { useReadQuery } from '@visor/cli-shared/chat/backend/useRead';
import { API_PATHS } from '@visor/shared/api/api-paths';
import { SettingsValuesSchema } from '@visor/shared/settings/settings';
import type { SettingsValues } from '@visor/shared/settings/settings';
import * as z from 'zod/mini';

const SetupSettingsSchema = z.object({
  settings: z.object(
    z.pick(SettingsValuesSchema, {
      provider: true,
      model: true,
      thinkingLevel: true,
      jiraBoard: true,
      jiraEnabled: true,
      jiraProjects: true,
      declinedSkills: true,
      setupComplete: true,
      setupRerun: true,
    }).shape,
  ),
});

export type SetupSettings = z.infer<typeof SetupSettingsSchema>['settings'];

export const useSetupSettings = (wanted = true) =>
  useReadQuery({ path: API_PATHS.settings, schema: SetupSettingsSchema, wanted });

export const useSaveSettings = () => {
  const { chats } = useApp();
  const client = useQueryClient();

  return (patch: Partial<SettingsValues>) => changeSettings(chats, client, () => patch);
};

export const useReadAgain = () => {
  const client = useQueryClient();

  return (...paths: string[]) =>
    Promise.all(paths.map((path) => client.invalidateQueries({ queryKey: answerKey(path) })));
};
