import { describe, expect, it } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createRegistry, defineExtension, defineTool } from '@earendil-works/pi-durable';
import type { ToolExecutionApi, ToolExecutionResult } from '@earendil-works/pi-durable';
import { obj } from '@earendil-works/pi-schema';

import { createConnectedTabExtension } from '~/server/browser-extension/tools';
import { createBrowserTools } from '~/server/browser/tools';
import { nothingToAddTool } from '~/server/chats/nothing-to-add-tool';
import { noDeviceScreens } from '~/server/devices/screens.fixture';
import { createConfinement } from '~/server/files/confinement';
import { ItemDoc } from '~/server/workflow/documents';

import { createToolSearchExtension } from './tool-search';
import type { ToolLogins } from './tool-search';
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
  defineExtension({
    name: 'browser',
    tools: createBrowserTools(async () => ({}), createConfinement('/memory'), noDeviceScreens),
  }),
  createConnectedTabExtension(() => {
    throw new Error('No tab is connected in this test.');
  }),
  defineExtension({
    name: 'others',
    tools: [
      tool('bash', 'Run a shell command.', false),
      tool('codemode', 'Run JavaScript that calls other tools.', false),
      tool('prepare_workspace', 'Prepare the workspace.', false),
      tool('cron', 'Keep the scheduled cron chats.'),
      tool('home_assistant', 'Look at the home and control its lights.'),
      tool('generate_image', 'Generate or edit a bitmap image.'),
      tool('image_labels', 'Read the labels of an image.'),
    ],
  }),
  createToolSearchExtension({}),
];

const GENERAL_CHAT = { kind: 'chat' };

const conversation = (
  disabled: string[] = [],
  offered = ['bash', 'prepare_workspace'],
  item: object = GENERAL_CHAT,
) => {
  const registry = createRegistry();

  installExtensions(registry, extensions, disabled);

  const installed = registry
    .snapshot()
    .tools()
    .map((item) => item.tool);

  return {
    conversationId: 'conversation-1',
    snapshot: async (doc: unknown) => (doc === ItemDoc ? { item } : undefined),
    agent: async () => ({
      deferred: installed.filter((tool) => tool.deferred),
      tools: installed.filter((tool) => offered.includes(tool.name)),
    }),
  } as unknown as ToolExecutionApi;
};

const search = async (
  query: string,
  api = conversation(),
  logins: ToolLogins = {},
): Promise<ToolExecutionResult> => {
  const [toolSearch] = createToolSearchExtension(logins).tools ?? [];

  if (!toolSearch) throw new Error('The tool search extension offers no tool.');

  const result = await toolSearch.execute({ query }, api, BACKGROUND_CONTEXT);

  if ('kind' in result && (result.kind === 'sleep' || result.kind === 'wait')) {
    throw new Error(`Unexpected tool park: ${result.kind}`);
  }

  return result;
};

const loadedBy = async (query: string, api?: ToolExecutionApi) =>
  (await search(query, api)).control?.addTools ?? [];

const textOf = (result: ToolExecutionResult) =>
  result.output?.map((item) => (item.type === 'text' ? item.text : '')).join('\n') ?? '';

