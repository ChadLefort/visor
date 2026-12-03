import { resolve } from 'node:path';

import type { SettingsValues } from '@visor/shared/settings/settings';

import { sharedProfilePaths } from '~/server/database/profile-paths';

export type Config = SettingsValues & { database: string };

export const resolveDatabase = (path: string | undefined) =>
  resolve(path ?? sharedProfilePaths().database);
