import { afterEach, expect, test } from 'bun:test';

import { ownerJira } from './owner-jira';

const saved = process.env.JIRA_API_TOKEN;

afterEach(() => {
  if (saved === undefined) delete process.env.JIRA_API_TOKEN;
  else process.env.JIRA_API_TOKEN = saved;
});

test("Jira is ready once the owner's token is there, though Visor started without it", () => {
  delete process.env.JIRA_API_TOKEN;

  const { integrationCommands } = ownerJira();

  expect(integrationCommands?.jiraReady?.()).toBe(false);
  process.env.JIRA_API_TOKEN = 'fixture-token';
  expect(integrationCommands?.jiraReady?.()).toBe(true);
});