describe('tool search', () => {
  it('loads the screen tool for a screen search, without the connected tab', async () => {
    for (const query of ['screen tools', 'screenshot', 'browser', 'simulator', 'navigate']) {
      const loaded = await loadedBy(query);

      expect(loaded, query).toContain('screen');
      expect(loaded, query).not.toContain('connected_tab');
    }
  });

  it('loads the connected-tab tool first for its own search', async () => {
    for (const query of ['connected tab', 'chrome extension tab']) {
      expect((await loadedBy(query))[0], query).toBe('connected_tab');
    }

    expect(await loadedBy('cron')).toEqual(['cron']);
  });

  it('loads the vault for a vault search', async () => {
    expect(await loadedBy('vault')).toContain('vault');
  });

  it("keeps personal tools out of a project's search, even where its saved scope predates them", async () => {
    const project = conversation([], ['bash'], { kind: 'chat', sourceRepo: '/repo' });

    for (const [query, tool] of [
      ['vault', 'vault'],
      ['cron', 'cron'],
      ['home assistant lights', 'home_assistant'],
    ]) {
      expect(await loadedBy(query, project), query).not.toContain(tool);
    }

    expect(await loadedBy('screen tools', project)).toContain('screen');
  });

  it('says in a project chat, and only there, that crons and other chats need one without a project', async () => {
    const project = conversation([], ['bash'], { kind: 'chat', sourceRepo: '/repo' });

    expect(textOf(await search('cron', project))).toContain('need a chat without a project');
    expect(textOf(await search('cron'))).not.toContain('without a project');
  });

  it('keeps a tool Settings turned off out of a search', async () => {
    expect(await loadedBy('screen tools', conversation(['screen']))).not.toContain('screen');
  });

  it('leaves out a tool this chat has no sign-in for, and says so', async () => {
    const signedOut = { generate_image: async () => false };
    const some = await search('image', undefined, signedOut);
    const none = await search('bitmap', undefined, signedOut);

    expect(some.control?.addTools).toEqual(['image_labels']);
    expect(textOf(some)).toContain('Not loaded: generate_image.');
    expect(none.control).toBeUndefined();
    expect(textOf(none)).toStartWith('Not loaded: generate_image.');
    expect(
      (await search('bitmap', undefined, { generate_image: async () => true })).control?.addTools,
    ).toContain('generate_image');
  });

  it('says which tools are now loaded and that they can be called next', async () => {
    const result = await search('bitmap image labels');

    expect(result.details).toEqual({ loaded: ['image_labels'] });
    expect(textOf(result)).toBe(
      'Loaded 1 tool. Call it from your next response:\n- image_labels: Read the labels of an image.',
    );

    const several = await search('image');

    expect(several.control?.addTools).toHaveLength(2);
    expect(textOf(several)).toStartWith('Loaded 2 tools. Call them from your next response:\n- ');
  });

  it('loads only the best match and what a search names, and says one sentence of each', async () => {
    expect(await loadedBy('screen tools')).toEqual(['screen']);
    expect(await loadedBy('home assistant lights, cron')).toEqual(['home_assistant', 'cron']);

    expect(textOf(await search('screen tools'))).toEndWith(
      '\n- screen: Use your own screens: this conversation’s browser pages, and this machine’s iOS simulators and Android emulators.',
    );
  });

  it('says where Jira, GitHub and workspace services live when nothing matches', async () => {
    const result = await search('jira');

    expect(result.control).toBeUndefined();
    expect(textOf(result)).toBe(
      'No matching tools found. Jira and GitHub have no tools here: run the `jira` and `gh` commands with bash. A workspace’s services, containers and dev servers start with prepare_workspace, and its result says how to manage them.',
    );
    expect(textOf(await search('container', conversation([], ['bash'])))).not.toContain(
      'prepare_workspace',
    );
    expect(textOf(await search('jira', conversation([], ['bash', 'codemode'])))).toContain(
      'with bash, or a codemode script when several are needed.',
    );
    expect(textOf(await search('jira', conversation([], ['bash', 'codemode'])))).toContain(
      '`api()`',
    );
    expect(textOf(await search('jira', conversation([], ['bash'])))).not.toContain('`api()`');
  });

  it('never loads nothing_to_add, which Visor offers once a conversation hands work off', async () => {
    const api = {
      conversationId: 'conversation-1',
      snapshot: async () => undefined,
      agent: async () => ({ deferred: [nothingToAddTool], tools: [] }),
    } as unknown as ToolExecutionApi;

    const result = await search('nothing to add end turn without a reply', api);

    expect(result.control).toBeUndefined();
    expect(textOf(result)).toStartWith('No matching tools found.');
  });
});
