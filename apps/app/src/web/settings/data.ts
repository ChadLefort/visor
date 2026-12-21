import { queryOptions } from '@tanstack/react-query';
import {
  SettingsSnapshotSchema,
  SettingsUpdateSchema,
  SettingsValuesSchema,
} from '@visor/shared/settings/settings';
import type { SettingsUpdate, SettingsValues } from '@visor/shared/settings/settings';
import { SettingsFileSchema } from '@visor/shared/settings/settings-file';
import { QUERY_ROOTS } from '@visor/shared/streams/stream-notices';
import { ApiError, call, request } from '@visor/ui/api';
import { hc } from 'hono/client';
import * as z from 'zod/mini';

import type { CapabilitiesApp } from '~/server/setup/route';

import { SETTINGS_API, settingsClient, settingsPath } from './paths';

export const SETTINGS_KEY = QUERY_ROOTS.settings;
export const SETTINGS_SAVE_KEY = ['settings', 'save'] as const;
const CAPABILITIES_KEY = ['capabilities'] as const;

const capabilities = hc<CapabilitiesApp>(SETTINGS_API).capabilities;
const settingsFilePath = `${SETTINGS_API}${settingsClient.file.$path()}`;

export const settingsProblem = (value: SettingsValues) => {
  if (!z.validate(SettingsValuesSchema, value)) {
    return 'Check the settings fields. Use absolute paths, valid origins, and whole numbers within the displayed limits.';
  }

  return undefined;
};

export const settingsConflict = (error: unknown) =>
  error instanceof ApiError && (error.status === 409 || error.code === 'settings-conflict');

export const settingsOptions = queryOptions({
  queryKey: SETTINGS_KEY,
  queryFn: ({ signal }) => request(settingsPath, SettingsSnapshotSchema, { signal }),
});

export const settingsFileOptions = queryOptions({
  queryKey: [...SETTINGS_KEY, 'file'],
  queryFn: ({ signal }) => request(settingsFilePath, SettingsFileSchema, { signal }),
});

export const putSettings = (update: SettingsUpdate) => {
  const problem = settingsProblem(update.settings);

  if (problem || !z.validate(SettingsUpdateSchema, update)) {
    return Promise.reject(new Error(problem ?? 'Provide settings and their saved revision.'));
  }

  return request(settingsPath, SettingsSnapshotSchema, {
    method: 'PUT',
    body: JSON.stringify(update),
  });
};

export const setSkillSlashOnly = (name: string, slashOnly: boolean) =>
  call(capabilities['skill-slash-only'].$post({ json: { name, slashOnly } }));

export const capabilitiesOptions = queryOptions({
  queryKey: CAPABILITIES_KEY,
  meta: { settings: ['skillsRoot', 'disabledSkills', 'disabledTools', 'disabledMcpServers'] },
  queryFn: ({ signal }) => call(capabilities.$get(undefined, { init: { signal } })),
  staleTime: 60_000,
  refetchOnWindowFocus: false,
});
