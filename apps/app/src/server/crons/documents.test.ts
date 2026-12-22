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

  const migrated = CronsDoc.definition.migrate?.(
    {
      crons: {
        picked: { ...input, last, sandboxed: true, vm: '/work/mail' },
        unpicked: { ...input, sandboxed: true },
        ordinary: { ...input, last },
      },
    },
    1,
  );

  const crons: unknown = migrated?.crons;

  expect(crons).toEqual({
    picked: { ...input, inVm: true },
    unpicked: { ...input, inVm: true },
    ordinary: { ...input, last },
  });
});
