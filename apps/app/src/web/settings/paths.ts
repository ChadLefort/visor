import { hc } from 'hono/client';

import type { SettingsApp } from '~/server/settings/route';

export const SETTINGS_API = '/api';
export const settingsClient = hc<SettingsApp>(SETTINGS_API).settings;
export const settingsPath = `${SETTINGS_API}${settingsClient.$path()}`;
