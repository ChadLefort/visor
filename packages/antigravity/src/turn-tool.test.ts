import { afterEach, beforeEach, expect, it } from 'bun:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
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
import type { TurnDetails } from '@visor/shared/agent-turn';
import { eventually } from '@visor/testing/eventually.fixture';

import { createFakeTurn } from './fake-turn.fixture';
import { createLiveSessions } from './live';
import { createTurnTool } from './turn-tool';

const context = BACKGROUND_CONTEXT;
let folder = '';

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'visor-turn-tool-'));
});

let closeServers = async () => {};

afterEach(async () => {
  await closeServers();
  await rm(folder, { recursive: true, force: true });
});

const open = async (env: () => Record<string, string> = () => ({})) => {
  const { parts, relay, log } = createFakeTurn({ folder, ask: true, env });

  const live = createLiveSessions();

  closeServers = live.closeAll;

  const tool = createTurnTool(
    {
      settings: async () => ({ cwd: folder }),
      mcp: () => undefined,
      answer: async () => 'allow',
      during: (_api, _context, turn) => turn(),
    },
    live,
    parts,
  );

  const faux = fauxProvider({ provider: 'antigravity', models: [{ id: 'gemini' }] });
  const models = createModels();

  models.setProvider({ ...faux.provider, stream: relay as never, streamSimple: relay as never });

  const registry = createRegistry();

  registry.install(defineExtension({ name: 'durable.antigravity', tools: [tool] }));

  const harness = await Harness.open(new MemoryStorage(), { models, registry }, context);

  const root = await harness.root(context, {
    agent: {
      model: { provider: 'antigravity', modelId: 'gemini' },
      modelTools: { add: [tool] },
    },
  });

  const calls = async () =>
    (await readFile(log, 'utf8').catch(() => ''))
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as { method?: string; params?: Record<string, unknown> });

  const prompts = async () =>
    (await calls())
      .filter(({ method }) => method === 'session/prompt')
      .map(({ params }) => (params?.prompt as { text: string }[])[0]?.text);

  const entries = () =>
    root.commit(
      async (tx) =>
        (await tx.scanEntries({ conversationId: root.id, order: 'ascending' }, 50)).items.flatMap(
          (entry) => entry.model ?? [],
        ),
      context,
    );

  return { harness, root, calls, prompts, entries };
};

it("runs the owner's message as Antigravity's turn and answers with its reply, recording what it did", async () => {
  const { harness, root, entries, prompts, calls } = await open();

  const first = await root.submit({ type: 'input', content: 'List the files' }, context);

  expect((await first.wait(context)).status).toBe('done');

  const messages = await entries();
  const result = messages.find((message) => message.role === 'toolResult');
  const reply = messages.findLast((message) => message.role === 'assistant');

  expect(result).toMatchObject({ toolName: 'antigravity', isError: false });
  expect((result as { details?: TurnDetails }).details).toMatchObject({
    sent: true,
    steps: expect.arrayContaining([
      expect.objectContaining({ type: 'tool', id: 't1', title: 'Run ls', status: 'completed' }),
    ]),
  });
  expect(reply?.role === 'assistant' && reply.content).toEqual([
    { type: 'text', text: 'Hello there.' },
  ]);

  // The next message continues the same session with only what the owner wrote.
  await (await root.submit({ type: 'input', content: 'And now?' }, context)).wait(context);

  expect(await prompts()).toEqual(['List the files', 'And now?']);
  expect((await calls()).filter(({ method }) => method === 'session/new')).toHaveLength(1);

  await harness.close(context);
});

it('continues its session after a turn stopped once the message was sent, and starts clean after one stopped before', async () => {
  let setting: Record<string, string> = { FAKE_AGENT_HANG_NEW: '1' };
  const { harness, root, calls, prompts } = await open(() => setting);

  // Stopped while the server was still starting: nothing was sent.
  await root.submit({ type: 'input', content: 'one' }, context);
  await eventually(async () => (await calls()).some(({ method }) => method === 'session/new'));
  await root.abort(context);

  setting = { FAKE_AGENT_HANG: '1' };

  // Stopped once the message was sent.
  await root.submit({ type: 'input', content: 'two' }, context);
  await eventually(async () => (await prompts()).length === 1);
  await root.abort(context);

  setting = {};

  const third = await root.submit({ type: 'input', content: 'three' }, context);

  expect((await third.wait(context)).status).toBe('done');

  // The stopped second message is in the session and the first never was, and nothing was replayed.
  expect(await prompts()).toEqual(['two', 'three']);
  expect((await calls()).filter(({ method }) => method === 'session/resume')).toHaveLength(1);

  await harness.close(context);
});
