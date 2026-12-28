import { expect, it } from 'bun:test';

import { StringEnum } from '@earendil-works/pi-ai';
import { defineTool } from '@earendil-works/pi-durable';
import type { ConversationId, JsonObject, ToolRegistration } from '@earendil-works/pi-durable';
import { obj, opt, str } from '@earendil-works/pi-schema';
import type { McpTier } from '@visor/shared/tools/tool-catalog';

import { textOutput } from '~/server/tools/text-output';

import { visorTools } from './tools';

const named = (name: string, extra: Partial<ToolRegistration> = {}) =>
  defineTool({
    name,
    description: `Does ${name}.`,
    parameters: obj({ query: str({ minLength: 1 }) }),
    execute: async () => textOutput(''),
    ...extra,
  }) as ToolRegistration;

const CHAT = 42 as ConversationId;

const open = (callable: ToolRegistration[]) => {
  const ran: unknown[] = [];

  const session = visorTools({
    chatFor: async () => CHAT,
    gate: {
      callable: async () => callable,
      run: async (...call) => {
        ran.push(call.slice(1, 4));

        return { content: [], isError: false };
      },
    },
  });

  const listed = (tier: McpTier) => session.tools({ kind: 'chat', conversationId: CHAT, tier });

  return { listed, ran };
};

it("lists what the chat's own tools and the token's tier both allow, and nothing the catalog keeps in", async () => {
  const { listed } = open([
    named('web_search'),
    named('todos'),
    named('hand_off'),
    named('vault'),
    named('bash'),
    named('checklist'),
    named('generate_image'),
    named('mcp__grafana__query'),
  ]);

  const names = async (tier: McpTier) => (await listed(tier)).map(({ name }) => name);

  expect(await names('read')).toEqual(['web_search', 'todos']);
  expect(await names('act')).toEqual(['web_search', 'todos']);
  expect(await names('automation')).toEqual(['web_search', 'hand_off', 'vault', 'todos']);
  expect((await listed('automation')).find(({ name }) => name === 'hand_off')?.title).toBe(
    'Start a chat',
  );
});

it("runs a call in the caller's chat through the gate, saying which tools take turns", async () => {
  const { listed, ran } = open([
    named('web_search'),
    named('screen', { executionMode: 'sequential' }),
  ]);

  const [click, search] = await listed('act');
  const { signal } = new AbortController();

  await click?.run({ action: 'click' }, signal);
  await search?.run({ query: 'b' }, signal);

  expect(ran).toEqual([
    [CHAT, expect.objectContaining({ name: 'screen', sequential: true }), { action: 'click' }],
    [CHAT, expect.objectContaining({ name: 'web_search', sequential: false }), { query: 'b' }],
  ]);
});

const actionTool = (name: string, actions: readonly string[]) =>
  named(name, {
    parameters: obj({ action: StringEnum(actions), query: opt(str()) }),
  });

it("offers an action tool's actions only as far as the token's tier reaches, read-only below act", async () => {
  const { listed } = open([actionTool('todos', ['list', 'add', 'complete'])]);

  const todos = async (tier: McpTier) => (await listed(tier)).find(({ name }) => name === 'todos');

  expect(await todos('read')).toMatchObject({
    description: "This token's tier lets todos take only `list` as its action. Does todos.",
    inputSchema: { properties: { action: { enum: ['list'] } } },
    annotations: { readOnlyHint: true, destructiveHint: false },
  });
  expect(await todos('act')).toMatchObject({
    description: 'Does todos.',
    inputSchema: {
      properties: { action: { enum: ['list', 'add', 'edit', 'complete', 'reopen', 'delete'] } },
    },
    annotations: { readOnlyHint: false },
  });
});

it('refuses an action past the tier before the gate sees it, whatever the client sends', async () => {
  const { listed, ran } = open([actionTool('todos', ['list', 'add', 'complete'])]);
  const [todos] = await listed('read');
  const { signal } = new AbortController();

  const attempts: JsonObject[] = [{ action: 'add' }, { action: 'ADD' }, { action: ['list'] }, {}];

  for (const args of attempts) {
    expect(await todos?.run(args, signal)).toMatchObject({ isError: true });
  }

  await todos?.run({ action: 'list' }, signal);

  expect(ran).toEqual([[CHAT, expect.objectContaining({ name: 'todos' }), { action: 'list' }]]);
});

it('keeps a read token from saving a screenshot to a file, while act may', async () => {
  const { listed, ran } = open([actionTool('screen', ['list', 'snapshot', 'screenshot'])]);
  const { signal } = new AbortController();
  const saved = { action: 'screenshot', path: '/tmp/shot.png' };

  const [read] = await listed('read');

  expect(await read?.run(saved, signal)).toMatchObject({ isError: true });

  await read?.run({ action: 'screenshot' }, signal);

  const [act] = await listed('act');

  await act?.run(saved, signal);

  expect(ran).toEqual([
    [CHAT, expect.objectContaining({ name: 'screen' }), { action: 'screenshot' }],
    [CHAT, expect.objectContaining({ name: 'screen' }), saved],
  ]);
});
