import { queryOptions } from '@tanstack/react-query';
import {
  SettingsSnapshotSchema,
  SettingsUpdateSchema,
  SettingsValuesSchema,
} from '@visor/shared/settings/settings';
import type { SettingsUpdate, SettingsValues } from '@visor/shared/settings/settings';
import { SettingsFileSchema } from '@visor/shared/settings/settings-file';
import { ApiError, call, request } from '@visor/ui/api';
import { hc } from 'hono/client';
import * as z from 'zod/mini';

import type { CapabilitiesApp, SetupApp } from '~/server/setup/route';

export const SETTINGS_KEY = ['settings'] as const;
export const SETTINGS_SAVE_KEY = ['settings', 'save'] as const;

const capabilities = hc<CapabilitiesApp>('/api').capabilities;
const setup = hc<SetupApp>('/api').setup;

export const settingsProblem = (value: SettingsValues) => {
  if (!z.validate(SettingsValuesSchema, value)) {
    return 'Check the settings fields. Use absolute paths, valid origins, and whole numbers within the displayed limits.';
  }

  return undefined;
};

export const settingsConflict = (error: unknown) =>
  error instanceof ApiError && (error.status === 409 || error.code === 'settings-conflict');

export const getSettings = (signal?: AbortSignal) =>
  request('/api/settings', SettingsSnapshotSchema, { signal });

export const settingsOptions = queryOptions({
  queryKey: SETTINGS_KEY,
  queryFn: ({ signal }) => getSettings(signal),
});

export const settingsFileOptions = queryOptions({
  queryKey: [...SETTINGS_KEY, 'file'],
  queryFn: ({ signal }) => request('/api/settings/file', SettingsFileSchema, { signal }),
});

export const putSettings = (update: SettingsUpdate) => {
  const problem = settingsProblem(update.settings);

  if (problem || !z.validate(SettingsUpdateSchema, update)) {
    return Promise.reject(new Error(problem ?? 'Provide settings and their saved revision.'));
  }

  return request('/api/settings', SettingsSnapshotSchema, {
    method: 'PUT',
    body: JSON.stringify(update),
  });
};

export const setSkillSlashOnly = (name: string, slashOnly: boolean) =>
  call(capabilities['skill-slash-only'].$post({ json: { name, slashOnly } }));

export const installBundledSkills = (names: string[], force?: boolean) =>
  call(setup.skills.install.$post({ json: force ? { names, force } : { names } }));

export const removeBundledSkills = (names: string[], force?: boolean) =>
  call(setup.skills.remove.$post({ json: force ? { names, force } : { names } }));

export const capabilitiesOptions = queryOptions({
  queryKey: ['capabilities'],
  meta: { settings: ['skillsRoot', 'disabledSkills', 'disabledTools', 'disabledMcpServers'] },
  queryFn: ({ signal }) => call(capabilities.$get(undefined, { init: { signal } })),
  staleTime: 60_000,
  refetchOnWindowFocus: false,
});
