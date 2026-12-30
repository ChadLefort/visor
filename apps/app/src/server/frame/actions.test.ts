import { describe, expect, test } from 'bun:test';

import type { Dashboard } from '@visor/shared/home/dashboard';
import { emptyDashboard } from '@visor/shared/home/dashboard.fixture';
import type { NeedDismissalInput } from '@visor/shared/needs-you/needs-you-dismissals';

import { createFrameActions } from './actions';
import type { FrameOperations } from './actions';
import { frameNeeds } from './today';
import { CLOCK, NOW, ticket, todo } from './today.fixture';

const recording = () => {
  const calls: unknown[][] = [];

  const operations: FrameOperations = {
    approve: async (key) => {
      calls.push(['approve', key]);
    },
    reply: async (key, content) => {
      calls.push(['reply', key, content]);
    },
    snooze: async (key, until) => {
      calls.push(['snooze', key, until]);
    },
    dismiss: async (dismissal: NeedDismissalInput) => {
      calls.push(['dismiss', dismissal.key, dismissal.until]);
    },
    completeTodo: async (id, revision) => {
      calls.push(['complete', id, revision]);
    },
    reopenTodo: async (id, revision) => {
      calls.push(['reopen', id, revision]);
    },
  };

  return { calls, operations };
};

const fixture = (board: Dashboard, answers: string[] = []) => {
  const { calls, operations } = recording();
  const reads: string[] = [];
  let current = board;
  let offered = answers;

  const actions = createFrameActions({
    operations,
    dashboard: async () => current,
    needs: (read, answers) => frameNeeds(read, CLOCK, answers),
    answers: async (ticket) => {
      reads.push(ticket.key);

      return offered;
    },
    now: () => NOW,
    timeZone: () => 'UTC',
  });

  const needs = () => frameNeeds(current, CLOCK, () => offered).map(({ need }) => need);

  return {
    calls,
    reads,
    actions,
    needs,
    change: (next: Dashboard) => {
      current = next;
    },
    offer: (next: string[]) => {
      offered = next;
    },
  };
};

const DUE = todo({ dueAt: '2026-11-11T11:00:00Z' });

describe('frame actions', () => {
  test('approves the waiting stage and snoozes for an hour', async () => {
    const f = fixture(
      emptyDashboard({ tickets: [ticket({ status: 'approval', stage: 'publish' })] }),
    );

    const [need] = f.needs();

    await f.actions.need(need?.id ?? '', 'approve');
    await f.actions.need(need?.id ?? '', 'snooze');

    expect(f.calls).toEqual([
      ['approve', 'TEST-1'],
      ['snooze', 'TEST-1', '2026-11-11T13:00:00.000Z'],
    ]);
  });

  test('sends the offered answer, only while it is still offered', async () => {
    const asking = ticket({ kind: 'chat', key: 'chat-1', status: 'waiting', question: 'Ship?' });
    const f = fixture(emptyDashboard({ chats: [asking] }), ['Ship it', 'Wait']);
    const [need] = f.needs();

    await f.actions.need(need?.id ?? '', 'reply:1');
    expect(f.calls).toEqual([['reply', 'chat-1', 'Wait']]);

    f.offer(['Something else', 'Different']);
    await expect(f.actions.need(need?.id ?? '', 'reply:0')).rejects.toThrow('changed');
    expect(f.calls).toHaveLength(1);
    expect(f.reads).toEqual(['chat-1', 'chat-1']);
  });

  test('completes a due todo at its revision, and dismisses it until tomorrow', async () => {
    const asking = ticket({ kind: 'chat', key: 'chat-1', status: 'waiting', question: 'Ship?' });
    const f = fixture(emptyDashboard({ todos: [DUE], chats: [asking] }), ['Ship it']);
    const [need] = f.needs();

    await f.actions.need(need?.id ?? '', 'done');
    await f.actions.need(need?.id ?? '', 'dismiss');
    expect(f.reads).toEqual([]);

    expect(f.calls).toEqual([
      ['complete', DUE.id, 3],
      ['dismiss', `dismiss:todo:${DUE.id}:${DUE.dueAt}`, '2026-11-12T00:00:00.000Z'],
    ]);
  });

  test('refuses an action the need did not offer, and a need that changed', async () => {
    const f = fixture(emptyDashboard({ tickets: [ticket({ status: 'blocked' })] }));
    const [need] = f.needs();

    await expect(f.actions.need(need?.id ?? '', 'approve')).rejects.toThrow('does not offer');
    await expect(f.actions.need('agent:gone', 'snooze')).rejects.toThrow('changed');

    f.change(emptyDashboard({ tickets: [ticket({ status: 'approval' })] }));
    await expect(f.actions.need(need?.id ?? '', 'snooze')).rejects.toThrow('changed');
    expect(f.calls).toEqual([]);
  });

  test('checks a todo off and back on, once', async () => {
    const f = fixture(emptyDashboard({ todos: [DUE] }));

    await f.actions.todo(DUE.id, true);
    expect(f.calls).toEqual([['complete', DUE.id, 3]]);

    f.change(
      emptyDashboard({ todos: [{ ...DUE, revision: 4, completedAt: '2026-11-11T12:00:00Z' }] }),
    );
    await f.actions.todo(DUE.id, true);
    await f.actions.todo(DUE.id, false);
    expect(f.calls).toEqual([
      ['complete', DUE.id, 3],
      ['reopen', DUE.id, 4],
    ]);
    await expect(f.actions.todo('todo-00000000-0000-4000-8000-000000000000', true)).rejects.toThrow(
      "isn't on Visor",
    );
  });
});
