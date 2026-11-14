import { join, resolve } from 'node:path';

import { getAgentDir } from '@earendil-works/pi-coding-agent';
import { isLoopbackHost } from '@visor/shared/network';
import { RequestError } from '@visor/shared/responses';
import {
  settingsDefaults,
  type SettingsValues,
  SettingsValuesSchema,
} from '@visor/shared/settings';
import { currentToolName } from '@visor/shared/tool-catalog';
import { isRailEntry, isViewId } from '@visor/shared/views';

import { homeDirectory } from '@/server/runtime/home';

export const defaultSettings = (): SettingsValues =>
  SettingsValuesSchema.parse({
    ...settingsDefaults(),
    skillsRoot: join(homeDirectory(), '.agents/skills'),
    agentsRoot: resolve(getAgentDir(), 'agents'),
  });

export const parseSettings = (input: unknown): SettingsValues => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new RequestError('invalid-request', 'Provide application settings.');
  }

  const defaults = defaultSettings();

  const provided = Object.fromEntries(
    Object.entries(input).filter(([, value]) => value !== undefined),
  );

  for (const key of ['jiraWorkspace', 'worktreeRoot', 'instanceName'])
    if (provided[key] === '') delete provided[key];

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
    ...(values.jiraWorkspace ? { jiraWorkspace: resolve(values.jiraWorkspace) } : {}),
    ...(values.worktreeRoot ? { worktreeRoot: resolve(values.worktreeRoot) } : {}),
  };
};

/**
 * The Projects folder a profile saved before projects replaced it. Startup adds its repositories
 * as projects once, then saves the settings without it.
 */
export const retiredProjectsFolder = (input: unknown) =>
  input &&
  typeof input === 'object' &&
  'projectsFolder' in input &&
  typeof input.projectsFolder === 'string' &&
  input.projectsFolder.startsWith('/')
    ? resolve(input.projectsFolder)
    : undefined;

export const readStoredSettings = (input: unknown) => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return parseSettings(input);

  const values: Record<string, unknown> = { ...input };

  delete values.projectsFolder;

  if (Array.isArray(values.sidebarOrder))
    values.sidebarOrder = values.sidebarOrder.filter(isRailEntry);

  if (Array.isArray(values.sidebarOff)) values.sidebarOff = values.sidebarOff.filter(isViewId);

  // A tool switched off under a name since retired stays off under its new one.
  if (Array.isArray(values.disabledTools))
    values.disabledTools = [
      ...new Set(
        values.disabledTools.map((name: unknown) =>
          typeof name === 'string' ? currentToolName(name) : name,
        ),
      ),
    ];

  // A board saved before columns came from Jira had status names only, with no ids to key a
  // mapping by, so it gives way to the default until a board is picked.
  const board = values.jiraBoard;

  if (typeof board === 'object' && board !== null && !('columns' in board)) delete values.jiraBoard;

  // A workflow saved while its stages were fixed, as development profiles and demos have, has no
  // list of stages, so it gives way to the default rather than failing every setting.
  const { workflow } = values;

  if (typeof workflow === 'object' && workflow !== null && !('stages' in workflow))
    delete values.workflow;

  return parseSettings(values);
};
