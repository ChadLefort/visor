import { afterEach, expect, it } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { fauxAssistantMessage } from '@earendil-works/pi-ai/providers/faux';
import { MemoryStorage } from '@earendil-works/pi-durable';
import { startedChat } from '@visor/shared/chats/chats';
import { AGENT_MCP_PATH } from '@visor/shared/tools/agent-mcp';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';
import { eventually } from '@visor/testing/eventually.fixture';
import * as z from 'zod/mini';

import { createApiHandler } from '~/server/api/api';
import { createLocalFixture } from '~/server/auth/local.fixture';
import { createFixtureModels, openFixtureApplication } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';

import { createMcpClientRows } from './client-rows';
import { mcpCallTask } from './gate';

const cleanups: (() => Promise<void>)[] = [];
const password = 'fixture-mcp-password';

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const AnswerSchema = z.object({
  result: z.object({ content: z.tuple([z.object({ text: z.string() })]) }),
});

const told = (stream: string) =>
  AnswerSchema.parse(JSON.parse(stream.slice(stream.indexOf('{')))).result.content[0].text;

const start = async () => {
  const local = await createLocalFixture();

  cleanups.push(local.close);

  const thinking = Promise.withResolvers<string>();
  const { options, faux } = createFixtureModels();

  faux.setResponses([async () => fauxAssistantMessage(await thinking.promise)]);

  const config = {
    ...loadConfig({ PUBLIC_ORIGIN: local.origin }),
    database: local.database,
  };

  const app = await openFixtureApplication({
    config,
    owner: local.owner,
    storage: new MemoryStorage(),
    modelOptions: options,
    mcpClients: createMcpClientRows(local.store),
  });

  const api = createApiHandler(app, config, local.auth);

  cleanups.push(async () => {
    thinking.resolve('Done.');
    await api.close();
    await app.close();
  });

  const { headers } = await local.login();

  await local.auth.setPassword(headers, password);

  const { token } = await app.mcpTokens.clients.create({
    name: 'Codex',
    tier: 'automation',
  });

  const call = async (name: string, args: object) => {
    const response = await api.fetch(
      new Request(`${local.origin}${AGENT_MCP_PATH}`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          host: new URL(local.origin).host,
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name, arguments: args },
        }),
      }),
      '127.0.0.1',
    );

    return response.text();
  };

  const running = async (tool: string) => {
    const { items } = await app.harness.commit(
      (tx) => tx.scanTasks({ kind: mcpCallTask.definition.name }, 10),
      BACKGROUND_CONTEXT,
    );

    return items.some(
      ({ input, state }) =>
        z.object({ name: z.literal(tool) }).safeParse(input).success && state.status !== 'terminal',
    );
  };

  return {
    call,
    running,
    remove: () => app.mcpTokens.clients.revoke('Codex'),
    changePassword: () =>
      local.auth.changePassword(headers, password, 'fixture-replacement-password'),
  };
};

it.each(['remove', 'changePassword'] as const)(
  'ends a call still running for a client that %s takes the token from',
  async (how) => {
    const visor = await start();
    const asked = await visor.call(TOOL_NAMES.hand_off, { action: 'chat', prompt: 'Look.' });
    const chat = startedChat(told(asked))?.key;

    expect(chat).toBeDefined();

    const waiting = visor.call(TOOL_NAMES.chat_answer, { chat });

    await eventually(() => visor.running(TOOL_NAMES.chat_answer));
    await visor[how]();

    expect(await waiting).not.toContain('"result"');
    await eventually(async () => !(await visor.running(TOOL_NAMES.chat_answer)));
  },
);
