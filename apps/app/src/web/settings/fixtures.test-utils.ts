import { DEFAULT_JIRA_BOARD } from '@visor/shared/jira-panel';
import { DELIVERY_BOARD } from '@visor/shared/jira-panel.fixture';
import type { SettingsSnapshot } from '@visor/shared/settings';
import { DEFAULT_WORKFLOW } from '@visor/shared/workflow-config';

export const settingsFixture: SettingsSnapshot = {
  revision: 4,
  activeRevision: 3,
  restartRequired: true,
  sharing: true,
  settings: {
    workflowDefaultMode: 'manual',
    workflow: DEFAULT_WORKFLOW,
    host: '127.0.0.1',
    port: 5400,
    origin: 'http://127.0.0.1:5400',
    skillsRoot: '/fixture/skills',
    agentsRoot: '/fixture/agents',
    jiraEnabled: false,
    jiraIntervalMs: 60000,
    jiraBoard: DEFAULT_JIRA_BOARD,
    botChatRetentionDays: 2,
    projectChatRetentionDays: 30,
    managedPortRange: { min: 55000, max: 55999 },
    managedSetupFiles: [],
  },
};

/** Settings whose default board has a lane for every step up to release, so every handoff shows. */
export const deliverySettingsFixture: SettingsSnapshot = {
  ...settingsFixture,
  settings: { ...settingsFixture.settings, jiraBoard: DELIVERY_BOARD },
};

/** What `/api/calendar/calendars` answers: one calendar of each source, and a source that failed. */
export const calendarsFixture = {
  calendars: [
    { key: 'pi', source: 'pi', name: 'Visor', writable: true, hidden: false },
    {
      key: 'home-assistant:calendar.family',
      source: 'home-assistant',
      name: 'Family',
      writable: false,
      hidden: false,
    },
    {
      key: 'google:agent@example.com',
      source: 'google',
      name: 'Agent',
      writable: true,
      hidden: false,
    },
    {
      key: 'google:owner@example.com',
      source: 'google',
      name: 'Cave',
      writable: false,
      hidden: false,
    },
  ],
  newEvents: 'pi',
  errors: ["Couldn't read Work from Home Assistant."],
};
