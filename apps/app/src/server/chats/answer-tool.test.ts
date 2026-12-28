import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { fauxAssistantMessage } from '@earendil-works/pi-ai/providers/faux';
import { MemoryStorage } from '@earendil-works/pi-durable';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { startedChat } from '@visor/shared/chats/chats';
import { AGENT_MCP_PATH } from '@visor/shared/tools/agent-mcp';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';
import * as z from 'zod/mini';

import { createFixtureModels, openFixtureApplication } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';

const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const ResultSchema = z.object({
  content: z.tuple([z.object({ text: z.string() })]),
  isError: z.optional(z.boolean()),
});

const openAgent = async (replies: (() => Promise<string> | string)[]) => {
  const root = await mkdtemp(join(tmpdir(), 'visor-chat-answer-'));
  const { options, faux } = createFixtureModels();

  faux.setResponses(replies.map((reply) => async () => fauxAssistantMessage(await reply())));

  const app = await openFixtureApplication({
    config: { ...loadConfig({}), database: join(root, 'state.sqlite') },
    storage: new MemoryStorage(),
    modelOptions: options,
  });

  cleanup.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  const { client: made, token } = await app.mcpTokens.clients.create({
    name: 'Codex',
    tier: 'automation',
  });

  const agent = new Client(
    { name: 'codex', version: '1' },
    { versionNegotiation: { mode: 'auto' } },
  );

  await agent.connect(
    new StreamableHTTPClientTransport(new URL(`http://visor${AGENT_MCP_PATH}`), {
      fetch: async (input, init) => {
        const identity = await app.mcpTokens.identify(token);

        if (!identity) throw new Error('The token names nobody.');

        return app.agentMcp.fetch(new Request(input, init), identity);
      },
    }),
  );
  cleanup.push(() => agent.close());

  const call = async (name: string, input: Record<string, unknown>) => {
    const { content, isError = false } = ResultSchema.parse(
      await agent.callTool({ name, arguments: input }),
    );

    return { text: content[0].text, isError };
  };

  const start = async (prompt: string) => {
    const { text } = await call(TOOL_NAMES.hand_off, { action: 'chat', prompt });
    const key = startedChat(text)?.key;

    if (!key) throw new Error(`No chat was started: ${text}`);

    return key;
  };

  return { call, start, ownChat: `mcp-${made.id}` };
};

test('an outside agent hears where the chat it started is, then waits for its answer', async () => {
  const thinking = Promise.withResolvers<string>();
  const { call, start } = await openAgent([() => thinking.promise]);
  const chat = await start('Find why the checkout test is flaky.');

  expect(await call(TOOL_NAMES.chat_answer, { chat, wait: false })).toEqual({
    text: `${chat} is still working.`,
    isError: false,
  });

  const answer = call(TOOL_NAMES.chat_answer, { chat });

  thinking.resolve('It shares a cart between tests.');

  expect(await answer).toEqual({ text: 'It shares a cart between tests.', isError: false });

  expect((await call(TOOL_NAMES.chat_answer, { chat })).text).toBe(
    'It shares a cart between tests.',
  );
});

test('it reads no chat that a search would not find, nor waits for its own', async () => {
  const { call, ownChat } = await openAgent([]);

  for (const [chat, refusal] of [
    ['chat-that-never-was', "There's no chat chat-that-never-was."],
    ['constructor', "There's no chat constructor."],
    [ownChat, "That's this conversation."],
  ] as const) {
    const { text, isError } = await call(TOOL_NAMES.chat_answer, { chat });

    expect(isError).toBe(true);
    expect(text).toContain(refusal);
  }
});
