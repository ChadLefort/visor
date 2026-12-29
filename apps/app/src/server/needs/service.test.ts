import { describe, expect, test } from 'bun:test';

import type { GithubPulls } from '@visor/shared/github/github';
import type { NeedsYouItem } from '@visor/shared/needs-you/needs-you';
import { needDismissal } from '@visor/shared/needs-you/needs-you-dismissals';
import type { NeedDismissal } from '@visor/shared/needs-you/needs-you-dismissals';
import { NeedsSchema } from '@visor/shared/needs-you/needs-you-rows';

import { NOW, ticket, todo } from '~/server/frame/today.fixture';

import { issue, jiraDashboard, needsDependencies, pull, pulls } from './needs.fixture';
import { createNeeds } from './service';
import type { NeedsDependencies } from './service';

const deferred = <T>() => {
  let resolve: (value: T) => void = () => {};
  let reject: (error: Error) => void = () => {};

  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });

  return { promise, resolve, reject };
};

const goneTodoMute: NeedDismissal = {
  key: 'mute:todo:todo-gone',
  mode: 'mute',
  subject: 'todo:todo-gone',
  kind: 'todo',
  label: 'Due',
  title: 'Renew the passport',
  action: 'Due',
  at: '2026-11-01T00:00:00.000Z',
};

const readPruning = async (overrides: Partial<NeedsDependencies>) => {
  const removed: string[] = [];

  const answer = await createNeeds(
    needsDependencies({
      now: () => NOW,
      prune: async (keys) => {
        removed.push(...keys);
      },
      ...overrides,
    }),
  ).read();

  return { answer, removed };
};

test('reads GitHub and Jira once for many requests, and keeps every answer to the contract', async () => {
  let reads = 0;

  const needs = createNeeds(
    needsDependencies({
      dashboard: async () => jiraDashboard(),
      pulls: async () => {
        reads += 1;

        return pulls([pull()]);
      },
      issues: async () => {
        reads += 1;

        return [issue()];
      },
      now: () => NOW,
    }),
  );

  const first = await needs.read();

  await needs.read();
  await needs.read();

  expect(reads).toBe(2);
  expect(NeedsSchema.parse(first)).toEqual(first);
  expect(first.rows.map(({ id }) => id)).toEqual(['pull:PROJ-1:failing', 'jira:PROJ-2:qa-passed']);
  expect(first.loading).toBe(false);
});

test('a stream reading every few seconds asks GitHub and Jira no more than their caches allow, and the link each time', async () => {
  const asked = { pulls: 0, issues: 0, linked: 0 };
  let now = NOW;

  const needs = createNeeds(
    needsDependencies({
      dashboard: async () => jiraDashboard(),
      linked: async () => {
        asked.linked += 1;

        return [];
      },
      pulls: async () => {
        asked.pulls += 1;

        return pulls([pull()]);
      },
      issues: async () => {
        asked.issues += 1;

        return [issue()];
      },
      now: () => now,
    }),
  );

  for (let tick = 0; tick < 12; tick += 1) {
    await needs.read();
    now += 5000;
  }

  expect(asked).toEqual({ pulls: 2, issues: 1, linked: 12 });
});

test('asks GitHub only where the rail offers it, and Jira only with a token', async () => {
  const asked: string[] = [];

  const read = (gh: boolean, dashboard = jiraDashboard()) =>
    createNeeds(
      needsDependencies({
        dashboard: async () => dashboard,
        gh: () => gh,
        pulls: async () => {
          asked.push('pulls');

          return pulls([pull()]);
        },
        issues: async () => {
          asked.push('issues');

          return [issue()];
        },
      }),
    ).read();

  await read(false);
  await read(true, jiraDashboard({ sidebar: { off: ['github'] } }));
  await read(true, jiraDashboard({ jira: { enabled: false, baseline: false, panel: false } }));

  expect(asked).toEqual(['issues', 'issues', 'pulls']);
});

test("answers while GitHub is still reading, as loading, with everything else's rows", async () => {
  const reading = deferred<GithubPulls>();

  const needs = createNeeds(
    needsDependencies({
      dashboard: async () => jiraDashboard({ tickets: [ticket({ status: 'approval' })] }),
      pulls: () => reading.promise,
      waitMs: 0,
    }),
  );

  const early = await needs.read();

  expect(early.loading).toBe(true);
  expect(early.rows.map(({ id }) => id)).toEqual(['TEST-1']);

  reading.resolve(pulls([pull()]));

  const later = await needs.read();

  expect(later.loading).toBe(false);
  expect(later.rows.map(({ id }) => id)).toEqual(['TEST-1', 'pull:PROJ-1:failing']);
});

