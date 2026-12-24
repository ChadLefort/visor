import { ownKey } from '@visor/shared/object-keys';
import type { SettingId, SettingsValues } from '@visor/shared/settings/settings';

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
  jiraProjects: 'local',
  jiraWorkflows: 'portable',
  skillsRoot: 'local',
  cloneFolder: 'local',
  linkedBrowserPane: 'local',
  vmsUseInstances: 'local',
  agentsRoot: 'local',
  provider: 'portable',
  model: 'portable',
  thinkingLevel: 'portable',
  fastMode: 'portable',
  promptCache: 'portable',
  summarizeEarly: 'portable',
  gitCommitModel: 'portable',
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
  homeUsage: 'portable',
  sidebarOff: 'portable',
  searchEngine: 'portable',
  newTabSections: 'portable',
  browserFavorites: 'portable',
  showThinking: 'portable',
  memoryBudget: 'portable',
  userMemoryBudget: 'portable',
  projectMemoryBudget: 'portable',
  soulBudget: 'portable',
  memoryEntryLength: 'portable',
  projectInstructionsLimit: 'portable',
  errorReports: 'local',
  releaseCheck: 'local',
  editor: 'portable',
} as const satisfies Record<SettingId, 'portable' | 'local'>;

export const isLocalSetting = (key: string) => {
  const found = ownKey(SCOPES, key);

  return found !== undefined && SCOPES[found] === 'local';
};

export const agentSettings = ({
  workflowDefaultMode,
  workflow,
  workflows,
  orchestrator,
  disabledTools,
  disabledSkills,
  disabledMcpServers,
  promptCache,
  summarizeEarly,
  webSearchProvider,
  webFetchProvider,
  projectInstructionsLimit,
  memoryBudget,
  userMemoryBudget,
  projectMemoryBudget,
  soulBudget,
  memoryEntryLength,
}: SettingsValues) => ({
  workflowDefaultMode,
  workflow,
  workflows,
  orchestrator,
  disabledTools,
  disabledSkills,
  disabledMcpServers,
  promptCache,
  summarizeEarly,
  webSearchProvider,
  webFetchProvider,
  projectInstructionsLimit,
  memoryBudget,
  userMemoryBudget,
  projectMemoryBudget,
  soulBudget,
  memoryEntryLength,
});

export const splitSettings = (values: Record<string, unknown>) => {
  const entries = Object.entries(values).filter(([, value]) => value !== undefined);

  return {
    portable: Object.fromEntries(entries.filter(([key]) => !isLocalSetting(key))),
    local: Object.fromEntries(entries.filter(([key]) => isLocalSetting(key))),
  };
};

export const portableSettings = (values: Partial<SettingsValues>) => {
  const defaults: Record<string, unknown> = splitSettings(defaultSettings()).portable;

  return Object.fromEntries(
    Object.entries(splitSettings(values).portable).filter(
      ([key, value]) => !Bun.deepEquals(value, defaults[key]),
    ),
  );
};
