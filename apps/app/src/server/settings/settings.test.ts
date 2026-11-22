import { expect, it } from 'bun:test';
import { resolve } from 'node:path';

import { DEFAULT_JIRA_BOARD } from '@visor/shared/jira-panel';
import { DELIVERY_BOARD } from '@visor/shared/jira-panel.fixture';
import {
  DEFAULT_WORKFLOW,
  RESEARCH_ONLY_WORKFLOW,
  workflowChoices,
  workflowLookup,
} from '@visor/shared/workflow-config';

import {
  defaultSettings,
  parseSettings,
  readStoredSettings,
  retiredProjectsFolder,
} from './settings';

it('resolves relative agent environments before loading defaults or saved profiles', () => {
  const previous = process.env.PI_CODING_AGENT_DIR;

  try {
    process.env.PI_CODING_AGENT_DIR = 'relative/agent';
    expect(defaultSettings().agentsRoot).toBe(resolve('relative/agent/agents'));
    expect(readStoredSettings({ agentsRoot: '/fixture/agents' }).agentsRoot).toBe(
      '/fixture/agents',
    );
  } finally {
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previous;
  }
});

it('loads a profile saved with a Projects folder, which startup carries over to projects', () => {
  const saved = { projectsFolder: '/Users/owner/development/', instanceName: 'Desk' };

  expect(readStoredSettings(saved)).toEqual(parseSettings({ instanceName: 'Desk' }));
  expect(retiredProjectsFolder(saved)).toBe('/Users/owner/development');
  expect(retiredProjectsFolder({ projectsFolder: 'relative' })).toBeUndefined();
  expect(retiredProjectsFolder({})).toBeUndefined();
});

it('loads a profile saved with short names, which rows no longer show', () => {
  const saved = {
    instanceName: 'Desk',
    instanceShortName: 'DK',
    instances: [{ name: 'Studio', url: 'https://studio.example.com', shortName: 'Ck' }],
  };

  expect(readStoredSettings(saved)).toEqual(
    parseSettings({
      instanceName: 'Desk',
      instances: [{ name: 'Studio', url: 'https://studio.example.com' }],
    }),
  );
});

it('loads a profile saved with one worktree folder, whose projects keep theirs beside them', () => {
  expect(readStoredSettings({ worktreeRoot: '/Users/owner/wt' })).toEqual(parseSettings({}));
});

it('loads the one project Jira tickets started in as the project of every key linked then', () => {
  const board = (id: number, projectKeys: string[]) => ({
    ...DEFAULT_JIRA_BOARD,
    id,
    name: `Board ${id}`,
    projectKeys,
  });

  const saved = {
    jiraWorkspace: '/Users/owner/site',
    jiraBoard: board(1, ['TEST']),
    jiraBoards: [board(2, ['TEST', 'OPS'])],
  };

  expect(readStoredSettings(saved).jiraProjects).toEqual({
    TEST: ['/Users/owner/site'],
    OPS: ['/Users/owner/site'],
  });

  // Links saved since then win, and the old choice goes either way.
  const linked = readStoredSettings({ ...saved, jiraProjects: { TEST: ['/Users/owner/other'] } });

  expect(linked.jiraProjects).toEqual({ TEST: ['/Users/owner/other'] });
  expect(linked).not.toHaveProperty('jiraWorkspace');
});

it('loads equivalent loopback Chrome endpoints as canonical, saveable URLs', () => {
  for (const [input, canonical] of [
    ['http://localhost:80', 'http://localhost/'],
    ['HTTP://LOCALHOST:9222', 'http://localhost:9222/'],
    ['http://127.1:80/', 'http://127.0.0.1/'],
    ['https://[0:0:0:0:0:0:0:1]:443', 'https://[::1]/'],
  ]) {
    const saved = readStoredSettings({ chromeEndpoint: input });

    expect(saved.chromeEndpoint).toBe(canonical);
    expect(parseSettings({ chromeEndpoint: input })).toEqual(saved);
    expect(parseSettings(saved)).toEqual(saved);
  }
});

it('refuses unknown settings, relative paths, invalid endpoints and invalid structured values', () => {
  for (const value of [null, []]) expect(() => parseSettings(value)).toThrow();

  for (const patch of [
    { secret: 'private' },
    // Where the profile lives is never a setting.
    { database: '/tmp/forged' },
    { workspace: '../outside' },
    { managedPortRange: { min: 1, max: 3 } },
    { jiraIntervalMs: NaN },
    { jiraProjects: { TEST: ['relative'] } },
    { jiraProjects: { TEST: [] } },
    { jiraProjects: { 'not a key': ['/Users/owner/site'] } },
    { projectsFolder: '/Users/owner/development' },
    { chromeEndpoint: 'https://remote.example' },
    { chromeEndpoint: 'http://user:password@localhost:80' },
    { chromeEndpoint: 'http://localhost:80/path' },
    { chromeEndpoint: 'http://localhost:80/?query=1' },
    { chromeEndpoint: 'http://localhost:80/#fragment' },
    { chromeEndpoint: 'ws://localhost:80' },
    { chromeEndpoint: 'http://local\thost:80' },
    { chromeEndpoint: 'not a URL' },
    { managedPortRange: { min: 46000, max: 45000 } },
    { instances: [{ name: 'Home', url: 'https://pi.example/path' }] },
    { projectChatRetentionDays: -1 },
  ]) {
    expect(() => parseSettings({ ...defaultSettings(), ...patch })).toThrow();
  }
});