test("a failed read leaves only its own rows out, isn't loading, and isn't asked again at once", async () => {
  let reads = 0;

  const needs = createNeeds(
    needsDependencies({
      dashboard: async () => jiraDashboard({ tickets: [ticket({ status: 'approval' })] }),
      pulls: async () => {
        reads += 1;

        throw new Error('gh: rate limited');
      },
    }),
  );

  const answer = await needs.read();

  await needs.read();

  expect(answer.loading).toBe(false);
  expect(answer.rows.map(({ id }) => id)).toEqual(['TEST-1']);
  expect(reads).toBe(1);
});

test("words dates in the client's time zone, or the server's when it names none or no real one", async () => {
  const needs = createNeeds(
    needsDependencies({
      dashboard: async () =>
        jiraDashboard({ todos: [todo({ dueAt: '2026-11-11T11:00:00.000Z' })] }),
      timeZone: () => 'UTC',
      now: () => NOW,
    }),
  );

  const due = async (timeZone?: string) => (await needs.read(timeZone)).rows[0]?.ref;

  expect(await due('America/New_York')).toBe('6:00 AM');
  expect(await due()).toBe('11:00 AM');
  expect(await due('Mars/Olympus_Mons')).toBe('11:00 AM');
});

test('reads the answers a question offers, and removes the mute of a todo that is gone', async () => {
  const looked: string[][] = [];
  const removed: string[] = [];

  const asking = ticket({
    key: 'chat-q',
    kind: 'chat',
    status: 'waiting',
    question: 'Which?',
  });

  const needs = createNeeds(
    needsDependencies({
      dashboard: async () =>
        jiraDashboard({
          chats: [asking],
          needDismissals: [goneTodoMute],
        }),
      messages: async () => [
        {
          id: 'm1',
          role: 'tool',
          text: '',
          toolName: 'ask',
          toolCallId: 'offer',
          toolPhase: 'call',
          toolArguments: JSON.stringify({ waiting: false, options: [{ label: 'A' }] }),
        },
        {
          id: 'm2',
          role: 'tool',
          text: '',
          toolName: 'ask',
          toolCallId: 'offer',
          toolPhase: 'result',
        },
      ],
      todos: async (ids) => {
        looked.push(ids);

        return [];
      },
      prune: async (keys) => {
        removed.push(...keys);
      },
      now: () => NOW,
    }),
  );

  const answer = await needs.read();

  expect(answer.rows[0]?.actions.map(({ id, answer: text }) => [id, text])).toEqual([
    ['reply:0', 'A'],
    ['snooze', undefined],
  ]);
  expect(looked).toEqual([['todo-gone']]);
  expect(removed).toEqual([goneTodoMute.key]);
  expect(answer.dismissed).toEqual([]);
});

test('removes a stale dismissal once while its removal is on the way, and again after it fails', async () => {
  const removals: ReturnType<typeof deferred<unknown>>[] = [];
  const sent: string[][] = [];

  const needs = createNeeds(
    needsDependencies({
      dashboard: async () => jiraDashboard({ needDismissals: [goneTodoMute] }),
      prune: (keys) => {
        const removal = deferred<unknown>();

        sent.push(keys);
        removals.push(removal);

        return removal.promise;
      },
      now: () => NOW,
    }),
  );

  await needs.read();
  await needs.read();
  expect(sent).toEqual([[goneTodoMute.key]]);

  removals[0]?.reject(new Error('The store is away.'));
  await removals[0]?.promise.catch(() => {});
  await needs.read();
  expect(sent).toEqual([[goneTodoMute.key], [goneTodoMute.key]]);
});

test('answers with the last read at once while a newer one is on its way', async () => {
  let time = NOW;
  const reading = deferred<GithubPulls>();
  const answers = [async () => pulls([pull()]), () => reading.promise];

  const needs = createNeeds(
    needsDependencies({
      dashboard: async () => jiraDashboard(),
      pulls: () => answers.shift()?.() ?? reading.promise,
      now: () => time,
      // Longer than the test may take, so only an answer that doesn't wait passes.
      waitMs: 10 * 60_000,
    }),
  );

  await needs.read();
  time += 5 * 60_000;

  const answer = await needs.read();

  expect(answer.loading).toBe(false);
  expect(answer.rows.map(({ id }) => id)).toContain('pull:PROJ-1:failing');
});

test('a changed Jira login leaves none of the last account’s tickets, even when Jira fails', async () => {
  let fails = false;

  const needs = createNeeds(
    needsDependencies({
      dashboard: async () => jiraDashboard(),
      pulls: async () => pulls([]),
      issues: async () => {
        if (fails) throw new Error('Jira is away.');

        return [issue()];
      },
      now: () => NOW,
      waitMs: 0,
    }),
  );

  const ids = async () => (await needs.read()).rows.map(({ id }) => id);

  expect(await ids()).toEqual(['jira:PROJ-2:qa-passed']);

  fails = true;
  needs.forget('issues');
  expect(await ids()).toEqual(['jira:PROJ-2:qa-passed']);

  needs.forget('issues', 'clear');
  expect(await ids()).toEqual([]);
});

