import { expect, it } from 'bun:test';
import { resolve } from 'node:path';

import { DEFAULT_JIRA_BOARD } from '@visor/shared/jira/jira-panel';
import { DELIVERY_BOARD } from '@visor/shared/jira/jira-panel.fixture';
import {
  DEFAULT_WORKFLOW,
  RESEARCH_ONLY_WORKFLOW,
  workflowChoices,
  workflowLookup,
} from '@visor/shared/workflow/workflow-config';
import { keepEnvironment } from '@visor/testing/environment/environment.fixture';

import { defaultSettings, parseSettings, readStoredSettings } from './settings';

keepEnvironment('PI_CODING_AGENT_DIR');

it('resolves relative agent environments before loading defaults or saved profiles', () => {
  process.env.PI_CODING_AGENT_DIR = 'relative/agent';
  expect(defaultSettings().agentsRoot).toBe(resolve('relative/agent/agents'));
  expect(readStoredSettings({ agentsRoot: '/fixture/agents' }).agentsRoot).toBe('/fixture/agents');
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
    { database: '/tmp/forged' },
    { workspace: '../outside' },
    { managedPortRange: { min: 1, max: 3 } },
    { jiraIntervalMs: Number.NaN },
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
    { managedPortRange: { min: 46_000, max: 45_000 } },
    { instances: [{ name: 'Home', url: 'https://pi.example/path' }] },
    { projectChatRetentionDays: -1 },
    { thinkingLevel: 'turbo' },
    { workflowDefaultMode: 'guided' },
    { agentsRoot: 'relative' },
    { provider: ' whitespace ' },
    { port: 65_536 },
    { origin: 'https://user:password@example.test' },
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

it('follows the built-in board until one is saved, and a saved board wins', () => {
  expect(readStoredSettings({}).jiraBoard).toEqual(DEFAULT_JIRA_BOARD);
  expect(readStoredSettings({ jiraBoard: DELIVERY_BOARD }).jiraBoard).toEqual(DELIVERY_BOARD);
});

it('reads a profile saved before there were several workflows as the default and the shipped ones', () => {
  const read = readStoredSettings({ workflow: DEFAULT_WORKFLOW, port: 5000 });

  expect(read.workflows).toBeUndefined();
  expect(read.jiraWorkflows).toBeUndefined();
  expect(workflowChoices(read).map((choice) => choice.id)).toEqual([
    'default',
    'research-only',
    'quick-fix',
  ]);
  expect(workflowLookup(read)('research-only').stages).toEqual(RESEARCH_ONLY_WORKFLOW.stages);
});

it('keeps a turned-off tool Visor no longer has', () => {
  expect(readStoredSettings({ disabledTools: ['gone_tool', 'bash'] }).disabledTools).toEqual([
    'gone_tool',
    'bash',
  ]);
});

it('reads a profile that still has settings only Visor 0.4.0 knew', () => {
  expect(
    readStoredSettings({ vmsUseInstances: true, linkedBrowserPane: true, port: 5000 }),
  ).toEqual(readStoredSettings({ port: 5000 }));
});
