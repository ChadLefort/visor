import { expect, it } from 'bun:test';

import { defineTool } from '@earendil-works/pi-durable';
import type { ConversationId, ToolRegistration } from '@earendil-works/pi-durable';
import { obj, str } from '@earendil-works/pi-schema';
import type { McpTier } from '@visor/shared/tool-catalog';

import { textOutput } from '~/server/tools/text-output';

import { visorTools } from './tools';

const named = (name: string, extra: Partial<ToolRegistration> = {}) =>
  defineTool({
    name,
    description: `Does ${name}.`,
    parameters: obj({ query: str({ minLength: 1 }) }),
    execute: async () => textOutput(''),
    ...extra,
  } as never) as ToolRegistration;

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
    named('todo_add'),
    named('start_chat'),
    named('vault_logins'),
    // A harness has its own, a workflow's mean nothing outside it, and one unknown to the catalog stays in.
    named('bash'),
    named('checklist'),
    named('generate_image'),
    named('mcp__grafana__query'),
  ]);

  const names = async (tier: McpTier) => (await listed(tier)).map(({ name }) => name);

  expect(await names('read')).toEqual(['web_search']);
  expect(await names('act')).toEqual(['todo_add', 'web_search']);
  expect(await names('automation')).toEqual([
    'start_chat',
    'todo_add',
    'vault_logins',
    'web_search',
  ]);
});

it("runs a call in the caller's chat through the gate, saying which tools take turns", async () => {
  const { listed, ran } = open([
    named('web_search'),
    named('screen_click', { executionMode: 'sequential' }),
  ]);

  const [click, search] = await listed('act');
  const { signal } = new AbortController();

  await click?.run({ query: 'a' }, signal);
  await search?.run({ query: 'b' }, signal);

  expect(ran).toEqual([
    [CHAT, expect.objectContaining({ name: 'screen_click', sequential: true }), { query: 'a' }],
    [CHAT, expect.objectContaining({ name: 'web_search', sequential: false }), { query: 'b' }],
  ]);
});