it('says which setting is invalid and why', () => {
  expect(() => parseSettings({ ...defaultSettings(), skillsRoot: 'relative' })).toThrow(
    'Invalid application setting skillsRoot: Workspace and skill paths must be absolute.',
  );
  expect(() => parseSettings({ ...defaultSettings(), jiraIntervalMs: 5 })).toThrow(
    'jiraIntervalMs: Use a whole number from 15000 to 86400000.',
  );
  expect(() =>
    parseSettings({ ...defaultSettings(), chromeEndpoint: 'https://remote.example' }),
  ).toThrow('chromeEndpoint: Chrome endpoint must be a loopback HTTP origin without credentials.');
});

it("hidden calendars and hosts use the wire schema's bounds", () => {
  const hiddenCalendars = Array.from({ length: 151 }, (_, i) => `google:${i}`);
  const settings = parseSettings({ hiddenCalendars, instanceName: 'Home, office=Visor' });

  expect(settings.hiddenCalendars).toEqual(hiddenCalendars);
  expect(settings.instanceName).toBe('Home, office=Visor');
  expect(() =>
    parseSettings({ hiddenCalendars: Array.from({ length: 201 }, () => 'pi') }),
  ).toThrow();
  expect(() => parseSettings({ host: 'backend-' })).toThrow();
  expect(() => parseSettings({ jiraIntervalMs: 1 })).toThrow();
  expect(
    parseSettings({ fastMode: false, eventNotifications: true, setupRerun: false }),
  ).toMatchObject({
    fastMode: false,
    eventNotifications: true,
    setupRerun: false,
  });
});

it('accepts bind IPs and hostnames consistently and refuses malformed ones', () => {
  for (const host of ['localhost', 'backend', '0.0.0.0', '::1', 'fe80::1%en0']) {
    expect(parseSettings({ ...defaultSettings(), host }).host).toBe(host);
  }

  for (const host of ['backend-', 'bad:', '[::1]', '::1%']) {
    expect(() => parseSettings({ ...defaultSettings(), host })).toThrow();
  }
});

it('preserves network defaults for partial stored settings', () => {
  expect(parseSettings({ port: 5000 })).toMatchObject({
    port: 5000,
    origin: 'http://127.0.0.1:5000',
  });
  expect(() => parseSettings({ host: '0.0.0.0' })).toThrow('explicit public origin');
});

it('gives a board saved with status names only back to the default, and keeps one keyed by id', () => {
  const named = {
    name: 'TEST Sprint board',
    projectKeys: ['TEST'],
    statuses: ['To Do', 'In Progress'],
    stages: { 'To Do': 'new', 'In Progress': 'building' },
  };

  expect(readStoredSettings({ jiraBoard: named }).jiraBoard).toEqual(DEFAULT_JIRA_BOARD);

  const keyed = { ...DEFAULT_JIRA_BOARD, id: 1, name: 'TEST Sprint board' };

  expect(readStoredSettings({ jiraBoard: keyed }).jiraBoard).toEqual(keyed);
  expect(() => parseSettings({ jiraBoard: named })).toThrow('Invalid application setting');
});

it('follows the built-in board until one is saved, and a saved board wins', () => {
  expect(readStoredSettings({}).jiraBoard).toEqual(DEFAULT_JIRA_BOARD);
  expect(readStoredSettings({ jiraBoard: DELIVERY_BOARD }).jiraBoard).toEqual(DELIVERY_BOARD);
});

it('gives a workflow saved while its stages were fixed back to the default, and keeps the rest', () => {
  const fixed = {
    instructions: { research: 'Read it.' },
    skippedStages: ['reproduce'],
    validateCommands: ['bun test'],
    jira: { moveStages: ['publish'], moveTo: [] },
    pullRequests: { draft: true },
  };

  const read = readStoredSettings({ workflow: fixed, port: 5000 });

  expect(read.workflow).toEqual(DEFAULT_WORKFLOW);
  expect(read.port).toBe(5000);

  const custom = { ...DEFAULT_WORKFLOW, pullRequests: { draft: true } };

  expect(readStoredSettings({ workflow: custom }).workflow).toEqual(custom);
  expect(() => parseSettings({ workflow: fixed })).toThrow();
});

it('reads a profile saved before there were several workflows as the default and the shipped ones', () => {
  const read = readStoredSettings({ workflow: DEFAULT_WORKFLOW, port: 5000 });

  expect(read.workflows).toBeUndefined();
  expect(read.jiraWorkflows).toBeUndefined();
  expect(workflowChoices(read).map((choice) => choice.id)).toEqual(['default', 'research-only']);
  expect(workflowLookup(read)('research-only').stages).toEqual(RESEARCH_ONLY_WORKFLOW.stages);
});

it('keeps a tool switched off under the name it has now', () => {
  expect(
    readStoredSettings({
      ...defaultSettings(),
      disabledTools: ['chrome_open', 'bash', 'screen_open', 'chrome_fill'],
    }).disabledTools,
  ).toEqual(['screen_open', 'bash', 'screen_type']);
});
