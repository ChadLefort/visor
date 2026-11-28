import { join, resolve } from 'node:path';

import { getAgentDir } from '@earendil-works/pi-coding-agent';
import { storedHomeCards } from '@visor/shared/home-cards';
import {
  DEFAULT_JIRA_BOARD,
  type JiraBoard,
  JiraBoardSchema,
  linkedProjectKeys,
} from '@visor/shared/jira-panel';
import { isLoopbackHost } from '@visor/shared/network';
import { RequestError } from '@visor/shared/responses';
import {
  settingsDefaults,
  type SettingsValues,
  SettingsValuesSchema,
} from '@visor/shared/settings';
import { currentToolName } from '@visor/shared/tool-catalog';
import { isRailEntry, isViewId } from '@visor/shared/views';

import { homeDirectory } from '~/server/runtime/home';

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

// The boards a stored profile links keys from, the default one when its own gives way.
const storedBoards = (values: Record<string, unknown>) =>
  [
    values.jiraBoard ?? DEFAULT_JIRA_BOARD,
    ...(Array.isArray(values.jiraBoards) ? values.jiraBoards : []),
  ].flatMap((board): JiraBoard[] => {
    const parsed = JiraBoardSchema.safeParse(board);

    return parsed.success ? [parsed.data] : [];
  });

/**
 * One project every Jira ticket started in, from before each project key chose its own. The keys
 * linked then keep starting there.
 */
const retiredJiraWorkspace = (values: Record<string, unknown>) => {
  const { jiraWorkspace } = values;

  delete values.jiraWorkspace;

  if (typeof jiraWorkspace !== 'string' || !jiraWorkspace.startsWith('/') || values.jiraProjects)
    return;

  const keys = linkedProjectKeys(storedBoards(values));

  if (keys.length)
    values.jiraProjects = Object.fromEntries(keys.map((key) => [key, [resolve(jiraWorkspace)]]));
};

export const readStoredSettings = (input: unknown) => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return parseSettings(input);

  const values: Record<string, unknown> = { ...input };

  delete values.projectsFolder;
  // Rows show an instance by its badge alone now, so the short name beside it went.
  delete values.instanceShortName;

  if (Array.isArray(values.instances))
    values.instances = values.instances.map((instance: unknown) => {
      if (!instance || typeof instance !== 'object') return instance;

      const { shortName: _shortName, ...rest } = instance as Record<string, unknown>;

      return rest;
    });

  // Each project's worktrees go beside it now, unless it names a folder of its own.
  delete values.worktreeRoot;

  if (Array.isArray(values.sidebarOrder))
    values.sidebarOrder = values.sidebarOrder.filter(isRailEntry);

  if (Array.isArray(values.sidebarOff)) values.sidebarOff = values.sidebarOff.filter(isViewId);

  if (Array.isArray(values.homeCards)) values.homeCards = storedHomeCards(values.homeCards);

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

  retiredJiraWorkspace(values);

  return parseSettings(values);
};
