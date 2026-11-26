import { expect, test } from 'bun:test';

import * as Sentry from '@sentry/bun';

import { createErrorReporter, type Reporting } from './reporter';
import { createRunStats } from './run-stats';

type SentSpan = {
  name: string;
  status: string;
  attributes: Record<string, { value: unknown }>;
};

type SpanItem = [{ type: string }, { items?: SentSpan[] }];

type Sent = [unknown, SpanItem[]][];

// The real SDK with the reporter's own options, its transport swapped for one that keeps what it's given.
const running = async () => {
  const sent: Sent = [];

  const load = async () =>
    ({
      ...Sentry,
      makeFetchTransport: () => ({
        send: async (envelope) => {
          sent.push(envelope as Sent[number]);

          return {};
        },
        flush: async () => true,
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

const spansIn = (sent: Sent): SentSpan[] =>
  sent
    .flatMap(([, items]) => items)
    .filter(([header]) => header.type === 'span')
    .flatMap(([, payload]) => payload.items ?? []);

const customAttributesOf = (span: SentSpan) =>
  Object.fromEntries(
    Object.entries(span.attributes)
      .filter(([key]) => !key.startsWith('sentry.'))
      .map(([key, entry]) => [key, entry.value]),
  );

test('a run and its tool call leave as spans with the model, provider and tool, and nothing else', async () => {
  const { reporter, sent, stop } = await running();
  const stats = createRunStats(reporter);

  stats.runStarted(1 as never, 7);
  stats.responded(1 as never, { id: 'claude-x', provider: 'anthropic' });
  stats.toolStarted(10 as never, 1 as never, 'bash');
  stats.toolEnded(10 as never, true);
  stats.runEnded(1 as never, false);
  await stop();

  const spans = spansIn(sent);
  const run = spans.find((span) => span.attributes['sentry.op']?.value === 'gen_ai.invoke_agent');
  const tool = spans.find((span) => span.attributes['sentry.op']?.value === 'gen_ai.execute_tool');

  expect(spans).toHaveLength(2);
  expect(run).toBeDefined();
  expect(tool).toBeDefined();
  expect(customAttributesOf(run!)).toEqual({
    'gen_ai.operation.name': 'invoke_agent',
    'gen_ai.agent.name': 'Visor',
    'gen_ai.request.model': 'claude-x',
    'gen_ai.system': 'anthropic',
  });
  expect(customAttributesOf(tool!)).toEqual({
    'gen_ai.operation.name': 'execute_tool',
    'gen_ai.tool.name': 'bash',
    'gen_ai.request.model': 'claude-x',
    'gen_ai.system': 'anthropic',
  });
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

  const tool = spansIn(sent).find(
    (item) => item.attributes['sentry.op']?.value === 'gen_ai.execute_tool',
  );

  expect(tool).toBeDefined();
  expect(tool!.name).toBe('execute_tool <path>');
  expect(customAttributesOf(tool!)).toEqual({ 'gen_ai.request.model': 'claude-x' });
});

test('a trace that is not Pi Durable work is never sampled or sent', async () => {
  const { sent, stop } = await running();

  Sentry.startSpan({ name: 'GET /api/chats', op: 'http.server' }, () => {
    Sentry.startSpan({ name: 'select', op: 'db.query' }, () => {});
  });
  await stop();

  expect(sent).toEqual([]);
});
