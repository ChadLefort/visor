import { describe, expect, it } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createRegistry, defineExtension, defineTool } from '@earendil-works/pi-durable';
import type { ToolExecutionApi, ToolExecutionResult } from '@earendil-works/pi-durable';
import { obj } from '@earendil-works/pi-schema';

import { createConnectedTabExtension } from '~/server/browser-extension/tools';
import { createBrowserTools } from '~/server/browser/tools';
import { nothingToAddTool } from '~/server/chats/nothing-to-add-tool';

import { toolSearchExtension, toolSearchTool, withFamilies } from './tool-search';
import { installExtensions } from './tool-settings';

const tool = (name: string, description: string, deferred = true) =>
  defineTool({
    name,
    description,
    parameters: obj({}),
    ...(deferred ? { deferred: true as const } : {}),
    execute: async () => ({ output: [] }),
  });

const extensions = [
  defineExtension({ name: 'browser', tools: createBrowserTools({}) }),
  createConnectedTabExtension(() => {
    throw new Error('No tab is connected in this test.');
  }),
  defineExtension({
    name: 'others',
    tools: [
      tool('bash', 'Run a shell command.', false),
      tool('prepare_workspace', 'Prepare the workspace.', false),
      tool('cron_list', 'List the scheduled cron chats.'),
      tool('cron_save', 'Save a scheduled cron chat.'),
      tool('home_assistant', 'Look at the home and control its lights.'),
    ],
  }),
  toolSearchExtension,
];

// The tools a conversation has once Settings turned some off: offered ones, and those still to load.
const conversation = (disabled: string[] = [], offered = ['bash', 'prepare_workspace']) => {
  const registry = createRegistry();

  installExtensions(registry, extensions, disabled);

  const installed = registry
    .snapshot()
    .tools()
    .map((item) => item.tool);

  return {
    agent: async () => ({
      deferred: installed.filter((item) => item.deferred),
      tools: installed.filter((item) => offered.includes(item.name)),
    }),
  } as unknown as ToolExecutionApi;
};

const search = (query: string, api = conversation()) =>
  toolSearchTool.execute({ query }, api, BACKGROUND_CONTEXT);

const loadedBy = async (query: string, api?: ToolExecutionApi) =>
  (await search(query, api)).control?.addTools ?? [];

const textOf = (result: ToolExecutionResult) =>
  result.output?.map((item) => (item.type === 'text' ? item.text : '')).join('\n') ?? '';

const SCREEN_TOOLS = createBrowserTools({})
  .map((item) => item.name)
  .filter((name) => name.startsWith('screen_'));

describe('tool search', () => {
  it('loads every screen tool for a screen search, without the connected-tab tools', async () => {
    for (const query of ['screen tools', 'screenshot', 'browser', 'simulator']) {
      const loaded = await loadedBy(query);

      expect(loaded, query).toEqual(expect.arrayContaining(SCREEN_TOOLS));
      expect(
        loaded.filter((name) => name.startsWith('connected_tab_')),
        query,
      ).toEqual([]);
    }
  });

  it('loads the connected-tab tools for their own search, without the screen tools', async () => {
    for (const query of ['connected tab', 'chrome extension tab']) {
      const loaded = await loadedBy(query);

      expect(loaded, query).toContain('connected_tab_list');
      expect(
        loaded.every((name) => name.startsWith('connected_tab_')),
        query,
      ).toBe(true);
    }

    expect(await loadedBy('cron')).toEqual(['cron_list', 'cron_save']);
  });

  it('loads the vault’s sign-in tools together', async () => {
    expect(await loadedBy('vault')).toEqual(
      expect.arrayContaining(['vault_logins', 'screen_fill_login', 'vault_save_login']),
    );
  });

  it('keeps a tool Settings turned off out when its family loads', async () => {
    const loaded = await loadedBy('screen tools', conversation(['screen_click']));

    expect(loaded).toContain('screen_list');
    expect(loaded).not.toContain('screen_click');
  });

  it('says which tools are now loaded and that they can be called next', async () => {
    const result = await search('screen tools');
    const loaded = result.control?.addTools ?? [];

    expect(result.details).toEqual({ loaded: [...loaded] });
    expect(textOf(result)).toStartWith(
      `Loaded ${loaded.length} tools. Call them from your next response:\n- `,
    );
    expect(textOf(result)).toContain('\n- screen_list: List the screens');
  });

  it('says where Jira, GitHub and workspace services live when nothing matches', async () => {
    const result = await search('jira');

    expect(result.control).toBeUndefined();
    expect(textOf(result)).toBe(
      'No matching tools found. Jira and GitHub have no tools here: run the `jira` and `gh` commands with bash. A workspace’s services, containers and dev servers start with prepare_workspace, and its result says how to manage them.',
    );
    // A chat without workspaces hears only what it has.
    expect(textOf(await search('container', conversation([], ['bash'])))).not.toContain(
      'prepare_workspace',
    );
  });

  it('never loads nothing_to_add, which Visor offers once a conversation hands work off', async () => {
    const api = {
      agent: async () => ({ deferred: [nothingToAddTool], tools: [] }),
    } as unknown as ToolExecutionApi;

    const result = await search('nothing to add end turn without a reply', api);

    expect(result.control).toBeUndefined();
    expect(textOf(result)).toStartWith('No matching tools found.');
  });

  it('keeps tools outside families, and the best match when only strays matched', () => {
    const deferred = ['screen_list', 'screen_click', 'connected_tab_list', 'connected_tab_click'];

    expect(withFamilies(['home_assistant', 'connected_tab_list', 'screen_list'], deferred)).toEqual(
      ['home_assistant'],
    );
    expect(withFamilies(['connected_tab_list', 'screen_list'], deferred)).toEqual([
      'connected_tab_list',
    ]);
    // The last of a family still to load loads alone.
    expect(withFamilies(['screen_list'], ['screen_list', 'cron_list'])).toEqual(['screen_list']);
    expect(withFamilies([], deferred)).toEqual([]);
  });
});
