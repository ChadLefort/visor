import { expect, it } from 'bun:test';

import { DEFAULT_JIRA_BOARD } from '../jira/jira-panel';
import { DEFAULT_WORKFLOW } from '../workflow/workflow-config';
import { SettingsSnapshotSchema, SettingsValuesSchema } from './settings';

it('rejects malformed bind hostnames at the browser boundary too', () => {
  expect(SettingsValuesSchema.shape.host.safeParse('backend-').success).toBe(false);
  expect(SettingsValuesSchema.shape.host.safeParse('backend.local').success).toBe(true);
  expect(SettingsValuesSchema.shape.host.safeParse('::1').success).toBe(true);
});

it('takes a snapshot of real revisions only, and nothing beside it', () => {
  const settings = {
    workflowDefaultMode: 'manual',
    workflow: DEFAULT_WORKFLOW,
    host: '127.0.0.1',
    port: 5400,
    origin: 'http://127.0.0.1:5400',
    skillsRoot: '/fixture/skills',
    agentsRoot: '/fixture/agents',
    jiraEnabled: false,
    jiraIntervalMs: 60_000,
    jiraBoard: DEFAULT_JIRA_BOARD,
    botChatRetentionDays: 2,
    projectChatRetentionDays: 30,
    screenshotRetentionDays: 0,
  };

  const snapshot = {
    settings,
    revision: 4,
    activeRevision: 3,
    restartRequired: true,
    sharing: true,
  };

  const accepts = (value: unknown) => SettingsSnapshotSchema.safeParse(value).success;

  expect(accepts(snapshot)).toBe(true);
  expect(accepts({ ...snapshot, revision: 0, activeRevision: 0 })).toBe(false);
  expect(accepts({ ...snapshot, activeRevision: 5 })).toBe(false);
  expect(accepts({ ...snapshot, extra: true })).toBe(false);
});
