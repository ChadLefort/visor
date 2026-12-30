import { join, resolve } from 'node:path';

import { favoritesOf, newTabSectionsOf } from '@visor/shared/browser/new-tab-choices';
import { SearchEngineIdSchema } from '@visor/shared/browser/search-engine';
import { storedHomeCards } from '@visor/shared/home/home-cards';
import { isRailEntry, isViewId } from '@visor/shared/navigation/views';
import { isLoopbackHost } from '@visor/shared/network';
import { RequestError } from '@visor/shared/responses';
import { settingsDefaults, SettingsValuesSchema } from '@visor/shared/settings/settings';
import type { SettingsValues } from '@visor/shared/settings/settings';
import * as z from 'zod/mini';

import { homeDirectory, piAgentDir } from '~/server/runtime/home';

export const defaultSettings = (): SettingsValues =>
  SettingsValuesSchema.parse({
    ...settingsDefaults(),
    skillsRoot: join(homeDirectory(), '.agents/skills'),
    agentsRoot: resolve(piAgentDir(), 'agents'),
  });

const SettingsInputSchema = z.record(z.string(), z.unknown());

export const parseSettings = (input: unknown): SettingsValues => {
  const record = SettingsInputSchema.safeParse(input);

  if (!record.success) throw new RequestError('invalid-request', 'Provide application settings.');

  const defaults = defaultSettings();

  const provided = Object.fromEntries(
    Object.entries(record.data).filter(([, value]) => value !== undefined),
  );

  if (provided.instanceName === '') delete provided.instanceName;

  if (!Object.hasOwn(provided, 'origin')) {
    if (typeof provided.host === 'string' && !isLoopbackHost(provided.host)) {
      throw new RequestError('invalid-request', 'LAN access requires an explicit public origin.');
    }

    if (typeof provided.port === 'number') {
      defaults.origin = `http://127.0.0.1:${provided.port}`;
    }
  }

  const parsed = SettingsValuesSchema.safeParse({ ...defaults, ...provided });

  if (!parsed.success) {
    const [first] = parsed.error.issues;

    throw new RequestError(
      'invalid-request',
      parsed.error.issues.some((issue) => issue.code === 'unrecognized_keys')
        ? 'Unknown application setting. Secrets and storage paths are not settings.'
        : `Invalid application setting ${first?.path.join('.')}: ${first?.message}`,
      { cause: parsed.error },
    );
  }

  const values = parsed.data;

  return {
    ...values,
    skillsRoot: resolve(values.skillsRoot),
    agentsRoot: resolve(values.agentsRoot),
  };
};

export const readStoredSettings = (input: unknown) => {
  const record = SettingsInputSchema.safeParse(input);

  if (!record.success) return parseSettings(input);

  // oxlint-disable-next-line visor/comments -- settings Visor 0.4.0 saved, which parsing now refuses
  const { vmsUseInstances: _vms, linkedBrowserPane: _pane, ...values } = record.data;

  if (Array.isArray(values.sidebarOrder)) {
    values.sidebarOrder = values.sidebarOrder.filter(isRailEntry);
  }

  if (Array.isArray(values.sidebarOff)) values.sidebarOff = values.sidebarOff.filter(isViewId);

  if (Array.isArray(values.homeCards)) values.homeCards = storedHomeCards(values.homeCards);

  if (Array.isArray(values.newTabSections)) {
    values.newTabSections = newTabSectionsOf(values.newTabSections);
  }

  if (Array.isArray(values.browserFavorites)) {
    values.browserFavorites = favoritesOf(values.browserFavorites);
  }

  if (!z.safeParse(SearchEngineIdSchema, values.searchEngine).success) delete values.searchEngine;

  return parseSettings(values);
};
