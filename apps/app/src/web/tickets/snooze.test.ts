import { expect, test } from 'bun:test';

import type { Ticket } from '@visor/shared/chats/ticket';
import { generalTicket } from '@visor/shared/home/dashboard.fixture';
import { priorityItems } from '@visor/shared/needs-you/priority';
import {
  activeSnooze,
  conversationSnooze,
  parseSnoozeRequest,
} from '@visor/shared/notifications/snooze';

const now = Date.parse('2026-01-01T12:00:00Z');
const running = { ...generalTicket, status: 'running' as const };

test('unsnooze is explicit, and a relative snooze is refused at the boundary', () => {
  expect(parseSnoozeRequest({ key: 'PROJ-1', seconds: null })).toEqual({
    key: 'PROJ-1',
    seconds: null,
  });

  for (const seconds of [3600, 0, -1, Infinity, '3600', undefined]) {
    expect(parseSnoozeRequest({ key: 'PROJ-1', seconds })).toBeUndefined();
  }

  expect(parseSnoozeRequest({ key: '', seconds: null })).toBeUndefined();
});

test('absolute snoozes require an unambiguous, valid future instant', () => {
  const until = '2026-01-05T14:00:00.000Z';

  expect(parseSnoozeRequest({ key: 'PROJ-1', until }, now)).toEqual({ key: 'PROJ-1', until });

  for (const until of [
    '',
    'tomorrow',
    '2026-01-01T11:00:00.000Z',
    '2026-01-01T12:00:00.000Z',
    '2026-01-05T09:00',
    '2026-02-30T09:00:00.000Z',
    123,
  ]) {
    expect(parseSnoozeRequest({ key: 'PROJ-1', until }, now)).toBeUndefined();
  }

  expect(parseSnoozeRequest({ key: 'PROJ-1', until, seconds: null }, now)).toBeUndefined();
});

test('snooze hides working and unseen finished items from Now, not their underlying collection', () => {
  const snoozedUntil = conversationSnooze(running, 3600, now).until;
  const tickets: Ticket[] = [{ ...running, snoozedUntil }];

  const chats: Ticket[] = [
    {
      ...running,
      key: 'chat-1',
      kind: 'chat' as const,
      status: 'waiting' as const,
      unseenCompletion: true as const,
      snoozedUntil,
    },
  ];

  const items = priorityItems({ tickets, chats }, now);

  expect(items.waiting).toEqual([]);
  expect(items.working).toEqual([]);
  expect(items.snoozed.map((item) => item.key)).toEqual([running.key, 'chat-1']);
  expect(tickets).toHaveLength(1);
  expect(chats[0]?.unseenCompletion).toBe(true);

  const expired = priorityItems({ tickets, chats }, now + 3_600_000);

  expect(expired.snoozed).toEqual([]);
  expect(expired.working).toHaveLength(1);
  expect(expired.waiting).toHaveLength(1);
});

test('only new blockers and approvals break snooze; ordinary progress and current attention do not', () => {
  const snooze = conversationSnooze(running, 3600, now);
  const approval = { ...running, status: 'approval' as const };
  const blocked = { ...running, status: 'blocked' as const };

  expect(activeSnooze(running, snooze, now)).toBe(true);
  expect(activeSnooze(approval, snooze, now)).toBe(false);
  expect(activeSnooze(blocked, snooze, now)).toBe(false);

  const heldApproval = conversationSnooze(approval, 3600, now);

  expect(activeSnooze(approval, heldApproval, now)).toBe(true);
  expect(activeSnooze(running, heldApproval, now)).toBe(true);
  expect(activeSnooze({ ...approval, stage: 'branch' }, heldApproval, now)).toBe(false);

  const laterBlock = {
    ...running,
    results: [
      {
        stage: 'research' as const,
        outcome: 'blocked' as const,
        summary: 'A new blocker',
        recordedAt: '2026-01-01T12:01:00Z',
      },
    ],
  };

  expect(activeSnooze(laterBlock, snooze, now)).toBe(false);
  expect(activeSnooze(running, snooze, now + 3_600_000)).toBe(false);
});
