import { queryOptions } from '@tanstack/react-query';
import {
  SettingsSnapshotSchema,
  type SettingsUpdate,
  SettingsUpdateSchema,
  type SettingsValues,
  SettingsValuesSchema,
} from '@visor/shared/settings';
import { SettingsFileSchema } from '@visor/shared/settings-file';
import { ApiError, call, request } from '@visor/ui/api';
import { hc } from 'hono/client';
import * as z from 'zod/mini';

import type { CapabilitiesApp } from '@/server/setup/route';

export const SETTINGS_KEY = ['settings'] as const;
export const SETTINGS_SAVE_KEY = ['settings', 'save'] as const;

const capabilities = hc<CapabilitiesApp>('/api').capabilities;

export const settingsProblem = (value: SettingsValues) => {
  if (!z.validate(SettingsValuesSchema, value))
    return 'Check the settings fields. Use absolute paths, valid origins, and whole numbers within the displayed limits.';

  return undefined;
};

export const settingsConflict = (error: unknown) =>
  error instanceof ApiError && (error.status === 409 || error.code === 'settings-conflict');

// Checked even from this backend, so a snapshot that ever carried a secret is refused.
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

  if (problem || !z.validate(SettingsUpdateSchema, update))
    return Promise.reject(new Error(problem ?? 'Provide settings and their saved revision.'));

  return request('/api/settings', SettingsSnapshotSchema, {
    method: 'PUT',
    body: JSON.stringify(update),
  });
};

export const setSkillSlashOnly = (name: string, slashOnly: boolean) =>
  call(capabilities['skill-slash-only'].$post({ json: { name, slashOnly } }));

export const capabilitiesOptions = queryOptions({
  queryKey: ['capabilities'],
  meta: { settings: ['skillsRoot', 'disabledSkills', 'disabledTools', 'disabledMcpServers'] },
  queryFn: ({ signal }) => call(capabilities.$get(undefined, { init: { signal } })),
  // The server rescans the skills folder for this, so it's kept a minute; Settings changes read it
  // again at once.
  staleTime: 60_000,
  refetchOnWindowFocus: false,
});
