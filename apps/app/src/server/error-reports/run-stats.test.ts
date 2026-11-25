import { expect, test } from 'bun:test';

import type { ConversationId, TaskId } from '@earendil-works/pi-durable';

import type { SpanHandle, SpanOptions } from './reporter';
import { createRunStats } from './run-stats';

const conversation = (id: number) => id as unknown as ConversationId;
const task = (id: number) => id as unknown as TaskId;
const model = { id: 'claude-x', provider: 'anthropic' };

// Stands in for the reporter: records each span's options and how it ended.
const fakeReporter = (running = true) => {
  const spans: { options: SpanOptions; ended?: { failed: boolean } }[] = [];

  return {
    spans,
    startSpan: (options: SpanOptions): SpanHandle | undefined => {
      if (!running) return undefined;

      const record: (typeof spans)[number] = { options };

      spans.push(record);

      return {
        span: record as never,
        end: (failed = false) => {
          record.ended = { failed };
        },
      };
    },
  };
};

test('a run and its tool calls become spans with the model, provider, tool and outcome only', () => {
  const reporter = fakeReporter();
  const stats = createRunStats(reporter);

  stats.runStarted(conversation(1), model);
  stats.runStarted(conversation(1), model);
  stats.toolStarted(task(10), conversation(1), 'bash');
  stats.toolStarted(task(11), conversation(1), 'read');
  stats.toolEnded(task(10), false);
  stats.toolEnded(task(11), true);
  stats.runEnded(conversation(1), false);

  const [run, bash, read] = reporter.spans;

  expect(reporter.spans).toHaveLength(3);
  expect(run?.options).toMatchObject({
    op: 'gen_ai.invoke_agent',
    attributes: { 'gen_ai.request.model': 'claude-x', 'gen_ai.system': 'anthropic' },
  });
  expect(bash?.options).toMatchObject({
    op: 'gen_ai.execute_tool',
    attributes: {
      'gen_ai.tool.name': 'bash',
      'gen_ai.request.model': 'claude-x',
      'gen_ai.system': 'anthropic',
    },
  });
  expect(bash?.options.under?.span).toBe(run as never);
  expect([run, bash, read].map((span) => span?.ended)).toEqual([
    { failed: false },
    { failed: false },
    { failed: true },
  ]);
  expect(Object.keys(bash?.options.attributes ?? {}).sort()).toEqual([
    'gen_ai.operation.name',
    'gen_ai.request.model',
    'gen_ai.system',
    'gen_ai.tool.name',
  ]);
});

test('a run that fails ends failed, and takes the tool calls it left open with it', () => {
  const reporter = fakeReporter();
  const stats = createRunStats(reporter);

  stats.runStarted(conversation(1), model);
  stats.toolStarted(task(10), conversation(1), 'bash');
  stats.runEnded(conversation(1), true);

  expect(reporter.spans.map(({ ended }) => ended)).toEqual([{ failed: true }, { failed: true }]);
  expect(stats.active()).toBe(false);

  // A late report from the tool finds nothing to end.
  stats.toolEnded(task(10), false);
});

test('a run that ends starts a fresh span for the next one', () => {
  const reporter = fakeReporter();
  const stats = createRunStats(reporter);

  stats.runStarted(conversation(1), model);
  stats.runEnded(conversation(1), false);
  stats.runStarted(conversation(1), { id: 'other', provider: 'openai' });

  expect(reporter.spans).toHaveLength(2);
  expect(stats.modelOf(conversation(1))).toEqual({ model: 'other', provider: 'openai' });
});

test('a tool call outside a traced run makes no span', () => {
  const reporter = fakeReporter();
  const stats = createRunStats(reporter);

  stats.toolStarted(task(10), conversation(2), 'bash');

  expect(reporter.spans).toEqual([]);
});

test('with reports off nothing is kept and nothing is started', () => {
  const reporter = fakeReporter(false);
  const stats = createRunStats(reporter);

  stats.runStarted(conversation(1), model);
  stats.toolStarted(task(10), conversation(1), 'bash');
  stats.toolEnded(task(10), false);
  stats.runEnded(conversation(1), false);

  expect(reporter.spans).toEqual([]);
  expect(stats.active()).toBe(false);
  expect(stats.modelOf(conversation(1))).toBeUndefined();
});
