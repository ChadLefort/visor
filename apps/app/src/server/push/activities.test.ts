import { expect, it } from 'bun:test';

import { TicketSchema } from '@visor/shared/chats/ticket';
import { LinkedItemSchema, LinkMemberSchema } from '@visor/shared/link/link';
import type { LinkedNow } from '@visor/shared/link/link';
import { LIVE_ACTIVITY_LIMITS } from '@visor/shared/notifications/push';
import type { AgentPaneActivity, LiveActivityContent } from '@visor/shared/notifications/push';
import * as z from 'zod/mini';

import {
  activityContent,
  activityEntries,
  endedContent,
  linkedActivity,
  startMessage,
} from './activities';
import cases from './activities.fixtures.json';
import { relayedContent } from './relay.fixture';

const at = (date: string) => Date.parse(date);

const AgentsSchema: z.ZodMiniType<AgentPaneActivity[]> = z.array(
  z.strictObject({
    key: z.string(),
    title: z.string().check(z.maxLength(LIVE_ACTIVITY_LIMITS.title)),
    stage: z.string().check(z.maxLength(LIVE_ACTIVITY_LIMITS.stage)),
    status: z.enum(['running', 'blocked']),
    detail: z.string().check(z.maxLength(LIVE_ACTIVITY_LIMITS.detail)),
    since: z.iso.datetime(),
  }),
);

const LinkedCaseSchema = z.array(
  z.object({
    instance: LinkMemberSchema,
    items: z.array(LinkedItemSchema),
    error: z.optional(z.string()),
  }),
);

const inputOf = (item: (typeof cases)[number]) => {
  const now = at(item.now);
  const startedAt = new Map<string, number>(Object.entries(item.startedAt));
  const conversations = item.tickets.map((ticket) => z.parse(TicketSchema, ticket));
  const linked: LinkedNow = z.parse(LinkedCaseSchema, 'linked' in item ? item.linked : []);
  const agents = z.parse(AgentsSchema, 'agents' in item ? item.agents : []);

  return {
    conversations,
    linked,
    agents,
    entries: activityEntries({ conversations, linked, agents, quiet: new Set(), now }),
    previous: (item.previous ?? undefined) as LiveActivityContent | undefined,
    startedAt: (id: string) => startedAt.get(id) ?? now / 1000,
  };
};

// The iPhone app's `RunsActivity` tests run the same cases.
for (const item of cases) {
  it(item.name, () => {
    const input = inputOf(item);

    expect(activityContent(input) ?? null).toEqual(item.expected as LiveActivityContent | null);

    if (item.expected) relayedContent(item.expected);

    if ('ended' in item) {
      expect(endedContent(input.previous, input.conversations, input.linked, input.agents)).toEqual(
        item.ended as LiveActivityContent,
      );
      relayedContent(item.ended);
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

  const instance = {
    url: `https://${'a'.repeat(LIVE_ACTIVITY_LIMITS.address - 8)}`,
    name: wide,
  };

  const linked = [
    {
      instance,
      items: tickets.map((ticket) => ({
        key: ticket.key,
        summary: ticket.summary,
        status: ticket.status,
        updatedAt: ticket.updatedAt,
        activity: linkedActivity(ticket, 0, false),
      })),
    },
  ];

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
        instance: { url: instance.url, name: '' },
      },
    ],
    running: 1,
    needs: 0,
    detail: '',
  };

  const content = activityContent({
    entries: activityEntries({ conversations: [], linked, agents: [], quiet: new Set(), now: 0 }),
    previous,
    startedAt: () => 1,
  });

  expect(content?.runs.map((run) => run.instance?.name.length)).toEqual(
    Array(LIVE_ACTIVITY_LIMITS.runs).fill(LIVE_ACTIVITY_LIMITS.instance),
  );
  relayedContent(content);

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

  const leaked = z.parse(TicketSchema, {
    ...one.tickets[0],
    summary: `Rotate ${secret}`,
    status: 'blocked',
    blocker: `The push failed with token=${secret}`,
  });

  const content = activityContent({
    ...inputOf(one),
    previous: shown,
    entries: activityEntries({
      conversations: [leaked],
      linked: [],
      agents: [],
      quiet: new Set(),
      now: at(one.now),
    }),
  });

  expect(content?.runs[0]?.title).toBe('Rotate [REDACTED]');
  expect(content?.detail).toBe('The push failed with token=[REDACTED]');
  expect(linkedActivity(leaked, at(one.now), false)).toMatchObject({
    title: 'Rotate [REDACTED]',
    detail: 'The push failed with token=[REDACTED]',
  });
});

it("leaves out of a linked instance's list what no activity shows, and keeps quiet what the owner has in view", () => {
  const [one] = cases;

  if (!one) throw new Error('No case');

  const ticket = z.parse(TicketSchema, one.tickets[0]);
  const now = at(one.now);

  expect(linkedActivity(ticket, now, true)?.quiet).toBe(true);
  expect(linkedActivity(ticket, now, false)).not.toHaveProperty('quiet');
  expect(
    linkedActivity({ ...ticket, snoozedUntil: '2026-11-21T00:00:00.000Z' }, now, false),
  ).toBeUndefined();
});