test('a write in Visor has GitHub and Jira read again before Needs you answers', async () => {
  let open = [pull()];
  let issues = [issue()];
  const merging = deferred<GithubPulls>();
  let hold = false;

  const needs = createNeeds(
    needsDependencies({
      dashboard: async () => jiraDashboard(),
      pulls: async () => (hold ? merging.promise : pulls(open)),
      issues: async () => issues,
      now: () => NOW,
      waitMs: 0,
    }),
  );

  const ids = async () => (await needs.read()).rows.map(({ id }) => id);

  expect(await ids()).toEqual(['pull:PROJ-1:failing', 'jira:PROJ-2:qa-passed']);

  issues = [];
  needs.forget('issues');

  expect(await ids()).toEqual(['pull:PROJ-1:failing']);

  open = [];
  hold = true;
  needs.forget('pulls');

  const waiting = await needs.read();

  expect(waiting.loading).toBe(true);
  expect(waiting.rows.map(({ id }) => id)).toEqual(['pull:PROJ-1:failing']);

  merging.resolve(pulls(open));

  const landed = await needs.read();

  expect(landed.loading).toBe(false);
  expect(landed.rows).toEqual([]);
});

describe("linked instances' Needs you", () => {
  const STUDIO = { url: 'https://studio.example.test', name: 'Studio', color: '#f5a623' };

  const moveToTest: NeedsYouItem = {
    id: 'jira:PROJ-9:ready-for-qa',
    kind: 'jira',
    state: 'ready-for-qa',
    key: 'PROJ-9',
    label: 'PROJ-9',
    title: 'Ship the export',
    action: 'Move to Ready to Test',
    reason: 'In Review · api#3 approved',
    target: { kind: 'jira', key: 'PROJ-9' },
    pulls: ['example/api#3'],
  };

  const down = [
    { system: 'c0re', name: 'Core-Zero', kind: 'down' as const, since: '2026-11-11T11:00:00Z' },
  ];

  test("lists a peer's own rows, each with the instance it's on", async () => {
    const answer = await createNeeds(
      needsDependencies({
        dashboard: async () => jiraDashboard(),
        linked: async () => [{ instance: STUDIO, items: [], needs: [moveToTest] }],
        now: () => NOW,
      }),
    ).read();

    expect(NeedsSchema.parse(answer)).toEqual(answer);
    expect(answer.rows.map(({ id, instance }) => [id, instance])).toEqual([
      ['jira:PROJ-9:ready-for-qa', STUDIO],
    ]);
  });

  test('shares only its own rows, never asks its linked instances, and never waits on GitHub', async () => {
    let asked = 0;

    const needs = createNeeds(
      needsDependencies({
        dashboard: async () =>
          jiraDashboard({ tickets: [ticket({ status: 'approval' })], servers: down }),
        linked: async () => {
          asked += 1;

          return [{ instance: STUDIO, items: [], needs: [moveToTest] }];
        },
        pulls: () => deferred<GithubPulls>().promise,
        now: () => NOW,
      }),
    );

    const shared = await needs.shared();

    expect(asked).toBe(0);
    expect(shared?.needs?.map(({ id, instance }) => [id, instance])).toEqual([
      ['server:c0re:down', undefined],
    ]);
    expect(shared?.complete).toBe(false);
  });

  test("a peer that's away lists nothing, and holds back removing its dismissals as stale", async () => {
    const dismissal = {
      ...needDismissal(moveToTest, 'dismiss', { now: NOW, timeZone: 'UTC' }),
      at: '2026-11-01T00:00:00.000Z',
    };

    const read = (linked: Awaited<ReturnType<NeedsDependencies['linked']>>) =>
      readPruning({
        dashboard: async () => jiraDashboard({ needDismissals: [dismissal] }),
        linked: async () => linked,
      });

    const away = await read([{ instance: STUDIO, items: [], error: "Studio isn't answering." }]);

    expect(away.answer.rows).toEqual([]);
    expect(away.removed).toEqual([]);
    expect(away.answer.dismissed.map(({ key }) => key)).toEqual([dismissal.key]);

    expect((await read([{ instance: STUDIO, items: [], needs: [] }])).removed).toEqual([]);

    expect(
      (
        await read([
          { instance: STUDIO, items: [], needs: [], hiding: [dismissal.key], complete: true },
        ])
      ).removed,
    ).toEqual([]);

    expect(
      (
        await readPruning({
          dashboard: async () =>
            jiraDashboard({ needDismissals: [{ ...dismissal, instance: STUDIO.url }] }),
          linked: async () => [{ instance: STUDIO, items: [], needs: [], complete: true }],
          self: () => 'https://visor-lab.local',
        })
      ).removed,
    ).toEqual([]);

    expect(
      (await read([{ instance: STUDIO, items: [], needs: [], complete: true }])).removed,
    ).toEqual([dismissal.key]);
  });
});
