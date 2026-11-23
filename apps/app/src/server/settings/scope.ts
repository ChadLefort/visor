import type { SettingId, SettingsValues } from '@visor/shared/settings';

import { defaultSettings } from './settings';

/**
 * Where each setting lives. Portable ones go in config.json, which owners keep in their dotfiles and
 * stow onto each machine; local ones only make sense on this machine, so they stay in local.json.
 */
const SCOPES = {
  workflowDefaultMode: 'portable',
  workflow: 'portable',
  workflows: 'portable',
  orchestrator: 'portable',
  host: 'local',
  port: 'local',
  origin: 'local',
  // Absolute folders, which differ between machines.
  jiraProjects: 'local',
  jiraWorkflows: 'portable',
  skillsRoot: 'local',
  cloneFolder: 'local',
  linkedBrowserPane: 'local',
  agentsRoot: 'local',
  provider: 'portable',
  model: 'portable',
  thinkingLevel: 'portable',
  fastMode: 'portable',
  promptCache: 'portable',
  setupComplete: 'local',
  setupRerun: 'local',
  jiraEnabled: 'portable',
  jiraIntervalMs: 'portable',
  jiraBoard: 'portable',
  jiraBoards: 'portable',
  botChatRetentionDays: 'portable',
  projectChatRetentionDays: 'portable',
  automaticRunsPaused: 'portable',
  automaticSpendCap: 'portable',
  chromeEndpoint: 'local',
  managedPortRange: 'local',
  disabledTools: 'portable',
  disabledSkills: 'portable',
  declinedSkills: 'portable',
  disabledMcpServers: 'portable',
  webSearchProvider: 'portable',
  webFetchProvider: 'portable',
  // Each instance's own badge, and the others the link service lists from here.
  instanceName: 'local',
  instanceColor: 'local',
  instanceIcon: 'local',
  instances: 'local',
  githubRepositories: 'portable',
  managedSetupFiles: 'portable',
  eventReminder: 'portable',
  eventNotifications: 'portable',
  todoNotifications: 'portable',
  hiddenCalendars: 'portable',
  calendarStyles: 'portable',
  newEventCalendar: 'portable',
  sidebarOrder: 'portable',
  homeCards: 'portable',
  sidebarOff: 'portable',
} as const satisfies Record<SettingId, 'portable' | 'local'>;

export const isLocalSetting = (key: string) =>
  Object.hasOwn(SCOPES, key) && SCOPES[key as SettingId] === 'local';

/** The settings, split into what goes in config.json and what stays in local.json. */
export const splitSettings = (values: Record<string, unknown>) => {
  const entries = Object.entries(values).filter(([, value]) => value !== undefined);

  return {
    portable: Object.fromEntries(entries.filter(([key]) => !isLocalSetting(key))),
    local: Object.fromEntries(entries.filter(([key]) => isLocalSetting(key))),
  };
};

/** The settings that follow the owner and differ from Visor's own: what config.json and linked instances carry. */
export const portableSettings = (values: Partial<SettingsValues>) => {
  const defaults: Record<string, unknown> = splitSettings(defaultSettings()).portable;

  return Object.fromEntries(
    Object.entries(splitSettings(values).portable).filter(
      ([key, value]) => !Bun.deepEquals(value, defaults[key]),
    ),
  );
};
