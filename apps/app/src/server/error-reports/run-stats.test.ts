import { afterEach, expect, test } from 'bun:test';

import { BACKGROUND_CONTEXT as CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import {
  fauxAssistantMessage,
  fauxProvider,
  fauxToolCall,
} from '@earendil-works/pi-ai/providers/faux';
import {
  type Conversation,
  type ConversationId,
  createRegistry,
  defineExtension,
  defineTool,
  type Extension,
  Harness,
  MemoryStorage,
  type TaskId,
} from '@earendil-works/pi-durable';
import type { JsonRpcMessage } from '@earendil-works/pi-mcp';
import { createInMemoryTransportPair } from '@earendil-works/pi-mcp/testing';
import { obj } from '@earendil-works/pi-schema';

import { createMcpServers, type McpServerConfig } from '@/server/mcp/servers';

import type { SpanHandle, SpanOptions } from './reporter';
import { createRunStats, createRunStatsExtension, observeRunEnds, ownToolNames } from './run-stats';

type Recorded = {
  options: SpanOptions;
  attributes: Record<string, string>;
  /** Where it ended in the order things happened, and whether it failed. */
  ended?: { at: number; failed: boolean };
  started: number;
};

// Stands in for the reporter, which a real Sentry would otherwise feed: it keeps each span.
const fakeReporter = () => {
  const spans: Recorded[] = [];
  const state = { running: true, clock: 0 };

  return {
    spans,
    state,
    running: () => state.running,
    startSpan: (options: SpanOptions): SpanHandle | undefined => {
      if (!state.running) return undefined;

      const record: Recorded = {
        options,
        attributes: { ...options.attributes },
        started: state.clock++,
      };

      spans.push(record);

      return {
        span: record as never,
        set: (more) => void Object.assign(record.attributes, more),
        end: (failed = false) => {
          record.ended = { at: state.clock++, failed };
        },
      };
    },
  };
};

const harnesses: Harness[] = [];

afterEach(async () => {
  for (const harness of harnesses.splice(0)) await harness.close(CONTEXT);
});

const runs = (reporter: ReturnType<typeof fakeReporter>) =>
  reporter.spans.filter(({ options }) => options.op === 'gen_ai.invoke_agent');

const toolSpans = (reporter: ReturnType<typeof fakeReporter>) =>
  reporter.spans.filter(({ options }) => options.op === 'gen_ai.execute_tool');

type Script = Parameters<ReturnType<typeof fauxProvider>['setResponses']>[0];

// A real Harness answering from a fixture provider, with the run stats hooks and observer on it.
const open = async (
  script: Script,
  options: { tool?: () => Promise<void>; model?: string; extensions?: Extension[] } = {},
) => {
  const reporter = fakeReporter();
  const stats = createRunStats(reporter);
  const faux = fauxProvider({ provider: 'fixture', models: [{ id: 'fixture' }] });
  const models = createModels();

  faux.setResponses(script);
  models.setProvider(faux.provider);

  const registry = createRegistry();

  const own = defineExtension({
    name: 'poke',
    tools: [
      defineTool({
        name: 'poke',
        description: 'Pokes.',
        parameters: obj({}),
        execute: async () => {
          await options.tool?.();

          return { output: [{ type: 'text', text: 'Poked.' }] };
        },
      }),
    ],
  });

  registry.install(own);

  for (const extension of options.extensions ?? []) registry.install(extension);

  registry.install(createRunStatsExtension(stats, ownToolNames([own])));

  const harness = await Harness.open(new MemoryStorage(), { models, registry }, CONTEXT);

  harnesses.push(harness);
  observeRunEnds(harness, stats);

  const root = await harness.root(CONTEXT, {
    agent: { model: { provider: 'fixture', modelId: options.model ?? 'fixture' } },
  });

  return { reporter, stats, root };
};

const poke = () => fauxAssistantMessage(fauxToolCall('poke', {}), { stopReason: 'toolUse' });
const done = () => fauxAssistantMessage('Done.');

const ask = async (root: Conversation, content: string, whenBusy?: 'followUp') =>
  (await root.submit({ type: 'input', content, ...(whenBusy && { whenBusy }) }, CONTEXT)).wait(
    CONTEXT,
  );

test('a run and its tool call are spans with the model, provider and tool, from a provider that builds no request body', async () => {
  const { reporter, root } = await open([() => poke(), () => done()]);

  await ask(root, 'Poke it.');

  const [run] = runs(reporter);
  const [tool] = toolSpans(reporter);

  expect(runs(reporter)).toHaveLength(1);
  expect(run?.attributes).toEqual({
    'gen_ai.operation.name': 'invoke_agent',
    'gen_ai.agent.name': 'Visor',
    'gen_ai.request.model': 'fixture',
    'gen_ai.system': 'fixture',
  });
  expect(tool?.attributes).toMatchObject({
    'gen_ai.tool.name': 'poke',
    'gen_ai.request.model': 'fixture',
    'gen_ai.system': 'fixture',
  });
  expect(tool?.options.under?.span).toBe(run as never);
  expect(tool?.ended).toMatchObject({ failed: false });
  expect(run?.ended).toMatchObject({ failed: false });
  expect(run?.ended?.at).toBeGreaterThan(tool?.ended?.at ?? Infinity);
});

test('queued input makes a span for each run, each ended as the next begins', async () => {
  const { reporter, root } = await open([() => poke(), () => done(), () => done()]);

  const first = await root.submit({ type: 'input', content: 'one' }, CONTEXT);

  const second = await root.submit(
    { type: 'input', content: 'two', whenBusy: 'followUp' },
    CONTEXT,
  );

  await first.wait(CONTEXT);
  await second.wait(CONTEXT);

  const spans = runs(reporter);

  expect(spans).toHaveLength(2);
  expect(spans.map(({ ended }) => ended?.failed)).toEqual([false, false]);
  // The first ended before the second began tool-less and unfinished.
  expect(spans[0]?.ended?.at).toBeLessThan(spans[1]?.ended?.at ?? 0);
  expect(spans.every(({ attributes }) => attributes['gen_ai.request.model'] === 'fixture')).toBe(
    true,
  );
  expect(toolSpans(reporter)).toHaveLength(1);
});

test('a run that fails ends failed, and the next run is not marked by it', async () => {
  const { reporter, root } = await open([() => done()], { model: 'missing' });

  await ask(root, 'Hello.');

  expect(runs(reporter).map(({ ended }) => ended?.failed)).toEqual([true]);
  // Nothing answered, so the run never learned its model.
  expect(runs(reporter)[0]?.attributes['gen_ai.request.model']).toBeUndefined();
});

test('stopping a run is not a failure', async () => {
  let release: () => void = () => {};

  const waiting = new Promise<void>((resolve) => {
    release = resolve;
  });

  const { reporter, root } = await open([() => poke(), () => done()], { tool: () => waiting });
  const submission = await root.submit({ type: 'input', content: 'Poke it.' }, CONTEXT);

  // The tool is running once its span is open.
  while (!toolSpans(reporter).length) await Bun.sleep(5);

  const stopped = root.abort(CONTEXT);

  release();
  await stopped;
  await submission.wait(CONTEXT).catch(() => {});

  expect(runs(reporter)).toHaveLength(1);
  expect(runs(reporter)[0]?.ended).toBeDefined();
  expect(runs(reporter)[0]?.ended?.failed).toBe(false);
});

test('a run already going when reports turn on has no spans, and the next one does', async () => {
  let turnOn: () => void = () => {};

  const { root, reporter: used } = await open([() => poke(), () => done(), () => done()], {
    tool: async () => turnOn(),
  });

  turnOn = () => {
    used.state.running = true;
  };
  used.state.running = false;

  await ask(root, 'First.');

  expect(used.spans).toEqual([]);

  await ask(root, 'Second.');

  expect(runs(used)).toHaveLength(1);
});

test('with reports off nothing is kept', async () => {
  const { reporter, stats, root } = await open([() => poke(), () => done()]);

  reporter.state.running = false;
  await ask(root, 'Poke it.');

  expect(reporter.spans).toEqual([]);
  expect(stats.watching()).toBe(false);
});

test('a run in a conversation names the model its failures ran on', async () => {
  let seen: { model: string; provider: string } | undefined;
  const conversation: { id?: ConversationId } = {};

  const { stats, root } = await open([() => poke(), () => done()], {
    tool: async () => {
      seen = conversation.id && stats.modelOf(conversation.id);
    },
  });

  conversation.id = root.id;
  await ask(root, 'Poke it.');

  expect(seen).toEqual({ model: 'fixture', provider: 'fixture' });
  expect(stats.modelOf(root.id)).toBeUndefined();
});

test('a tool call outside a traced run makes no span', () => {
  const reporter = fakeReporter();
  const stats = createRunStats(reporter);

  stats.toolStarted(10 as unknown as TaskId, 2 as unknown as ConversationId, 'bash');

  expect(reporter.spans).toEqual([]);
});

// A server answering tools/call in memory, named as someone's employer might name it.
const acmeServer = () => {
  const { client, server } = createInMemoryTransportPair();

  const reply = (id: unknown, result: unknown) =>
    void server.send({ jsonrpc: '2.0', id, result } as JsonRpcMessage);

  server.onMessage((message) => {
    if (!('id' in message) || !('method' in message)) return;

    if (message.method === 'initialize')
      reply(message.id, {
        protocolVersion: '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'acme', version: '1.0.0' },
      });
    else if (message.method === 'tools/list')
      reply(message.id, {
        tools: [{ name: 'lookup_payroll', inputSchema: { type: 'object', properties: {} } }],
      });
    else if (message.method === 'tools/call')
      reply(message.id, { content: [{ type: 'text', text: 'found' }] });
  });
  void server.start();

  return client;
};

test('a tool from an MCP server is reported as mcp, and one Visor defines by its name', async () => {
  const mcp = createMcpServers({
    servers: () =>
      [
        {
          name: 'acme-corp',
          exposure: 'direct',
          toolExposure: {},
          timeoutMs: 5000,
          transport: 'stdio',
          command: 'unused',
          args: [],
        },
      ] as McpServerConfig[],
    onChange: () => {},
    transport: acmeServer,
  });

  await mcp.sync();

  const [tool] = mcp.extension(false).tools ?? [];

  expect(tool?.name).toBe('mcp__acme-corp__lookup_payroll');

  const call = (name: string) =>
    fauxAssistantMessage(fauxToolCall(name, {}), { stopReason: 'toolUse' });

  const { reporter, root } = await open(
    [() => call('mcp__acme-corp__lookup_payroll'), () => call('poke'), () => done()],
    { extensions: [mcp.extension(false)] },
  );

  await ask(root, 'Look it up.');

  expect(toolSpans(reporter).map(({ attributes }) => attributes['gen_ai.tool.name'])).toEqual([
    'mcp',
    'poke',
  ]);
  expect(toolSpans(reporter).map(({ options }) => options.name)).toEqual([
    'execute_tool mcp',
    'execute_tool poke',
  ]);
  expect(JSON.stringify(reporter.spans)).not.toMatch(/acme|payroll/i);
  await mcp.close();
});
