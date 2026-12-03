import { join, resolve } from 'node:path';

import { getAgentDir } from '@earendil-works/pi-coding-agent';
import { storedHomeCards } from '@visor/shared/home/home-cards';
import { isRailEntry, isViewId } from '@visor/shared/navigation/views';
import { isLoopbackHost } from '@visor/shared/network';
import { RequestError } from '@visor/shared/responses';
import { settingsDefaults, SettingsValuesSchema } from '@visor/shared/settings/settings';
import type { SettingsValues } from '@visor/shared/settings/settings';
import { currentToolName } from '@visor/shared/tools/tool-catalog';
import * as z from 'zod/mini';

import { homeDirectory } from '~/server/runtime/home';

export const defaultSettings = (): SettingsValues =>
  SettingsValuesSchema.parse({
    ...settingsDefaults(),
    skillsRoot: join(homeDirectory(), '.agents/skills'),
    agentsRoot: resolve(getAgentDir(), 'agents'),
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
    ...(values.disabledTools
      ? { disabledTools: [...new Set(values.disabledTools.map(currentToolName))] }
      : {}),
  };
};

export const readStoredSettings = (input: unknown) => {
  const record = SettingsInputSchema.safeParse(input);

  if (!record.success) return parseSettings(input);

  const values = record.data;

  if (Array.isArray(values.sidebarOrder)) {
    values.sidebarOrder = values.sidebarOrder.filter(isRailEntry);
  }

  if (Array.isArray(values.sidebarOff)) values.sidebarOff = values.sidebarOff.filter(isViewId);

  if (Array.isArray(values.homeCards)) values.homeCards = storedHomeCards(values.homeCards);

  return parseSettings(values);
};
