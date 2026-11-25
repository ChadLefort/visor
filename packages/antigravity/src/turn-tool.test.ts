import { afterEach, beforeEach, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import { fauxProvider } from '@earendil-works/pi-ai/providers/faux';
import {
  createRegistry,
  defineExtension,
  Harness,
  MemoryStorage,
} from '@earendil-works/pi-durable';
import { AntigravityAcpConnection } from 'pi-antigravity-acp-provider/src/acp/connection.ts';
import { AcpSessionStore } from 'pi-antigravity-acp-provider/src/acp/session-store.ts';

import { relayRequest } from './relay';
import { createTurnTool } from './turn-tool';

const context = BACKGROUND_CONTEXT;
let folder = '';

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'visor-turn-tool-'));
});

afterEach(() => rm(folder, { recursive: true, force: true }));

const open = async () => {
  const store = new AcpSessionStore(join(folder, 'sessions.json'));

  const tool = createTurnTool(
    {
      settings: async () => ({ cwd: folder }),
      mcp: async () => undefined,
      answer: async () => 'allow',
    },
    {
      ready: async () => undefined,
      store,
      connect: (options) =>
        new AntigravityAcpConnection({
          ...options,
          command: process.execPath,
          args: [join(import.meta.dir, 'fake-agent.fixture.ts')],
          env: { ...process.env, FAKE_AGENT_LOG: join(folder, 'agent.log'), FAKE_AGENT_ASK: '1' },
        }),
    },
  );

  const faux = fauxProvider({ provider: 'antigravity', models: [{ id: 'gemini' }] });
  const relay = relayRequest(store, () => 'gemini');
  const models = createModels();

  models.setProvider({
    ...faux.provider,
    stream: relay as never,
    streamSimple: relay as never,
  });

  const registry = createRegistry();

  registry.install(defineExtension({ name: 'durable.antigravity', tools: [tool] }));

  const harness = await Harness.open(new MemoryStorage(), { models, registry }, context);

  const root = await harness.root(context, {
    agent: {
      model: { provider: 'antigravity', modelId: 'gemini' },
      modelTools: { add: [tool] },
    },
  });

  return { harness, root };
};

it("runs the owner's message as Antigravity's turn and answers with its reply, recording what it did", async () => {
  const { harness, root } = await open();

  const submission = await root.submit({ type: 'input', content: 'List the files' }, context);
  const settled = await submission.wait(context);

  expect(settled.status).toBe('done');

  const entries = await root.commit(
    async (tx) => (await tx.scanEntries({ conversationId: root.id, order: 'ascending' }, 20)).items,
    context,
  );

  const messages = entries.flatMap((entry) => entry.model ?? []);
  const result = messages.find((message) => message.role === 'toolResult');
  const reply = messages.findLast((message) => message.role === 'assistant');

  expect(result).toMatchObject({ toolName: 'antigravity', isError: false });
  expect(JSON.stringify((result as { details?: unknown }).details)).toContain('Run ls');
  expect(reply?.role === 'assistant' && reply.content).toEqual([
    { type: 'text', text: 'Hello there.' },
  ]);

  await harness.close(context);
});
