import { expect, test } from 'bun:test';

import type { CronInput } from '@visor/shared/crons/crons';

import { CronsDoc, parseCronEdit, parseCronInput } from './documents';

const input: CronInput = {
  name: 'Review linked notes',
  prompt: 'Summarize the latest notes.',
  schedule: { kind: 'interval', every: 1, unit: 'hours' },
  timeZone: 'UTC',
  enabled: false,
};

test('context is bounded, survives parsing, and never changes the enable switch', () => {
  const context = {
    todoIds: ['todo-source'],
    eventIds: ['event-source'],
    conversationKeys: ['chat-source'],
  };

  expect(parseCronInput({ ...input, context })).toMatchObject({ context, enabled: false });
  expect(parseCronEdit({ ...input, context, revision: 2 })).toMatchObject({
    context,
    enabled: false,
    revision: 2,
  });

  for (const invalid of [
    { todoIds: Array.from({ length: 21 }, (_, index) => `todo-${index}`) },
    { eventIds: ['duplicate', 'duplicate'] },
    { conversationKeys: ['invalid\nkey'] },
    { eventIds: ['x'.repeat(201)] },
    { eventIds: [''] },
    { eventIds: [], unexpected: true },
  ]) {
    expect(() => parseCronInput({ ...input, context: invalid })).toThrow();
  }
});

test('keeping finished runs is stored only when it is on', () => {
  expect(parseCronInput({ ...input, keepFinishedRuns: true })).toMatchObject({
    keepFinishedRuns: true,
  });
  expect(parseCronInput({ ...input, keepFinishedRuns: false })).not.toHaveProperty(
    'keepFinishedRuns',
  );
});

test('a cron that ran sandboxed moves to a VM, in a chat of its own, and others stay here', () => {
  const last = { day: '2026-12-01', chat: 'chat-old' };
  const claude = { provider: 'claude-code', modelId: 'claude-opus-5-6', thinkingLevel: 'high' };
  const other = { ...claude, provider: 'openai-codex', modelId: 'gpt-6' };
  const gone = { ...claude, provider: 'antigravity', modelId: 'gemini-4' };

  const migrated = CronsDoc.definition.migrate?.(
    {
      crons: {
        picked: { ...input, last, sandboxed: true, vm: '/work/mail' },
        unpicked: { ...input, sandboxed: true },
        onClaude: { ...input, sandboxed: true, model: claude },
        onAnother: { ...input, sandboxed: true, model: other },
        onAntigravity: { ...input, sandboxed: true, model: gone },
        ordinary: { ...input, last, model: other },
      },
    },
    1,
  );

  const crons: unknown = migrated?.crons;

  expect(crons).toEqual({
    picked: { ...input, inVm: true },
    unpicked: { ...input, inVm: true },
    onClaude: { ...input, inVm: true, model: claude },
    onAnother: { ...input, inVm: true, model: other },
    onAntigravity: { ...input, inVm: true },
    ordinary: { ...input, last, model: other },
  });
});

test("a cron that hid its script's output now shows only the report", () => {
  const migrated = CronsDoc.definition.migrate?.(
    { crons: { briefing: { ...input, hideScriptOutput: true }, ordinary: { ...input } } },
    2,
  );

  const crons: unknown = migrated?.crons;

  expect(crons).toEqual({ briefing: { ...input, reportOnly: true }, ordinary: { ...input } });
});
