import { expect, test } from 'bun:test';

import * as Sentry from '@sentry/bun';

import { createErrorReporter, type Reporting } from './reporter';
import { createRunStats } from './run-stats';
import { sampleTrace, scrubSpan } from './tracing';

type Sent = unknown[];

// The real SDK with the reporter's own options, its transport swapped for one that keeps what it's given.
const running = async () => {
  const sent: Sent = [];

  const load = async () =>
    ({
      ...Sentry,
      initWithoutDefaultIntegrations: (options: Parameters<typeof Sentry.init>[0]) =>
        Sentry.initWithoutDefaultIntegrations({
          ...options,
          transport: () => ({
            send: async (envelope) => {
              sent.push(envelope);

              return {};
            },
            flush: async () => true,
          }),
        }),
    }) as typeof Sentry;

  const reporting: Reporting = {
    dsn: 'https://key@o1.ingest.sentry.io/1',
    release: 'visor@test',
    environment: 'development',
    load,
  };

  const reporter = createErrorReporter();

  await reporter.apply(reporting);

  return { reporter, sent, stop: () => reporter.apply(undefined) };
};

const spansIn = (sent: Sent) => JSON.stringify(sent);

test('a run and its tool call leave as spans with the model, provider and tool, and nothing else', async () => {
  const { reporter, sent, stop } = await running();
  const stats = createRunStats(reporter);

  stats.runStarted(1 as never, 7);
  stats.responded(1 as never, { id: 'claude-x', provider: 'anthropic' });
  stats.toolStarted(10 as never, 1 as never, 'bash');
  stats.toolEnded(10 as never, true);
  stats.runEnded(1 as never, false);
  await stop();

  const text = spansIn(sent);

  expect(text).toContain('gen_ai.invoke_agent');
  expect(text).toContain('gen_ai.execute_tool');
  expect(text).toContain('claude-x');
  expect(text).toContain('anthropic');
  expect(text).toContain('bash');
  expect(text).not.toMatch(/token|messages|input|output/i);
});

test('a span that carries a prompt, a reply or a tool call leaves without them', async () => {
  const { reporter, sent, stop } = await running();

  const run = reporter.startSpan({
    name: 'invoke_agent',
    op: 'gen_ai.invoke_agent',
    attributes: { 'gen_ai.request.model': 'claude-x' },
  });

  const span = reporter.startSpan({
    name: 'execute_tool /Users/person/secret.md',
    op: 'gen_ai.execute_tool',
    attributes: { 'gen_ai.request.model': 'claude-x' },
    ...(run ? { under: run } : {}),
  });

  for (const [key, value] of Object.entries({
    'gen_ai.request.messages': '[{"role":"user","content":"write my resignation"}]',
    'gen_ai.response.text': 'Dear boss',
    'gen_ai.tool.input': '{"command":"cat ~/.ssh/id_rsa"}',
    'gen_ai.tool.output': 'BEGIN PRIVATE KEY',
    'gen_ai.usage.input_tokens': 4000,
    'http.url': 'https://visor-tower.local/api/chats?q=hello',
  }))
    span?.span.setAttribute(key, value);

  span?.end();
  run?.end();
  await stop();

  const text = spansIn(sent);

  expect(text).toContain('claude-x');

  for (const leak of [
    'resignation',
    'Dear boss',
    'id_rsa',
    'PRIVATE KEY',
    '4000',
    'visor-tower',
    'person',
    'secret.md',
  ])
    expect(text).not.toContain(leak);
});

test('a trace that is not Pi Durable work is never sampled or sent', async () => {
  const { sent, stop } = await running();

  Sentry.startSpan({ name: 'GET /api/chats', op: 'http.server' }, () => {
    Sentry.startSpan({ name: 'select', op: 'db.query' }, () => {});
  });
  await stop();

  expect(sent).toEqual([]);
});

test('only gen_ai operations are sampled', () => {
  expect(sampleTrace({ attributes: { 'sentry.op': 'gen_ai.invoke_agent' } })).toBe(1);
  expect(sampleTrace({ attributes: { 'sentry.op': 'http.server' } })).toBe(0);
  expect(sampleTrace({ attributes: {} })).toBe(0);
  expect(sampleTrace({})).toBe(0);
});

test('a span keeps its own Sentry attributes and the five named, and loses the rest', () => {
  const span = scrubSpan<{ name: string; attributes: Record<string, unknown> }>({
    name: "open '/Users/person/x.md'",
    attributes: {
      'sentry.op': 'gen_ai.execute_tool',
      'gen_ai.tool.name': 'read',
      'gen_ai.request.messages': 'private',
      'process.cwd': '/Users/person',
    },
  });

  expect(span).toEqual({
    name: 'open <text>',
    attributes: { 'sentry.op': 'gen_ai.execute_tool', 'gen_ai.tool.name': 'read' },
  });
});
