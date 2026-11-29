import { expect, it } from 'bun:test';

import { LIVE_ACTIVITY_LIMITS, LiveActivityContentSchema } from '@visor/shared/push';
import type { LiveActivityContent } from '@visor/shared/push';
import { TicketSchema } from '@visor/shared/types';
import * as z from 'zod/mini';

import { activityContent, endedContent, startMessage } from './activities';
import cases from './activities.fixtures.json';

const at = (date: string) => Date.parse(date);

const inputOf = (item: (typeof cases)[number]) => {
  const now = at(item.now);
  const startedAt = new Map(Object.entries(item.startedAt));

  return {
    conversations: item.tickets.map((ticket) => z.parse(TicketSchema, ticket)),
    previous: (item.previous ?? undefined) as LiveActivityContent | undefined,
    startedAt: (key: string) => startedAt.get(key) ?? now / 1000,
    now,
  };
};

// The iPhone app's `RunsActivity` tests run the same cases.
for (const item of cases) {
  it(item.name, () => {
    const input = inputOf(item);

    expect(activityContent(input) ?? null).toEqual(item.expected as LiveActivityContent | null);

    if (item.expected) z.parse(LiveActivityContentSchema, item.expected);

    if ('ended' in item) {
      expect(endedContent(input.previous, input.conversations)).toEqual(
        item.ended as LiveActivityContent,
      );
      z.parse(LiveActivityContentSchema, item.ended);
    }
  });
}

it('keeps the start push, its largest, under the 4 KB APNs takes', () => {
  const wide = 'é漢'.repeat(4000);

  const tickets = Array.from({ length: LIVE_ACTIVITY_LIMITS.runs + 2 }, (_, index) =>
    z.parse(TicketSchema, {
      ...cases[0]?.tickets[0],
      key: `PROJECT-${10_000 + index}`,
      summary: wide,
      status: index ? 'running' : 'blocked',
      blocker: wide,
      stages: Array.from({ length: 12 }, (_, stage) => ({ id: `s${stage}`, name: wide })),
      stage: 's11',
    }),
  );

  const previous: LiveActivityContent = {
    runs: [
      {
        key: 'PROJECT-10000',
        title: '',
        stage: '',
        stageIndex: 0,
        stageCount: 1,
        status: 'running',
        startedAt: 0,
      },
    ],
    running: 1,
    needs: 0,
    detail: '',
  };

  const content = activityContent({ conversations: tickets, previous, startedAt: () => 1, now: 0 });

  expect(content?.runs).toHaveLength(LIVE_ACTIVITY_LIMITS.runs);

  if (!content) throw new Error('No content');

  const bytes = new TextEncoder().encode(JSON.stringify(startMessage(content, 0).payload)).length;

  expect(bytes).toBeLessThan(4096);
});

it('names the waiting run in the start alert, or else the first', () => {
  const [one] = cases;

  if (!one) throw new Error('No case');

  const content = activityContent(inputOf(one));

  if (!content) throw new Error('No content');

  expect(startMessage(content, at(one.now)).payload).toEqual({
    aps: {
      // oxlint-disable-next-line visor/comments
      // APNs takes a start only with a timestamp in seconds and the attributes, empty or not.
      timestamp: Math.floor(at(one.now) / 1000),
      attributes: {},
      event: 'start',
      'content-state': content,
      'attributes-type': 'VisorActivityAttributes',
      alert: { title: 'Work on TEST-1', body: 'Implement' },
    },
  });
});

it('masks what looks like a secret in what an activity shows, since the relay and Apple read it', () => {
  const [one] = cases;

  if (!one) throw new Error('No case');

  const secret = 'ghp_0123456789abcdefghijABCDEFGHIJ';

  const shown = activityContent(inputOf(one));

  const content = activityContent({
    ...inputOf(one),
    previous: shown,
    conversations: [
      z.parse(TicketSchema, {
        ...one.tickets[0],
        summary: `Rotate ${secret}`,
        status: 'blocked',
        blocker: `The push failed with token=${secret}`,
      }),
    ],
  });

  expect(content?.runs[0]?.title).toBe('Rotate [REDACTED]');
  expect(content?.detail).toBe('The push failed with token=[REDACTED]');
});
