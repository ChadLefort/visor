import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { AssistantMessage } from '@earendil-works/pi-ai';
import { fauxAssistantMessage } from '@earendil-works/pi-ai/providers/faux';
import { MemoryStorage } from '@earendil-works/pi-durable';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { startedChat } from '@visor/shared/chats/chats';
import { RequestError } from '@visor/shared/responses';
import { newChatKey } from '@visor/shared/tasks/local-tasks';
import { AGENT_MCP_PATH } from '@visor/shared/tools/agent-mcp';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';
import * as z from 'zod/mini';

import {
  createFixtureModels,
  FIXTURE_OWNER,
  openFixtureApplication,
  settleChat,
} from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import type { ApplicationOptions } from '~/server/runtime/options';

import { RemoteChatsDoc } from './remote-chats';

const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const ResultSchema = z.object({
  content: z.tuple([z.object({ text: z.string() })]),
  isError: z.optional(z.boolean()),
});

type Reply = () => Promise<string> | string | AssistantMessage;

const openAgent = async (replies: Reply[], vmVisors?: ApplicationOptions['vmVisors']) => {
  const root = await mkdtemp(join(tmpdir(), 'visor-chat-answer-'));
  const { options, faux } = createFixtureModels();

  faux.setResponses(
    replies.map((reply) => async () => {
      const said = await reply();

      return typeof said === 'string' ? fauxAssistantMessage(said) : said;
    }),
  );

  const app = await openFixtureApplication({
    config: {
      ...loadConfig({}),
      jiraProjects: { PROJ: [root] },
      database: join(root, 'state.sqlite'),
    },
    storage: new MemoryStorage(),
    modelOptions: options,
    ...(vmVisors ? { vmVisors } : {}),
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

  return { app, call, start, ownChat: `mcp-${made.id}` };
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
  const { app, call, ownChat } = await openAgent([]);

  await app.jira.createTicket({ key: 'PROJ-1', summary: 'A ticket', description: '' });

  for (const [chat, refusal] of [
    ['chat-that-never-was', "There's no chat chat-that-never-was."],
    ['constructor', "There's no chat constructor."],
    ['PROJ-1', "There's no chat PROJ-1."],
    [ownChat, "That's this conversation."],
  ] as const) {
    const { text, isError } = await call(TOOL_NAMES.chat_answer, { chat });

    expect(isError).toBe(true);
    expect(text).toContain(refusal);
  }
});

test('only its latest answer counts, and a turn that failed never passes for one', async () => {
  const { app, call, start } = await openAgent([
    () => 'It shares a cart.',
    () => 'Fixed it.',
    () => fauxAssistantMessage([], { stopReason: 'error', errorMessage: 'Provider down.' }),
  ]);

  const chat = await start('Find why the checkout test is flaky.');

  const say = async (content: string) => {
    await settleChat(app, chat);

    const conversation = await app.context.engine().conversationFor(chat);

    await conversation.submit({ type: 'input', content, requestId: content }, BACKGROUND_CONTEXT);
    await settleChat(app, chat);
  };

  await say('Fix it.');
  expect(await call(TOOL_NAMES.chat_answer, { chat })).toEqual({
    text: 'Fixed it.',
    isError: false,
  });

  await say('Open a pull request.');

  const { text, isError } = await call(TOOL_NAMES.chat_answer, { chat });

  expect(isError).toBe(true);
  expect(text).toContain('Its last turn failed, so it has no answer. Provider down.');
  expect(text).not.toContain('Fixed it.');
});

test('a chat whose VM is still starting is working, and one that could not start says why', async () => {
  const folder = '/fixture/shop';
  const making = Promise.withResolvers<never>();

  const { app, call } = await openAgent([], {
    vms: async () => [],
    watch: () => ({ start: () => {}, close: () => {} }),
    open: () => making.promise,
  });

  const chat = newChatKey();

  await app.vmVisors.start(
    { vm: folder, folder, mode: 'folder', content: 'Hello' },
    { owner: FIXTURE_OWNER, key: chat },
  );

  expect(await call(TOOL_NAMES.chat_answer, { chat, wait: false })).toEqual({
    text: `${chat} is still working.`,
    isError: false,
  });

  const answer = call(TOOL_NAMES.chat_answer, { chat });

  making.reject(new RequestError('unavailable', 'devvm is out of space.'));

  expect(await answer).toEqual({
    text: "[error] It couldn't start. devvm is out of space.",
    isError: true,
  });
});

test('an answer that goes to Visor instead says so', async () => {
  const { app, call, ownChat } = await openAgent([]);
  const chat = 'chat-on-the-studio';

  await call(TOOL_NAMES.chat_answer, { chat });

  const conversation = await app.context.engine().conversationFor(ownChat);

  await conversation.commit(async (tx) => {
    const { chats } = await tx.doc(RemoteChatsDoc, conversation.id);

    chats.push({ url: 'https://studio.example', name: 'Studio', key: chat, summary: 'Fix it' });
  }, BACKGROUND_CONTEXT);

  const { text, isError } = await call(TOOL_NAMES.chat_answer, { chat });

  expect(isError).toBe(true);
  expect(text).toContain('That chat is on Studio.');
  expect(text).toContain('where the owner can read it');
});

test('a chat where nothing was asked is answered at once', async () => {
  const { app, call } = await openAgent([]);
  const { client, token } = await app.mcpTokens.clients.create({ name: 'Pi', tier: 'read' });
  const pi = await app.mcpTokens.identify(token);

  if (!pi) throw new Error('The token names nobody.');

  await app.agentMcp.fetch(
    new Request(`http://visor${AGENT_MCP_PATH}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    }),
    pi,
  );

  expect(await call(TOOL_NAMES.chat_answer, { chat: `mcp-${client.id}` })).toEqual({
    text: `Nothing was asked in mcp-${client.id}, so it has no answer.`,
    isError: false,
  });
});
